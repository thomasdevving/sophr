// Minimal stand-in for chrome.runtime / chrome.storage so the content script can run in a plain page.
(() => {
  const C = window.TiltCore, S = window.TILT_STATS, demo = window.TILT_DEMO.win;
  const trades = demo.trades;
  const held = [...C.heldMints(trades)];
  window.__HELD_KEY = 'HoLdTokenMint1111111111111111111111111111111';   // stands in for a held mint
  window.__log = [];
  const handlers = {
    CHECK: (m) => {
      window.__log.push({ type: 'CHECK', keys: m.keys.length, candidates: m.candidates });
      if (!m.keys.includes(window.__HELD_KEY)) return { ok: true, checked: 0 };
      const mint = held[0];
      const first = trades.find((t) => t.token === mint && t.kind === 'buy').px;
      const v = C.checkBuy(trades, mint, first * 2.4, trades[trades.length - 1].ts + 1, 400000);
      return { flagged: true, verdict: { ...v, mint, symbol: 'BONKE', population: S.dose[v.rel > 2 ? 2 : v.rel > 1.5 ? 1 : 0],
        stats: { beat: S.beat, wallets: S.walletsEvaluated, dose: S.dose }, overrides: { n: 3, closed: 2, lost: 2, pnl: -41.2 } } };
    },
    WALLET: (m) => { window.__log.push({ type: 'WALLET', wallet: m.wallet }); return { ok: true }; },
    DECISION: (m) => { window.__log.push({ type: 'DECISION', decision: m.decision, reason: m.reason }); return { ok: true }; },
    POOL_BASE: () => ({ mint: null }),
  };
  window.chrome = {
    runtime: { lastError: null, getURL: (p) => '../' + p, sendMessage: (m, cb) => setTimeout(() => cb((handlers[m.type] || (() => ({ error: 'stub' })))(m)), 150) },
    storage: { local: { get: async () => ({}) } },
  };
})();
