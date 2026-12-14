/* Sophr content script: bridges the page hook and the background worker and shows the Sophr card.
 * Trading bots and platforms that sign without a wallet popup (such as Axiom) are covered by the
 * background watcher, after the fact.
 */
(() => {
  'use strict';
  const TAG = '__tilt';
  const CHECK_TIMEOUT = 8000;
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const send = (msg) => new Promise((res) => { try { chrome.runtime.sendMessage(msg, (r) => res(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : r)); } catch (e) { res({ error: String(e) }); } });
  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), ms))]);

  // ---------- private channel to the page hook (inject.js): a MessagePort handed over before any page script runs
  const chan = new MessageChannel(), port = chan.port1;
  window.postMessage({ [TAG]: 'port' }, '*', [chan.port2]);

  // ---------- was the last thing the user clicked a Sell button? Then the signature is a sale, not a buy.
  let lastSide = null, lastSideAt = 0;
  addEventListener('pointerdown', (e) => {
    const el = e.target && e.target.closest && e.target.closest('button, [role="button"], a');
    const t = el ? (el.textContent || '').trim() : '';
    lastSide = /^(sell|close|exit|take profit)\b/i.test(t) ? 'sell' : /^(buy|swap|ape|snipe)\b/i.test(t) ? 'buy' : null;
    lastSideAt = Date.now();
  }, { capture: true, passive: true });
  const sideNow = () => (Date.now() - lastSideAt < 15000 ? lastSide : null);

  // ---------- which token does this page want to buy?
  const PAIR_SITES = [/axiom\.trade$/, /photon-sol\.tinyastro\.io$/, /dexscreener\.com$/, /bullx\.io$/];
  async function pageHints() {
    const u = new URL(location.href), host = u.hostname;
    const cands = new Set(); let sell = null;
    const q = (k) => u.searchParams.get(k);
    for (const k of ['outputMint', 'outputCurrency', 'buy', 'to']) if (q(k) && B58.test(q(k))) cands.add(q(k));
    for (const k of ['inputMint', 'inputCurrency', 'sell', 'from']) if (q(k) && B58.test(q(k))) sell = q(k);
    const m = u.pathname.match(/\/swap\/([^/?#-]+)-([^/?#]+)/);           // jup.ag/swap/SOL-<mint>
    if (m) { if (B58.test(m[2])) cands.add(m[2]); if (B58.test(m[1])) sell = m[1]; }
    const segs = u.pathname.split(/[/_]/).filter((s) => B58.test(s));
    if (PAIR_SITES.some((r) => r.test(host))) {
      for (const pool of segs.slice(-1)) { const r = await withTimeout(send({ type: 'POOL_BASE', pool }), 4000); if (r && r.mint) cands.add(r.mint); }
    } else segs.forEach((s) => cands.add(s));
    return { candidates: [...cands], sellHint: sell };
  }

  // the page's hints only change with the URL, so they are kept per URL (the pool lookup is the slow part)
  let hintsFor = null, hintsP = null;
  function hintsNow() {
    if (hintsFor !== location.href || !hintsP) {
      hintsFor = location.href;
      hintsP = pageHints().then((h) => { if (!h.candidates.length) hintsP = null; return h; });   // retry pages without a token
    }
    return hintsP;
  }

  // ---------- warm-up: fetch what the check needs while the user looks at a token, so the click is fast
  const TRADE_SITES = /(^|\.)(jup\.ag|raydium\.io|orca\.so|meteora\.ag|axiom\.trade|photon-sol\.tinyastro\.io|dexscreener\.com|bullx\.io|pump\.fun|gmgn\.ai|birdeye\.so)$/;
  let walletSeen = false, lastWarm = 0, lastUse = 0, warmedHref = '';
  const onTradeSite = () => TRADE_SITES.test(location.hostname) || walletSeen;
  async function warmUp(force = false) {
    if (!onTradeSite() || document.visibilityState !== 'visible') return;
    if (!force && Date.now() - lastWarm < 15000) return;
    lastWarm = Date.now();
    try { const h = await hintsNow(); send({ type: 'WARM', candidates: h.candidates, sellHint: h.sellHint }); } catch (e) { /* best effort */ }
  }
  // on a new page (single-page apps change the URL without reloading), when the tab comes back,
  // and every 15 s while the user was active in the last 2 minutes (the check reuses history up to 20 s old)
  let warming = false;
  function startWarm() {          // only on trading sites, or a site where a wallet connected
    if (warming || !onTradeSite()) return;
    warming = true;
    setInterval(() => {
      if (location.href !== warmedHref) { warmedHref = location.href; warmUp(true); }
      else if (Date.now() - lastUse < 120000) warmUp();
    }, 1000);
    document.addEventListener('visibilitychange', () => warmUp());
    for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { lastUse = Date.now(); warmUp(); }, { capture: true, passive: true });
    addEventListener('pointermove', () => { lastUse = Date.now(); }, { passive: true });
  }
  startWarm();

  // one deadline for the whole check, counted from the sign request: the page lookup and the background check share it
  async function runCheck(payload, t0 = Date.now()) {
    const deadline = t0 + CHECK_TIMEOUT;
    const hints = (await withTimeout(hintsNow(), Math.max(0, deadline - Date.now() - 4000))) || {};
    const wallet = typeof payload.wallet === 'string' && B58.test(payload.wallet) ? payload.wallet : undefined;
    const keys = Array.isArray(payload.keys) ? payload.keys.filter((k) => typeof k === 'string' && B58.test(k)).slice(0, 64) : [];
    const ok = (m) => typeof m === 'string' && B58.test(m) ? m : null;
    const swaps = Array.isArray(payload.swaps) ? payload.swaps.slice(0, 4).map((x) => ({ in: ok(x && x.in), out: ok(x && x.out) })) : [];
    return withTimeout(send({ type: 'CHECK', wallet, keys, swaps, candidates: hints.candidates || [], sellHint: hints.sellHint || null, side: sideNow(), deadline }), Math.max(0, deadline - Date.now()));
  }
  const logOf = new Map();   // check id -> its log entry, so the signature of the buy that went ahead can be added
  const passOf = new Map();  // check id -> the background's pass, confirmed only once the wallet signed

  // ---------- page hook bridge (only the hook holds the other end of this port)
  port.onmessage = async (m) => {
    const d = m.data || {};
    if (d.type === 'wallet') {
      if (typeof d.wallet !== 'string' || !B58.test(d.wallet)) return;
      // only the page itself names the wallet, never a frame inside it (an ad or widget could fake a provider)
      if (window === window.top) send({ type: 'WALLET', wallet: d.wallet });
      walletSeen = true; startWarm(); warmUp(true); return;
    }
    if (d.type === 'sent') {                     // the wallet sent the buy: its signature ties the log entry to the trade
      const logId = logOf.get(d.id), passId = passOf.get(d.id);
      if (logId && typeof d.signature === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(d.signature)) send({ type: 'SIG', logId, signature: d.signature });
      if (passId) send({ type: 'SIGNED', passId });
      logOf.delete(d.id); passOf.delete(d.id); return;
    }
    if (d.type !== 'check' || typeof d.id !== 'string') return;
    const t0 = Date.now();
    // keep beating while this check or its card is open: the hook lets the buy through only if we go quiet
    const beat = () => port.postMessage({ type: 'alive', id: d.id });
    beat();
    const hb = setInterval(beat, 2000);
    let allow = true;
    try {
      const r = await runCheck(d.payload || {}, t0);
      if (r && r.logId) { logOf.set(d.id, r.logId); if (logOf.size > 50) logOf.delete(logOf.keys().next().value); }
      if (r && r.passId) { passOf.set(d.id, r.passId); if (passOf.size > 50) passOf.delete(passOf.keys().next().value); }
      allow = await present(r);
    } catch (err) { allow = true; }
    clearInterval(hb);
    port.postMessage({ type: 'result', id: d.id, allow });
  };

  // ---------- the Sophr card
  const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%';
  const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let fontsAdded = false;
  function addFonts() {
    if (fontsAdded || !document.fonts || typeof FontFace === 'undefined') return;
    fontsAdded = true;
    try {
      for (const [fam, file] of [['SophrChivo', 'chivo'], ['SophrUnbounded', 'unbounded']]) {
        const f = new FontFace(fam, `url(${chrome.runtime.getURL(`ui/fonts/${file}.woff2`)}) format("woff2")`, { weight: '100 900' });
        document.fonts.add(f); f.load().catch(() => {});
      }
    } catch (e) { /* fall back to system fonts */ }
  }

  /** Decide what to show for a check result. Returns whether the buy may go ahead. */
  let currentLogId = null;     // the log entry this card belongs to (background `log`), sent back with the decision
  // one card at a time: two sign requests at once (or a double click) queue instead of stacking two cards,
  // and currentLogId always belongs to the card on screen
  let queue = Promise.resolve();
  function present(r) {
    const run = queue.then(() => presentNow(r), () => presentNow(r));
    queue = run.catch(() => true);
    return run;
  }
  async function presentNow(r) {
    if (!r || r.error || r.skip) return true;
    currentLogId = r.logId || null;
    const sigs = r.signals || [];
    const blocks = sigs.filter((x) => x.mode === 'block'), notes = sigs.filter((x) => x.mode === 'notify');
    let allow = true;
    if (r.flagged && r.verdict && r.verdict.mode !== 'notify') allow = await showCard(r.verdict, blocks);
    else {
      if (r.flagged && r.verdict) notes.unshift({ id: 'chase', label: 'Adding to a winner', text: `${esc(r.verdict.symbol)} is ${pct(r.verdict.rel - 1)} vs your first buy.`, mine: r.verdict.profile });
      if (blocks.length) allow = await showSignalCard(blocks);
    }
    if (allow && notes.length) showToast(notes);
    // only now does the log entry count: a check that came too late, or a page that closed first, showed nothing
    if (r.logId && (notes.length || blocks.length || (r.flagged && r.verdict))) send({ type: 'SHOWN', logId: r.logId });
    return allow;
  }

  /** One line of context for a signal, from the numbers the background worker sent. */
  function context(x) {
    const c = x.ctx || {};
    if (x.id === 'revengeFast' || x.id === 'getEven') return c.sinceLossMin !== null && c.sinceLossMin !== undefined ? `Your last real loss was ${c.sinceLossMin < 1 ? 'under a minute' : c.sinceLossMin + ' min'} ago.` : '';
    if (x.id === 'longSession') return `You have been trading for ${c.sessHours.toFixed(1)} h without a 30 min break.`;
    if (x.id === 'overtradeDay') return `${c.last24} buys in the last 24 h. Your usual day has ${Math.round(c.medDay)}.`;
    if (x.id === 'tiltSessionDeep') return `This session is down ${Math.abs(c.sessPnlX).toFixed(1)}× your usual buy.`;
    return '';
  }

  const SANS = '"SophrChivo", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const DISP = '"SophrUnbounded", "SophrChivo", -apple-system, sans-serif';
  const LOGO = '<svg class="logo" viewBox="0 0 60 76" aria-hidden="true"><g fill="currentColor"><path d="M0 27 Q0 25 1.85 24.23 L60 0 L60 13 L0 38 Z"/><path d="M0 50.5 L60 25.5 L60 36.5 Q60 38.5 58.15 39.27 L0 63.5 Z"/><path d="M17.5 68.7 L45.5 57 L45.5 67 L30.5 76 Z"/></g></svg>';

  const cardCss = (LV, LVS, TAG) => `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .back { position: fixed; inset: 0; background: rgba(2,5,4,.62); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); display: grid; place-items: center; font: 400 14px/1.5 ${SANS}; color: #eef3ef; -webkit-font-smoothing: antialiased; animation: fade .2s ease-out; }
  .card { position: relative; width: min(400px, calc(100vw - 24px)); border-radius: 24px; overflow: hidden; border: 1px solid rgba(255,255,255,.1);
    background: radial-gradient(120% 70% at 50% 0%, rgba(40,170,105,.22), transparent 60%), linear-gradient(180deg, rgba(18,30,25,.96), rgba(7,12,10,.97));
    box-shadow: 0 30px 80px -24px rgba(0,0,0,.85); animation: pop .34s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 10px; padding: 18px 20px 0; font: 600 14px/1 ${DISP}; }
  .logo { width: 15px; height: 19px; color: #3ee08f; overflow: visible; }
  .tag { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font: 600 12px/1 ${SANS}; color: ${TAG}; background: ${LVS}; padding: 6px 10px; border-radius: 999px; }
  .tag::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .body { padding: 20px 20px 18px; }
  .num { font-variant-numeric: tabular-nums; }
  .big { display: flex; align-items: baseline; gap: 10px; }
  .big .num { font: 500 42px/1 ${DISP}; letter-spacing: -.03em; color: ${LV}; }
  .big span:last-child { color: #a1b2a9; font-size: 13px; }
  h1 { font: 600 17px/1.3 ${SANS}; margin: 12px 0 4px; letter-spacing: -.01em; }
  p { margin: 0; color: #a1b2a9; font-size: 13px; }
  .gauge { margin-top: 18px; }
  .track { position: relative; height: 6px; display: grid; grid-template-columns: 6.6fr 26.7fr 33.3fr 33.4fr; gap: 3px; }
  .track span { background: rgba(255,255,255,.08); border-radius: 3px; }
  .track span:nth-child(2) { background: rgba(240,169,62,.35); } .track span:nth-child(3) { background: rgba(240,169,62,.65); } .track span:nth-child(4) { background: rgba(242,98,90,.75); }
  .track i { position: absolute; top: -5px; width: 4px; height: 16px; border-radius: 2px; background: #eef3ef; box-shadow: 0 0 0 3px #0c1512; transform: translateX(-2px); }
  .ticks { position: relative; height: 14px; margin-top: 6px; font-size: 11px; color: #82948b; }
  .ticks span { position: absolute; transform: translateX(-50%); }
  .facts { margin: 16px 0 0; border-radius: 16px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.07); padding: 2px 14px; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; font-size: 13px; color: #a1b2a9; }
  .row + .row { border-top: 1px solid rgba(255,255,255,.07); }
  .row b { color: #eef3ef; font-weight: 600; white-space: nowrap; }
  .row b.neg { color: #f2625a; }
  .row b .neg { color: #f2625a; }
  .lbl { display: inline-flex; align-items: center; gap: 8px; }
  .cost { font: 600 11px/1 ${SANS}; font-style: normal; color: #ff8a82; background: rgba(242,98,90,.14); padding: 4px 8px; border-radius: 999px; }
  .btns { display: flex; gap: 8px; margin-top: 16px; }
  button { font: 600 14px/1 ${SANS}; border-radius: 999px; padding: 13px 18px; cursor: pointer; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.05); color: #eef3ef; transition: transform .12s cubic-bezier(.22,1,.36,1), background .2s, border-color .2s; }
  button:hover { background: rgba(255,255,255,.09); } button:active { transform: scale(.98); }
  button.primary { flex: 1; background: #3ee08f; border-color: #3ee08f; color: #03140b; } button.primary:hover { background: #5fe8a3; border-color: #5fe8a3; }
  button:disabled { opacity: .4; cursor: default; transform: none; }
  button:focus-visible { outline: 2px solid #3ee08f; outline-offset: 2px; }
  .why { display: none; margin-top: 10px; }
  .why.on { display: block; animation: pop .25s cubic-bezier(.22,1,.36,1); }
  textarea { width: 100%; min-height: 64px; resize: vertical; background: rgba(0,0,0,.35); color: #eef3ef; border: 1px solid rgba(255,255,255,.16); border-radius: 16px; padding: 10px 14px; font: 13px/1.4 ${SANS}; caret-color: #3ee08f; outline: none; }
  textarea::placeholder { color: #82948b; }
  textarea:focus { border-color: #3ee08f; }
  .why .btns { margin-top: 8px; justify-content: flex-end; }
  .foot { padding: 0 20px 18px; font-size: 12px; color: #82948b; }
  .cg { color: inherit; text-decoration: underline; text-decoration-color: rgba(130,148,139,.5); text-underline-offset: 2px; }
  .cg:hover { color: #eef3ef; }
  ::selection { background: #3ee08f; color: #03140b; }
  @keyframes fade { from { opacity: 0 } } @keyframes pop { from { transform: translateY(10px) scale(.985); opacity: 0; filter: blur(4px) } }
  @media (prefers-reduced-motion: reduce) { .back, .card, .why.on { animation: none; } }
  .h1big { font: 600 22px/1.2 ${DISP}; letter-spacing: -.02em; margin: 0 0 6px; }
`;

  /** Non-blocking notice, top right. The buy goes through. */
  function showToast(items) {
    addFonts();
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
<style>
  :host { all: initial; } * { box-sizing: border-box; }
  .t { width: min(340px, calc(100vw - 32px)); border-radius: 18px; border: 1px solid rgba(255,255,255,.1); padding: 14px 16px 12px;
    background: linear-gradient(180deg, rgba(18,30,25,.95), rgba(7,12,10,.96)); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 24px 60px -24px rgba(0,0,0,.85); font: 400 13px/1.45 ${SANS}; color: #eef3ef; -webkit-font-smoothing: antialiased; animation: in .3s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 8px; font: 600 13px/1 ${DISP}; }
  .logo { width: 12px; height: 15px; color: #3ee08f; overflow: visible; }
  .top span { margin-left: auto; font: 500 11px/1 ${SANS}; color: #82948b; }
  button { all: unset; cursor: pointer; color: #82948b; font-size: 16px; line-height: 1; padding: 2px 4px; border-radius: 6px; }
  button:hover { color: #eef3ef; } button:focus-visible { outline: 2px solid #3ee08f; }
  ul { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 8px; }
  li { padding-left: 14px; position: relative; color: #a1b2a9; }
  li::before { content: ""; position: absolute; left: 0; top: 7px; width: 6px; height: 6px; border-radius: 50%; background: #f0a93e; }
  li b { color: #eef3ef; font-weight: 600; display: block; }
  li .mine { display: block; margin-top: 2px; font-size: 12px; color: #82948b; }
  .foot { margin-top: 10px; font-size: 11px; color: #82948b; }
  .cg { color: inherit; text-decoration: underline; text-decoration-color: rgba(130,148,139,.5); text-underline-offset: 2px; }
  @keyframes in { from { opacity: 0; transform: translateY(-8px); filter: blur(4px); } }
  @media (prefers-reduced-motion: reduce) { .t { animation: none; } }
</style>
<div class="t" role="status" aria-live="polite">
  <div class="top">${LOGO}Sophr<span>Notice</span><button id="x" aria-label="Dismiss">×</button></div>
  <ul>${items.slice(0, 3).map((x) => `<li><b>${esc(x.label)}</b>${x.text || esc(context(x) || x.note || '')}${x.mine && x.mine.closed ? `<span class="mine">Your past buys like this: ${x.mine.lost}/${x.mine.closed} lost${x.mine.costYou ? ', it cost you ' + usd(x.mine.usd).replace('−', '') : ''}.</span>` : ''}</li>`).join('')}</ul>
  <div class="foot">Your buy goes through. Turn notices off in Sophr settings. ${CG_CREDIT}</div>
</div>`;
    document.documentElement.appendChild(host);
    const close = () => host.remove();
    root.getElementById('x').onclick = close;
    setTimeout(close, 9000);
  }

  /** A signal the user chose to block. Same shape as the chase card: cancel is the default. */
  function showSignalCard(sigs) {
    addFonts();
    const x = sigs[0];
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>${cardCss('#f0a93e', 'rgba(240,169,62,.14)', '#f0a93e')}</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="t" aria-describedby="d">
  <div class="card">
    <div class="top">${LOGO}Sophr<span class="tag">Your rule</span></div>
    <div class="body">
      <h1 id="t" class="h1big">${esc(x.label)}</h1>
      <p id="d">${esc(context(x) || x.note)}</p>
      <div class="facts">
        <div class="row"><span>What it is</span><b>${esc(x.note)}</b></div>
        ${sigs.slice(1).map((y) => `<div class="row"><span>Also</span><b>${esc(y.label)}</b></div>`).join('')}
        ${x.mine ? mineRow('Your buys like this', x.mine) : ''}
      </div>
      <div class="btns"><button class="primary" id="cancel">Cancel buy</button><button id="anyway">Buy anyway</button></div>
      <div class="why" id="why">
        <textarea id="reason" placeholder="Why is this one different?" maxlength="280" aria-label="Reason for buying anyway"></textarea>
        <div class="btns"><button id="confirm" disabled>Confirm buy</button></div>
      </div>
    </div>
    <p class="foot">You set Sophr to stop this. Change it in Sophr settings.<br>${CG_CREDIT}</p>
  </div>
</div>`;
      document.documentElement.appendChild(host);
      wire(root, host, resolve, (decision) => ({ type: 'DECISION', decision, signal: x.id, label: x.label, site: location.hostname }));
    });
  }

  /** Shared buttons: cancel (default, Esc), buy anyway with a typed reason. */
  function wire(root, host, resolve, msgFor) {
    const $ = (id) => root.getElementById(id);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false, 'cancel'); } };
    let closed = false;
    let done = (allow, decision) => {
      if (closed) return; closed = true;
      host.remove(); document.removeEventListener('keydown', onKey, true);
      send({ ...msgFor(decision), reason: $('reason') ? $('reason').value : '', logId: currentLogId });
      resolve(allow);
    };
    document.addEventListener('keydown', onKey, true);
    // keys typed on the card stay on the card (page hotkeys do not fire, the page cannot read the reason),
    // and Tab cycles inside it instead of reaching the page behind
    for (const t of ['keydown', 'keyup', 'keypress']) host.addEventListener(t, (e) => e.stopPropagation());
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...root.querySelectorAll('button:not([disabled]), textarea, a[href]')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(root.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i + 1) % f.length;
      e.preventDefault(); f[n].focus();
    });
    // a page that removes the card does not get the buy through: that counts as cancel
    const gone = setInterval(() => { if (!host.isConnected) { clearInterval(gone); done(false, 'cancel'); } }, 500);
    const done0 = done;
    done = (a, d) => { clearInterval(gone); done0(a, d); };
    $('cancel').onclick = () => done(false, 'cancel');
    $('anyway').onclick = () => { $('why').classList.add('on'); $('anyway').disabled = true; $('reason').focus(); };
    $('reason').oninput = () => { $('confirm').disabled = $('reason').value.trim().length < 3; };
    $('confirm').onclick = () => done(true, 'proceed');
    $('cancel').focus();
  }

  /** One row with your own record for a signal (closed buys): "7/10 lost · -$80", tagged when it cost you. */
  function mineRow(label, p) {
    const all = p.closed ? `${p.lost} of ${p.closed} lost · net <span class="${p.usd < 0 ? 'neg' : ''}">${usd(p.usd)}</span>` : 'none closed yet';
    return `<div class="row"><span class="lbl">${label}${p.costYou ? '<i class="cost">Cost you</i>' : ''}</span><b class="num">${all}</b></div>`;
  }
  /** Your own chase record (closed add-ons above 1.1x), and the same for the band this buy is in. */
  function mine(p, rec) {
    if (!p) return `<div class="row"><span>Your past add-ons</span><b class="num">${rec.n ? `${rec.lost}/${rec.n} lost` : 'none yet'}</b></div>`;
    const band = p.band && p.band.closed ? `<div class="row"><span>Yours at ${esc(p.band.label)}</span><b class="num">${p.band.lost}/${p.band.closed} lost</b></div>` : '';
    return mineRow('Your add-ons', p) + band;
  }
  /** The research line: how add-ons above 1.1x did against other buys on wallets kept apart from the tuning. */
  const CG_CREDIT = '<a class="cg" href="https://www.coingecko.com/en/api/?utm_source=sophr&amp;utm_medium=referral" target="_blank" rel="noopener">Powered by Coingecko API</a>';
  function foot(v) {
    const s = v.stats || {};
    return Number.isFinite(s.pyramidMedianR) ? `Read-only. On wallets kept apart from the tuning, buys like this returned a median ${pct(s.pyramidMedianR)}, other buys ${pct(s.otherMedianR)}.` : 'Read-only.';
  }

  function showCard(v, extra = []) {
    addFonts();
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
      const root = host.attachShadow({ mode: 'closed' });
      const red = v.level === 'red';
      const rec = v.record || { n: 0 };
      const ov = v.overrides || { n: 0 };
      const dose = (v.stats && v.stats.dose) || null;
      const pos = Math.max(0, Math.min(1, (v.rel - 1) / 1.5)) * 100;      // gauge scale 1.0x .. 2.5x
      const band = v.rel > 2 ? 2 : v.rel > 1.5 ? 1 : 0;
      const gauge = `
    <div class="gauge" role="img" aria-label="Price is ${v.rel.toFixed(2)} times your first buy">
      <div class="track"><span></span><span></span><span></span><span></span><i style="left:${pos.toFixed(1)}%"></i></div>
      <div class="ticks"><span style="left:6.67%">1.1×</span><span style="left:33.33%">1.5×</span><span style="left:66.67%">2×</span></div>
    </div>`;
      const med = dose ? dose[band] : v.population;
      const LV = red ? '#f2625a' : '#f0a93e';
      const LVS = red ? 'rgba(242,98,90,.14)' : 'rgba(240,169,62,.14)';
      root.innerHTML = `
<style>${cardCss(LV, LVS, red ? '#ff8a82' : LV)}</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="u t" aria-describedby="d">
  <div class="card">
    <div class="top"><svg class="logo" viewBox="0 0 60 76" aria-hidden="true"><g fill="currentColor"><path d="M0 27 Q0 25 1.85 24.23 L60 0 L60 13 L0 38 Z"/><path d="M0 50.5 L60 25.5 L60 36.5 Q60 38.5 58.15 39.27 L0 63.5 Z"/><path d="M17.5 68.7 L45.5 57 L45.5 67 L30.5 76 Z"/></g></svg>Sophr<span class="tag">${red ? 'Far above entry' : 'Chasing a winner'}</span></div>
    <div class="body">
      <div class="big"><span class="num" id="u">${pct(v.rel - 1)}</span><span>vs your first buy</span></div>
      <h1 id="t">You already hold ${esc(v.symbol)}</h1>
      <p id="d">Adding now buys it at a worse price${red && Number.isFinite(v.vol24) ? ', in a thin market' : ''}.</p>
      ${gauge}
      <div class="facts">
        <div class="row"><span>Typical add-on at this level</span><b class="num neg">${pct(med.r)}</b></div>
        ${mine(v.profile, rec)}
        ${extra.map((y) => `<div class="row"><span>Also</span><b>${esc(y.label)}</b></div>`).join('')}
        ${ov.n ? `<div class="row"><span>Your overrides</span><b class="num">${ov.closed ? `${ov.lost}/${ov.closed} lost` : ov.n}</b></div>` : ''}
      </div>
      <div class="btns"><button class="primary" id="cancel">Cancel buy</button><button id="anyway">Buy anyway</button></div>
      <div class="why" id="why">
        <textarea id="reason" placeholder="Why is this one different?" maxlength="280" aria-label="Reason for buying anyway"></textarea>
        <div class="btns"><button id="confirm" disabled>Confirm buy</button></div>
      </div>
    </div>
    <p class="foot">${foot(v)}<br>${CG_CREDIT}</p>
  </div>
</div>`;
      document.documentElement.appendChild(host);
      wire(root, host, resolve, (decision) => ({ type: 'DECISION', decision, mint: v.mint, symbol: v.symbol, rel: v.rel, level: v.level, site: location.hostname }));
    });
  }

  // ---------- the Sophr panel: what the toolbar button opens on a web page, floating top right with soft corners.
  // It is the extension's own popup page in a frame; the page can't read it. Escape or a click outside closes it.
  if (window === window.top) {
    let panel = null, frame = null;
    const closePanel = () => {
      if (!panel) return;
      const p = panel; panel = frame = null;
      p.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(.98)' }], { duration: 140, easing: 'ease-in' }).onfinish = () => p.remove();
    };
    const openPanel = () => {
      panel = document.createElement('div');
      const root = panel.attachShadow({ mode: 'closed' });
      frame = document.createElement('iframe');
      frame.src = chrome.runtime.getURL('ui/popup.html') + '?embed=1';
      frame.title = 'Sophr';
      frame.setAttribute('allowtransparency', 'true');
      const st = document.createElement('style');
      st.textContent = `:host { all: initial; position: fixed; top: 10px; right: 12px; z-index: 2147483647; }
        iframe { display: block; width: 340px; height: 420px; border: 1px solid rgba(255,255,255,.14); border-radius: 22px; background: #050807;
          box-shadow: 0 30px 80px -20px rgba(0,0,0,.75), 0 0 0 1px rgba(0,0,0,.4); color-scheme: dark; transition: height .2s ease; }`;
      root.append(st, frame);
      document.documentElement.appendChild(panel);
      panel.animate([{ opacity: 0, transform: 'translateY(-8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
    };
    chrome.runtime.onMessage.addListener((m, s, reply) => {
      if (!m || m.type !== 'PANEL_TOGGLE') return;
      panel ? closePanel() : openPanel();
      reply({ ok: true });
    });
    // the panel page tells its height and when it is done (it opened a tab or the side panel)
    addEventListener('message', (e) => {
      if (!frame || e.source !== frame.contentWindow || !e.data || typeof e.data.sophrPanel !== 'string') return;
      if (e.data.sophrPanel === 'size' && e.data.h > 0) frame.style.height = Math.min(Math.ceil(e.data.h) + 2, innerHeight - 20) + 'px';
      if (e.data.sophrPanel === 'close') closePanel();
    });
    addEventListener('keydown', (e) => { if (panel && e.key === 'Escape') closePanel(); }, true);
    addEventListener('pointerdown', (e) => { if (panel && !e.composedPath().includes(panel)) closePanel(); }, true);
    send({ type: 'PANEL_READY' });
  }
})();
