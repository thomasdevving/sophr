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

  function showCard(v) {
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
      const root = host.attachShadow({ mode: 'closed' });
      const red = v.level === 'red';
      const rec = v.record || { n: 0 };
      const ov = v.overrides || { n: 0 };
      const dose = (v.stats && v.stats.dose) || null;
      const pos = Math.max(0, Math.min(1, (v.rel - 1) / 1.5)) * 100;      // gauge scale 1.0x .. 2.5x
      const band = v.rel > 2 ? 3 : v.rel > 1.5 ? 2 : v.rel > 1.1 ? 1 : 0;
      const gauge = dose ? `
    <div class="gauge" role="img" aria-label="Price is ${v.rel.toFixed(2)} times your first buy">
      <div class="track"><span></span><span></span><span></span><span></span><i style="left:${pos.toFixed(1)}%"></i></div>
      <div class="glab"><span${band === 0 ? ' class="on"' : ''}><b>1×</b></span>${dose.map((d, i) => `<span${band === i + 1 ? ' class="on"' : ''}><b>${esc(d.label)}</b>${pct(d.r)}</span>`).join('')}</div>
      <p class="gcap">Median outcome of add-ons in each band, holdout wallets</p>
    </div>` : '';
      root.innerHTML = `
<style>
  :host { all: initial; }
  * { box-sizing: border-box; }
  .back { position: fixed; inset: 0; background: rgba(5,6,7,.66); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: grid; place-items: center; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif; color: #f1f1ee; -webkit-font-smoothing: antialiased; animation: fade .18s ease-out; }
  .card { width: min(420px, calc(100vw - 24px)); background: #131418; border-radius: 22px; padding: 20px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.07), 0 30px 80px -20px rgba(0,0,0,.85); animation: pop .32s cubic-bezier(.22,1,.36,1); }
  .top { display: flex; align-items: center; gap: 9px; font: 650 15px/1 -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; letter-spacing: -.02em; }
  .mark { width: 20px; height: 20px; border-radius: 6px; background: #d2f45c; transform: rotate(-12deg); position: relative; }
  .mark::after { content: ""; position: absolute; left: 4px; right: 4px; top: 8px; height: 4px; border-radius: 2px; background: #131418; }
  .chip { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font: 600 12px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif; padding: 6px 10px; border-radius: 999px; background: ${red ? 'rgba(255,97,89,.14)' : 'rgba(245,180,60,.14)'}; color: ${red ? '#ff6159' : '#f5b43c'}; letter-spacing: 0; }
  .chip i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .num { font-variant-numeric: tabular-nums; }
  .hero { margin: 22px 0 4px; }
  .up { display: block; font: 700 52px/1 -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; letter-spacing: -.04em; color: ${red ? '#ff6159' : '#f5b43c'}; }
  h1 { font: 650 19px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; letter-spacing: -.02em; margin: 8px 0 6px; }
  p { margin: 0; color: #a2a6ae; font-size: 13px; }
  .gauge { margin: 18px 0 0; }
  .track { position: relative; height: 8px; display: grid; grid-template-columns: 6.6fr 26.7fr 33.3fr 33.4fr; gap: 3px; }
  .track span { border-radius: 4px; background: #22252b; }
  .track span:nth-child(2) { background: rgba(245,180,60,.35); } .track span:nth-child(3) { background: rgba(245,180,60,.6); } .track span:nth-child(4) { background: rgba(255,97,89,.6); }
  .track i { position: absolute; top: -5px; width: 4px; height: 18px; border-radius: 2px; background: #f1f1ee; box-shadow: 0 0 0 3px #131418; transform: translateX(-2px); }
  .glab { display: grid; grid-template-columns: 6.6fr 26.7fr 33.3fr 33.4fr; gap: 3px; margin-top: 8px; font-size: 11px; color: #868b94; }
  .glab span { display: flex; flex-direction: column; white-space: nowrap; }
  .glab b { color: #a2a6ae; font-weight: 600; } .glab .on b { color: #f1f1ee; }
  .gcap { font-size: 11px; color: #868b94; margin-top: 6px; }
  .facts { margin: 16px 0; background: #1a1c21; border-radius: 14px; padding: 4px 14px; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; font-size: 13px; color: #a2a6ae; }
  .row + .row { box-shadow: inset 0 1px 0 rgba(255,255,255,.06); }
  .row b { color: #f1f1ee; font-weight: 650; white-space: nowrap; }
  .btns { display: flex; gap: 8px; }
  button { font: 600 14px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif; border-radius: 999px; padding: 13px 16px; cursor: pointer; border: 0; background: #1a1c21; color: #f1f1ee; box-shadow: inset 0 0 0 1px rgba(255,255,255,.11); transition: transform .1s cubic-bezier(.22,1,.36,1), background .15s; }
  button:hover { background: #22252b; } button:active { transform: scale(.97); }
  button.primary { flex: 1; background: #d2f45c; color: #12150a; box-shadow: none; } button.primary:hover { background: #dcf77c; }
  button:disabled { opacity: .4; cursor: default; transform: none; }
  button:focus-visible { outline: 2px solid #d2f45c; outline-offset: 2px; }
  .why { display: none; margin-top: 12px; }
  .why.on { display: block; animation: pop .25s cubic-bezier(.22,1,.36,1); }
  textarea { width: 100%; min-height: 68px; resize: vertical; background: #0a0b0d; color: #f1f1ee; border: 0; box-shadow: inset 0 0 0 1px rgba(255,255,255,.11); border-radius: 12px; padding: 10px 12px; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif; caret-color: #d2f45c; outline: none; }
  textarea::placeholder { color: #868b94; }
  textarea:focus { box-shadow: inset 0 0 0 1px #d2f45c; }
  .why .btns { margin-top: 8px; justify-content: flex-end; }
  .foot { margin-top: 14px; font-size: 11px; color: #868b94; }
  ::selection { background: #d2f45c; color: #12150a; }
  @keyframes fade { from { opacity: 0 } } @keyframes pop { from { transform: translateY(6px) scale(.98); opacity: 0 } }
  @media (prefers-reduced-motion: reduce) { .back, .card, .why.on { animation: none; } }
</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="u t" aria-describedby="d">
  <div class="card">
    <div class="top"><span class="mark"></span>Tilt<span class="chip"><i></i>${red ? 'Far above entry, thin market' : 'Chasing your own winner'}</span></div>
    <div class="hero">
      <span class="up num" id="u">${pct(v.rel - 1)}</span>
      <h1 id="t">${esc(v.symbol)} above your first buy</h1>
      <p id="d">You already hold it. Adding now buys the same token at a much worse price${red && Number.isFinite(v.vol24) ? ', in a thin market' : ''}.</p>
    </div>
    ${gauge}
    <div class="facts">
      ${dose ? '' : `<div class="row"><span>Add-ons ${esc(v.population.label)} above entry · median outcome</span><b class="num">${pct(v.population.r)}</b></div>`}
      <div class="row"><span>Your earlier pyramid buys (closed)</span><b class="num">${rec.n ? `${rec.lost}/${rec.n} lost · ${usd(rec.pnl)}` : 'none yet'}</b></div>
      ${ov.n ? `<div class="row"><span>Times you overrode Tilt</span><b class="num">${ov.n}${ov.closed ? ` · ${ov.lost}/${ov.closed} lost` : ''}</b></div>` : ''}
    </div>
    <div class="btns"><button class="primary" id="cancel">Cancel buy</button><button id="anyway">Buy anyway</button></div>
    <div class="why" id="why">
      <textarea id="reason" placeholder="Why is this add-on different? Saved to your Tilt log." maxlength="280" aria-label="Reason for buying anyway"></textarea>
      <div class="btns"><button id="confirm" disabled>Confirm buy</button></div>
    </div>
    <p class="foot">Tilt is read-only and never signs. In a holdout test on ${v.stats.wallets} wallets, skipping these buys beat simply trading smaller for ${Math.round(v.stats.beat * 100)}% of traders.</p>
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
