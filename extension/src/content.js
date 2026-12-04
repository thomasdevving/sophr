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
      root.innerHTML = `
<style>
  :host { all: initial; }
  .back { position: fixed; inset: 0; background: rgba(6,7,8,.62); backdrop-filter: blur(3px); display: grid; place-items: center; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif; color: #ecebe8; animation: fade .16s ease-out; }
  .card { width: min(440px, calc(100vw - 32px)); background: #15171a; border: 1px solid #262a30; border-radius: 14px; padding: 20px 20px 16px; box-shadow: 0 24px 64px -16px rgba(0,0,0,.7), 0 0 0 1px ${red ? 'rgba(239,93,93,.45)' : 'rgba(242,178,74,.4)'}; animation: pop .2s cubic-bezier(.2,.9,.3,1.2); }
  .top { display: flex; align-items: center; gap: 8px; font-weight: 650; }
  .mark { width: 18px; height: 18px; border-radius: 5px; background: #6fd38a; transform: rotate(-12deg); }
  .chip { margin-left: auto; font-size: 12px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: ${red ? 'rgba(239,93,93,.15)' : 'rgba(242,178,74,.14)'}; color: ${red ? '#ef5d5d' : '#f2b24a'}; }
  h1 { font-size: 20px; line-height: 1.25; margin: 16px 0 6px; letter-spacing: -.01em; font-weight: 650; }
  .num { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }
  p { margin: 0; color: #9aa0a8; }
  .facts { margin: 14px 0 16px; border-top: 1px solid #262a30; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid #262a30; font-size: 13px; color: #9aa0a8; }
  .row b { color: #ecebe8; font-weight: 600; white-space: nowrap; }
  .btns { display: flex; gap: 8px; }
  button { font: inherit; border-radius: 10px; padding: 10px 14px; cursor: pointer; border: 1px solid #262a30; background: #1b1e22; color: #ecebe8; transition: transform .08s, border-color .15s; }
  button:hover { border-color: #3a3f47; } button:active { transform: scale(.97); }
  button.primary { flex: 1; background: #ecebe8; color: #0d0e10; border-color: #ecebe8; font-weight: 650; }
  button:disabled { opacity: .4; cursor: default; }
  button:focus-visible, textarea:focus-visible { outline: 2px solid #7c9be0; outline-offset: 2px; }
  .why { display: none; margin-top: 12px; }
  .why.on { display: block; }
  textarea { width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; background: #0d0e10; color: #ecebe8; border: 1px solid #262a30; border-radius: 10px; padding: 9px 11px; font: 13px/1.4 inherit; }
  .why .btns { margin-top: 8px; justify-content: flex-end; }
  .foot { margin-top: 12px; font-size: 11px; color: #80858e; }
  @keyframes fade { from { opacity: 0 } } @keyframes pop { from { transform: scale(.96); opacity: 0 } }
  @media (prefers-reduced-motion: reduce) { .back, .card { animation: none; } }
</style>
<div class="back" role="dialog" aria-modal="true" aria-labelledby="t">
  <div class="card">
    <div class="top"><span class="mark"></span>Tilt<span class="chip">${red ? 'Red flag' : 'Chasing your own winner'}</span></div>
    <h1 id="t">${esc(v.symbol)} is <span class="num">${pct(v.rel - 1)}</span> above your first buy</h1>
    <p>You already hold it. Adding now means buying the same token at a much worse price${red && Number.isFinite(v.vol24) ? ', in a thin market' : ''}.</p>
    <div class="facts">
      <div class="row"><span>Add-ons ${esc(v.population.label)} above entry · median outcome</span><b class="num">${pct(v.population.r)}</b></div>
      <div class="row"><span>Your earlier pyramid buys (closed)</span><b class="num">${rec.n ? `${rec.lost}/${rec.n} lost · ${usd(rec.pnl)}` : 'none yet'}</b></div>
      ${ov.n ? `<div class="row"><span>Times you overrode Tilt</span><b class="num">${ov.n}${ov.closed ? ` · ${ov.lost}/${ov.closed} lost` : ''}</b></div>` : ''}
    </div>
    <div class="btns"><button class="primary" id="cancel">Cancel buy</button><button id="anyway">Buy anyway</button></div>
    <div class="why" id="why">
      <textarea id="reason" placeholder="Why is this add-on different? (saved to your Tilt log)" maxlength="280"></textarea>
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
