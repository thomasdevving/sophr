/* Sophr content script: bridges the page hook and the background worker, shows the Sophr card, and runs
 * the experimental click guard on axiom.trade (Axiom signs with an embedded wallet, so there is no
 * wallet popup to hook; the background watcher covers it after the fact).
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

  async function runCheck(payload) {
    const hints = await hintsNow();
    const wallet = typeof payload.wallet === 'string' && B58.test(payload.wallet) ? payload.wallet : undefined;
    const keys = Array.isArray(payload.keys) ? payload.keys.filter((k) => typeof k === 'string' && B58.test(k)).slice(0, 64) : [];
    return withTimeout(send({ type: 'CHECK', wallet, keys, candidates: hints.candidates, sellHint: hints.sellHint, side: sideNow() }), CHECK_TIMEOUT);
  }

  // ---------- page hook bridge (only the hook holds the other end of this port)
  port.onmessage = async (m) => {
    const d = m.data || {};
    if (d.type === 'wallet') {
      if (typeof d.wallet !== 'string' || !B58.test(d.wallet)) return;
      send({ type: 'WALLET', wallet: d.wallet }); walletSeen = true; startWarm(); warmUp(true); return;
    }
    if (d.type !== 'check' || typeof d.id !== 'string') return;
    // keep beating while this check or its card is open: the hook lets the buy through only if we go quiet
    const beat = () => port.postMessage({ type: 'alive', id: d.id });
    beat();
    const hb = setInterval(beat, 2000);
    let allow = true;
    try { allow = await present(await runCheck(d.payload || {})); } catch (err) { allow = true; }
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
  const LOGO = '<svg class="logo" viewBox="0 0 610 495" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="28" stroke-linejoin="round"><path d="M46 193 L586 21 L571 163 L30 331 Z"/><path d="M24 431 C120 418 205 398 262 362 C320 324 352 296 418 296 L559 296 L559 471 L20 471 Z"/></g></svg>';

  const cardCss = (LV, LVS, TAG) => `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .back { position: fixed; inset: 0; background: rgba(2,5,4,.62); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); display: grid; place-items: center; font: 400 14px/1.5 ${SANS}; color: #eef3ef; -webkit-font-smoothing: antialiased; animation: fade .2s ease-out; }
  .card { position: relative; width: min(400px, calc(100vw - 24px)); border-radius: 24px; overflow: hidden; border: 1px solid rgba(255,255,255,.1);
    background: radial-gradient(120% 70% at 50% 0%, rgba(40,170,105,.22), transparent 60%), linear-gradient(180deg, rgba(18,30,25,.96), rgba(7,12,10,.97));
    box-shadow: 0 30px 80px -24px rgba(0,0,0,.85); animation: pop .34s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 10px; padding: 18px 20px 0; font: 600 14px/1 ${DISP}; }
  .logo { width: 20px; color: #3ee08f; overflow: visible; }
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
  .logo { width: 16px; color: #3ee08f; overflow: visible; }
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
    const x = sigs[0], rs = x.research;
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
        ${x.mine && x.mine.costYou && x.personal ? `<div class="row"><span>Blocking it for wallets with a history like yours</span><b class="num">helped ${Math.round(x.personal.beat * 100)}%</b></div>`
          : rs && Number.isFinite(rs.beat) ? `<div class="row"><span>Blocking this on ${rs.wallets} wallets</span><b class="num">helped ${Math.round(rs.beat * 100)}%</b></div>` : ''}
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
    const all = p.closed ? `${p.lost}/${p.closed} lost · <span class="${p.usd < 0 ? 'neg' : ''}">${usd(p.usd)}</span>` : 'none closed yet';
    return `<div class="row"><span class="lbl">${label}${p.costYou ? '<i class="cost">Cost you</i>' : ''}</span><b class="num">${all}</b></div>`;
  }
  /** Your own chase record (closed add-ons above 1.1x), and the same for the band this buy is in. */
  function mine(p, rec) {
    if (!p) return `<div class="row"><span>Your past add-ons</span><b class="num">${rec.n ? `${rec.lost}/${rec.n} lost` : 'none yet'}</b></div>`;
    const band = p.band && p.band.closed ? `<div class="row"><span>Yours at ${esc(p.band.label)}</span><b class="num">${p.band.lost}/${p.band.closed} lost</b></div>` : '';
    return mineRow('Your add-ons', p) + band;
  }
  /** The research line: for a history like yours when the strict rule matches, else for all tested wallets. */
  const CG_CREDIT = '<a class="cg" href="https://www.coingecko.com/" target="_blank" rel="noopener">Data provided by CoinGecko</a>';
  function foot(v) {
    const P = v.personal;
    if (v.profile && v.profile.costYou && P) return `Read-only. For wallets whose history showed chasing cost them, blocking it afterwards helped ${Math.round(P.beat * 100)}% of ${P.n}.`;
    return `Read-only. Blocking these buys helped ${Math.round(v.stats.beat * 100)}% of ${v.stats.wallets} tested wallets.`;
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
    <div class="top"><svg class="logo" viewBox="0 0 610 495" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="28" stroke-linejoin="round"><path d="M46 193 L586 21 L571 163 L30 331 Z"/><path d="M24 431 C120 418 205 398 262 362 C320 324 352 296 418 296 L559 296 L559 471 L20 471 Z"/></g></svg>Sophr<span class="tag">${red ? 'Far above entry' : 'Chasing a winner'}</span></div>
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

  /** A small status line at the bottom of the page (Axiom guard), in its own closed shadow root. */
  let flashHost = null, flashTimer = 0;
  function flash(text, ms = 2500) {
    if (!flashHost) {
      flashHost = document.createElement('div');
      flashHost.style.cssText = 'all:initial;position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;';
      const r = flashHost.attachShadow({ mode: 'closed' });
      r.innerHTML = '<style>p{margin:0;padding:10px 16px;border-radius:12px;background:#0d1a14;border:1px solid rgba(62,224,143,.4);color:#eef3ef;font:500 13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)}</style><p role="status"></p>';
      flashHost.msg = r.querySelector('p');
    }
    flashHost.msg.textContent = text;
    document.documentElement.appendChild(flashHost);
    clearTimeout(flashTimer); flashTimer = setTimeout(() => flashHost.remove(), ms);
  }

  // ---------- experimental: axiom.trade click guard (no wallet popup there to hook)
  if (/(^|\.)axiom\.trade$/.test(location.hostname)) {
    // The click has to be stopped synchronously: after any await the event has already reached Axiom.
    // So the setting is read up front and kept current, and a click that arrives while a check runs is swallowed.
    let enabled = true, bypass = false, busy = false;
    chrome.storage.local.get('axiomGuard').then((r) => { enabled = r.axiomGuard !== false; }).catch(() => {});
    chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.axiomGuard) enabled = c.axiomGuard.newValue !== false; });
    document.addEventListener('click', (e) => {
      if (bypass || !enabled) return;
      const btn = e.target.closest && e.target.closest('button, [role="button"]');
      if (!btn || !/^\s*buy\b/i.test(btn.textContent || '')) return;
      // a Buy/Sell switch is not an order
      if (btn.getAttribute('role') === 'tab' || btn.closest('[role="tablist"]') || btn.hasAttribute('aria-selected') || btn.hasAttribute('aria-pressed')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (busy) { flash('Sophr is still checking your last Buy click.'); return; }
      busy = true;
      const wait = setTimeout(() => flash('Sophr is checking this buy…'), 600);
      (async () => {
        let allow = true;
        try { allow = await present(await runCheck({})); } catch (err) { allow = true; }
        clearTimeout(wait); busy = false; if (flashHost) flashHost.remove();
        if (!allow) return;
        if (btn.isConnected) { bypass = true; try { btn.click(); } finally { bypass = false; } }
        else flash('The Buy button changed while Sophr checked, so the order was not sent. Click Buy again.', 6000);
      })();
    }, true);
  }
})();
