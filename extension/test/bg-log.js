// End-to-end check of the Sophr log against the live proxy (no key needed): runs background.js in Node with a mocked
// chrome.* API, seeds the log with a cancelled card 30 h ago (priced from real candles) and an override that
// matches one of the wallet's real buys, then asks for the LOG page data. Prints outcomes only, no address.
// usage: node extension/test/bg-log.js <wallet-file.json>
const fs = require('fs'), vm = require('vm'), path = require('path');
const EXT = path.join(__dirname, '..');
const wallet = path.basename(process.argv[2], '.json');
const storage = { wallet, watch: false, installedAt: Date.now() - 3 * 86400000 };
let listener;
const chrome = {
  storage: { onChanged: { addListener() {} }, local: { remove: async (k) => { for (const x of [].concat(k)) delete storage[x]; }, get: async (k) => (typeof k === 'string' ? { [k]: storage[k] } : Object.fromEntries((k || []).map((x) => [x, storage[x]]))), set: async (o) => Object.assign(storage, o) } },
  runtime: { onMessage: { addListener: (f) => (listener = f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClosed: { addListener() {} } },
};
const ctx = { chrome, fetch, AbortSignal, URLSearchParams, setTimeout, console, Date, Math, JSON, Promise, Map, Set, Number, String, Object, Array, Error, parseFloat, isNaN };
ctx.self = ctx; ctx.globalThis = ctx;
ctx.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx));
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);
const call = (msg) => new Promise((res) => listener(msg, {}, res));
const pct = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) + '%' : '—');

(async () => {
  const C = ctx.SophrCore, H = 3600000;
  const trades = C.normalizeTrades((await ctx.history(wallet)).trades, []);
  const rp = C.replay(trades, null, { eligibleOnly: false });
  const held = [...C.heldMints(trades)];
  // a cancelled card on a held token, 30 h ago, at the real price of that hour
  const mint = held[held.length - 1], mk = await ctx.market(mint);
  const ts = Date.now() - 30 * H;
  const candles = await ctx.SophrCG.ohlcvHour(mk.pool, ts + H, 3);
  const price = ctx.SophrLog.closeAt(candles, ts);
  // an override that matches a real buy from 2 days ago or earlier
  const lot = rp.buys.filter((l) => l.ts < Date.now() - 2 * 86400000).slice(-1)[0];
  storage.log = [
    { id: 'a', ts, kind: 'card', mint, symbol: 'TEST', rel: 1.4, price, pool: mk.pool, items: [{ id: 'chase', mode: 'block', level: 'amber' }], usual: 50, decision: 'cancel' },
    { id: 'b', ts: lot.ts - 30000, kind: 'card', mint: lot.token, symbol: 'TEST2', rel: 1.2, price: NaN, pool: null, items: [{ id: 'chase', mode: 'block', level: 'amber' }], usual: 50, decision: 'proceed', reason: 'testing' },
    { id: 'c', ts: Date.now() - 10 * 60000, kind: 'card', mint, symbol: 'TEST', rel: 1.3, price: mk.price, pool: mk.pool, items: [{ id: 'chase', mode: 'block' }], usual: 50, decision: 'cancel' },
  ];
  const t = Date.now();
  const d = await call({ type: 'LOG' });
  if (d.error) { console.log('LOG error:', d.error); return; }
  console.log(`LOG in ${Date.now() - t} ms, rows ${d.rows.length}, usual buy $${Math.round(d.usual)}`);
  const [a, b, c] = d.rows;
  console.log('cancel 30 h ago:', 'price at card', price > 0, '| 1 h', pct(a.cf.r1h), '| 24 h', pct(a.cf.r24h), '| now', pct(a.cf.rNow), '| final', a.cf.final);
  console.log('override:', b.buy ? `buy $${b.buy.usd.toFixed(2)}, r ${pct(b.buy.r)}, pnl ${b.buy.pnl.toFixed(2)}, open ${b.buy.open}` : 'no buy matched');
  console.log('cancel 10 min ago:', '1 h', pct(c.cf.r1h), '| now', pct(c.cf.rNow));
  console.log('summary:', JSON.stringify(d.summary));
  console.log('before Sophr:', d.before.length, 'costly add-ons listed; habits with closed buys:', Object.values(d.profile || {}).filter((r) => r.closed).length);
  console.log('cached counterfactual stored:', !!storage.log[0].cf);
})();
