// Stub for previewing the popup outside Chrome.
window.chrome = { runtime: { sendMessage: async () => ({ wallet: 'FakeWa11etAddress1111111111111111111111111111', watch: true, hist: { trades: 214, updated: Date.now() - 180000 },
  alerts: [{ ts: Date.now() - 3600e3, symbol: 'BONKE', rel: 2.4, level: 'red', decision: 'cancel' }, { ts: Date.now() - 86400e3, symbol: 'WIFHAT', rel: 1.31, level: 'amber', decision: 'proceed' }, { ts: Date.now() - 2 * 86400e3, symbol: 'POPCAT2', rel: 1.18, level: 'amber' }],
  overrides: { n: 3, closed: 2, lost: 2, pnl: -41.2 }, stats: globalThis.SOPHR_STATS }), getURL: (x) => x, openOptionsPage() {} }, tabs: { create() {} } };
