// Minimal stand-in for chrome.runtime / chrome.storage so the content script can run in a plain page.
(() => {
  const C = window.SophrCore, S = window.SOPHR_STATS, M = window.SophrMind, HB = window.SOPHR_HABITS;
  const demo = window.TILT_DEMO[new URLSearchParams(location.search).get('w') || 'win'];   // ?w=win|miss
  const trades = demo.trades;
  const held = [...C.heldMints(trades)];
  const end = trades[trades.length - 1].ts + 1;
  const prof = (rel) => M && M.profile(trades, C.replay(trades, null, { eligibleOnly: false }), end, rel);
  const pers = (id) => HB && HB.personal[id] && { beat: HB.personal[id].holdout.beat, n: HB.personal[id].holdout.n };
  window.__HELD_KEY = 'HoLdTokenMint1111111111111111111111111111111';   // stands in for a held mint
  window.__log = [];
  const handlers = {
    CHECK: (m) => {
      window.__log.push({ type: 'CHECK', keys: m.keys.length, candidates: m.candidates, side: m.side });
      if (m.side === 'sell') return { ok: true, side: 'sell' };   // as background.js: a sale is not a buy
      // ?chase=block|notify|off and ?sig=none|notify|block pick what the stub returns (guard modes)
      const q = new URLSearchParams(location.search), chase = q.get('chase') || 'block', sig = q.get('sig') || 'none';
      const signals = sig === 'none' ? [] : [
        { id: 'getEven', label: 'Trying to win it back', note: 'Re-buying a token you just sold at a loss', ctx: { sinceLossMin: 4 }, mode: sig, research: { beat: 0.29, wallets: 639 }, mine: prof(NaN).getEven, personal: pers('getEven') },
        { id: 'longSession', label: 'Marathon session', note: '3 h or more without a 30 min break', ctx: { sessHours: 3.4 }, mode: sig, research: { beat: 0.55, wallets: 639 }, mine: prof(NaN).longSession, personal: pers('longSession') },
      ];
      if (!m.keys.includes(window.__HELD_KEY) || chase === 'off') return signals.length ? { flagged: false, signals } : { ok: true, checked: 0 };
      const mint = held[0];
      const first = trades.find((t) => t.token === mint && t.kind === 'buy').px;
      const v = C.checkBuy(trades, mint, first * 2.4, trades[trades.length - 1].ts + 1, 400000);
      return { flagged: true, verdict: { ...v, mint, symbol: 'BONKE', population: S.dose[v.rel > 2 ? 2 : v.rel > 1.5 ? 1 : 0],
        stats: { beat: S.beat, wallets: S.walletsEvaluated, dose: S.dose }, overrides: { n: 3, closed: 2, lost: 2, pnl: -41.2 }, mode: chase,
        profile: prof(v.rel) && prof(v.rel).chase, personal: pers('chase') }, signals };
    },
    WALLET: (m) => { window.__log.push({ type: 'WALLET', wallet: m.wallet }); return { ok: true }; },
    DECISION: (m) => { window.__log.push({ type: 'DECISION', decision: m.decision, reason: m.reason, signal: m.signal }); return { ok: true }; },
    POOL_BASE: () => ({ mint: null }),
  };
  window.chrome = {
    runtime: { lastError: null, getURL: (p) => (window.SOPHR_EXT_BASE || '../') + p, sendMessage: (m, cb) => setTimeout(() => cb((handlers[m.type] || (() => ({ error: 'stub' })))(m)), 150) },
    storage: { local: { get: async () => ({}) } },
  };
})();
