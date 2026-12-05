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
      for (const [fam, file] of [['TiltChivo', 'chivo'], ['TiltChivoMono', 'chivo-mono']]) {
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
      const MONO = '"TiltChivoMono", ui-monospace, "SF Mono", Menlo, monospace';
      const LV = red ? '#ef5f58' : '#e9a23b';
      root.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; }
  .back { position: fixed; inset: 0; background: rgba(4,8,10,.72); display: grid; place-items: center; font: 400 14px/1.45 ${SANS}; color: #e4e9e6; -webkit-font-smoothing: antialiased; animation: fade .2s ease-out; }
  .card { width: min(400px, calc(100vw - 24px)); background: #10181b; border: 1px solid #2c3e45; border-radius: 8px; overflow: hidden; box-shadow: 0 24px 60px -18px rgba(0,0,0,.8); animation: pop .3s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 9px; padding: 12px 18px; border-bottom: 1px solid #213036; font-weight: 700; font-size: 14px; }
  .mark { width: 16px; height: 16px; border-radius: 4px; background: #4fd8b4; transform: rotate(-12deg); position: relative; }
  .mark::after { content: ""; position: absolute; left: 3px; right: 3px; top: 6px; height: 3px; border-radius: 1px; background: #10181b; }
  .tag { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: ${LV}; }
  .tag::before { content: ""; width: 7px; height: 7px; border-radius: 2px; background: currentColor; }
  .body { padding: 18px 18px 16px; }
  .num { font-family: ${MONO}; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .big { display: flex; align-items: baseline; gap: 10px; }
  .big .num { font-size: 40px; font-weight: 500; line-height: 1; letter-spacing: -.045em; color: ${LV}; }
  .big span:last-child { color: #8f9e9f; font-size: 13px; }
  h1 { font-size: 17px; font-weight: 700; margin: 10px 0 4px; letter-spacing: -.01em; }
  p { margin: 0; color: #8f9e9f; font-size: 13px; }
  .gauge { margin-top: 16px; }
  .track { position: relative; height: 6px; display: grid; grid-template-columns: 6.6fr 26.7fr 33.3fr 33.4fr; gap: 2px; }
  .track span { background: #1b282d; }
  .track span:nth-child(2) { background: rgba(233,162,59,.35); } .track span:nth-child(3) { background: rgba(233,162,59,.65); } .track span:nth-child(4) { background: rgba(239,95,88,.7); }
  .track i { position: absolute; top: -4px; width: 2px; height: 14px; background: #e4e9e6; transform: translateX(-1px); }
  .ticks { position: relative; height: 14px; margin-top: 5px; font: 11px ${MONO}; color: #758587; }
  .ticks span { position: absolute; transform: translateX(-50%); }
  .facts { margin: 16px 0 0; border-top: 1px solid #213036; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; font-size: 13px; color: #8f9e9f; border-bottom: 1px solid #213036; }
  .row b { color: #e4e9e6; font-weight: 500; white-space: nowrap; }
  .row b.neg { color: #ef5f58; }
  .btns { display: flex; gap: 8px; margin-top: 16px; }
  button { font: 600 14px/1 ${SANS}; border-radius: 5px; padding: 12px 16px; cursor: pointer; border: 1px solid #2c3e45; background: #152024; color: #e4e9e6; transition: transform .1s cubic-bezier(.22,1,.36,1), background .15s, border-color .15s; }
  button:hover { background: #1b282d; border-color: #3a525a; } button:active { transform: translateY(1px); }
  button.primary { flex: 1; background: #4fd8b4; border-color: #4fd8b4; color: #04221a; } button.primary:hover { background: #6be3c3; border-color: #6be3c3; }
  button:disabled { opacity: .4; cursor: default; transform: none; }
  button:focus-visible { outline: 2px solid #4fd8b4; outline-offset: 2px; }
  .why { display: none; margin-top: 10px; }
  .why.on { display: block; animation: pop .25s cubic-bezier(.22,1,.36,1); }
  textarea { width: 100%; min-height: 64px; resize: vertical; background: #0b1114; color: #e4e9e6; border: 1px solid #2c3e45; border-radius: 5px; padding: 9px 11px; font: 13px/1.4 ${SANS}; caret-color: #4fd8b4; outline: none; }
  textarea::placeholder { color: #758587; }
  textarea:focus { border-color: #4fd8b4; }
  .why .btns { margin-top: 8px; justify-content: flex-end; }
  .foot { padding: 10px 18px; border-top: 1px solid #213036; font-size: 12px; color: #758587; }
  ::selection { background: #4fd8b4; color: #04221a; }
  @keyframes fade { from { opacity: 0 } } @keyframes pop { from { transform: translateY(8px); opacity: 0 } }
  @media (prefers-reduced-motion: reduce) { .back, .card, .why.on { animation: none; } }
</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="u t" aria-describedby="d">
  <div class="card">
    <div class="top"><span class="mark"></span>Tilt<span class="tag">${red ? 'Far above entry' : 'Chasing a winner'}</span></div>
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
