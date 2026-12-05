/* Tilt content script: bridges the page hook and the background worker, shows the Tilt card, and runs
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

  async function runCheck(payload) {
    const hints = await pageHints();
    return withTimeout(send({ type: 'CHECK', wallet: payload.wallet, keys: payload.keys || [], candidates: hints.candidates, sellHint: hints.sellHint }), CHECK_TIMEOUT);
  }

  // ---------- page hook bridge
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || !e.data[TAG]) return;
    const d = e.data;
    if (d[TAG] === 'wallet') { send({ type: 'WALLET', wallet: d.wallet }); return; }
    if (d[TAG] !== 'check') return;
    let allow = true;
    try {
      const r = await runCheck(d.payload);
      if (r && r.flagged) allow = await showCard(r.verdict);
    } catch (err) { allow = true; }
    window.postMessage({ [TAG]: 'result', id: d.id, allow }, '*');
  });

  // ---------- the Tilt card
  const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%';
  const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let fontsAdded = false;
  function addFonts() {
    if (fontsAdded || !document.fonts || typeof FontFace === 'undefined') return;
    fontsAdded = true;
    try {
      for (const [fam, file] of [['TiltChivo', 'chivo'], ['TiltUnbounded', 'unbounded']]) {
        const f = new FontFace(fam, `url(${chrome.runtime.getURL(`ui/fonts/${file}.woff2`)}) format("woff2")`, { weight: '100 900' });
        document.fonts.add(f); f.load().catch(() => {});
      }
    } catch (e) { /* fall back to system fonts */ }
  }

  function showCard(v) {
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
      const SANS = '"TiltChivo", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const DISP = '"TiltUnbounded", "TiltChivo", -apple-system, sans-serif';
      const LV = red ? '#f2625a' : '#f0a93e';
      const LVS = red ? 'rgba(242,98,90,.14)' : 'rgba(240,169,62,.14)';
      root.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; }
  .back { position: fixed; inset: 0; background: rgba(2,5,4,.62); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); display: grid; place-items: center; font: 400 14px/1.5 ${SANS}; color: #eef3ef; -webkit-font-smoothing: antialiased; animation: fade .2s ease-out; }
  .card { position: relative; width: min(400px, calc(100vw - 24px)); border-radius: 24px; overflow: hidden; border: 1px solid rgba(255,255,255,.1);
    background: radial-gradient(120% 70% at 50% 0%, rgba(40,170,105,.22), transparent 60%), linear-gradient(180deg, rgba(18,30,25,.96), rgba(7,12,10,.97));
    box-shadow: 0 30px 80px -24px rgba(0,0,0,.85); animation: pop .34s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 10px; padding: 18px 20px 0; font: 600 14px/1 ${DISP}; }
  .logo { width: 20px; color: #3ee08f; overflow: visible; }
  .tag { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font: 600 12px/1 ${SANS}; color: ${red ? '#ff8a82' : LV}; background: ${LVS}; padding: 6px 10px; border-radius: 999px; }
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
  ::selection { background: #3ee08f; color: #03140b; }
  @keyframes fade { from { opacity: 0 } } @keyframes pop { from { transform: translateY(10px) scale(.985); opacity: 0; filter: blur(4px) } }
  @media (prefers-reduced-motion: reduce) { .back, .card, .why.on { animation: none; } }
</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="u t" aria-describedby="d">
  <div class="card">
    <div class="top"><svg class="logo" viewBox="0 0 610 495" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="28" stroke-linejoin="round"><path d="M46 193 L586 21 L571 163 L30 331 Z"/><path d="M24 431 C120 418 205 398 262 362 C320 324 352 296 418 296 L559 296 L559 471 L20 471 Z"/></g></svg>Tilt<span class="tag">${red ? 'Far above entry' : 'Chasing a winner'}</span></div>
    <div class="body">
      <div class="big"><span class="num" id="u">${pct(v.rel - 1)}</span><span>vs your first buy</span></div>
      <h1 id="t">You already hold ${esc(v.symbol)}</h1>
      <p id="d">Adding now buys it at a worse price${red && Number.isFinite(v.vol24) ? ', in a thin market' : ''}.</p>
      ${gauge}
      <div class="facts">
        <div class="row"><span>Typical add-on at this level</span><b class="num neg">${pct(med.r)}</b></div>
        <div class="row"><span>Your past add-ons</span><b class="num">${rec.n ? `${rec.lost}/${rec.n} lost` : 'none yet'}</b></div>
        ${ov.n ? `<div class="row"><span>Your overrides</span><b class="num">${ov.closed ? `${ov.lost}/${ov.closed} lost` : ov.n}</b></div>` : ''}
      </div>
      <div class="btns"><button class="primary" id="cancel">Cancel buy</button><button id="anyway">Buy anyway</button></div>
      <div class="why" id="why">
        <textarea id="reason" placeholder="Why is this one different?" maxlength="280" aria-label="Reason for buying anyway"></textarea>
        <div class="btns"><button id="confirm" disabled>Confirm buy</button></div>
      </div>
    </div>
    <p class="foot">Read-only. Blocking these buys helped ${Math.round(v.stats.beat * 100)}% of ${v.stats.wallets} tested wallets.</p>
  </div>
</div>`;
      document.documentElement.appendChild(host);
      const $ = (id) => root.getElementById(id);
      const done = (allow, decision) => {
        host.remove(); document.removeEventListener('keydown', onKey, true);
        send({ type: 'DECISION', decision, reason: $('reason') ? $('reason').value : '', mint: v.mint, symbol: v.symbol, rel: v.rel, level: v.level, site: location.hostname });
        resolve(allow);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false, 'cancel'); } };
      document.addEventListener('keydown', onKey, true);
      $('cancel').onclick = () => done(false, 'cancel');
      $('anyway').onclick = () => { $('why').classList.add('on'); $('anyway').disabled = true; $('reason').focus(); };
      $('reason').oninput = () => { $('confirm').disabled = $('reason').value.trim().length < 3; };
      $('confirm').onclick = () => done(true, 'proceed');
      $('cancel').focus();
    });
  }

  // ---------- experimental: axiom.trade click guard (no wallet popup there to hook)
  if (/(^|\.)axiom\.trade$/.test(location.hostname)) {
    let bypass = false;
    document.addEventListener('click', async (e) => {
      if (bypass) return;
      const btn = e.target.closest && e.target.closest('button');
      if (!btn || !/^\s*buy\b/i.test(btn.textContent || '')) return;
      const { axiomGuard = true } = await chrome.storage.local.get('axiomGuard').catch(() => ({}));
      if (!axiomGuard) return;
      e.preventDefault(); e.stopImmediatePropagation();
      let allow = true;
      try { const r = await runCheck({}); if (r && r.flagged) allow = await showCard(r.verdict); } catch (err) { allow = true; }
      if (allow) { bypass = true; btn.click(); setTimeout(() => { bypass = false; }, 0); }
    }, true);
  }
})();
