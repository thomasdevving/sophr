// Runs background.js in Node with a mocked chrome.* API against the real Coingecko API.
// usage (from repo root): node extension/test/bg-live.js <wallet-file.json from data/tilt>
// Reads COINGECKO_API_KEY from .env; prints aggregates only (no key, no address).
const fs = require('fs'), vm = require('vm'), path = require('path');
const EXT = path.join(__dirname, '..');
const key = (fs.readFileSync('.env', 'utf8').match(/COINGECKO_API_KEY=(.*)/) || [])[1].trim();
const wallet = path.basename(process.argv[2], '.json');
const storage = { cgKey: key, wallet, watch: true, watchSince: Date.now() - 7 * 86400000 };
let listener; const notes = [];
const chrome = {
  storage: { onChanged: { addListener() {} }, local: { remove: async (k) => { for (const x of [].concat(k)) delete storage[x]; }, get: async (k) => (typeof k === 'string' ? { [k]: storage[k] } : Object.fromEntries((k || []).map((x) => [x, storage[x]]))), set: async (o) => Object.assign(storage, o) } },
  runtime: { onMessage: { addListener: (f) => (listener = f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} }, openOptionsPage() {} },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  notifications: { create: (id, o) => notes.push(o) },
};
const ctx = { chrome, fetch, AbortSignal, URLSearchParams, setTimeout, console, Date, Math, JSON, Promise, Map, Set, Number, String, Object, Array, Error, parseFloat, isNaN };
ctx.self = ctx; ctx.globalThis = ctx;
ctx.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx));
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);
const call = (msg) => new Promise((res) => listener(msg, {}, res));
(async () => {
  let t = Date.now();
  const h = await (async () => { const r = await call({ type: 'STATE' }); return r; })();
  console.log('STATE ok:', h.hasKey, 'wallet set:', !!h.wallet, `${Date.now() - t}ms`);
  const C = ctx.SophrCore;
  await call({ type: 'CHECK', wallet, candidates: [], keys: [] });          // fills the history cache
  const hist = JSON.parse(JSON.stringify(storage['hist:' + wallet] || { trades: [] }));
  t = Date.now();
  const trades = C.normalizeTrades((await new Promise((r) => r(storage['hist:' + wallet] ? storage['hist:' + wallet].trades : []))), []);
  const held = [...C.heldMints(trades)];
  console.log('history trades', hist.trades.length, 'held mints', held.length);
  // ask CHECK with every held mint as a candidate; report what comes back
  t = Date.now();
  // try held mints one by one (as if the tx bought each) until one is flagged; report rel for each
  let r = { ok: true }; const rels = [];
  for (const m of held.slice(0, 12)) {
    const mk = await vm.runInContext('market', ctx)(m);
    rels.push(+(mk.price / C.checkBuy(trades, m, mk.price).firstPx).toFixed(2));
    r = await call({ type: 'CHECK', wallet, candidates: [m], keys: [] });
    if (r.flagged) break;
  }
  console.log('current price / first entry for held mints:', JSON.stringify(rels));
  console.log('CHECK result', JSON.stringify(r.flagged ? { flagged: true, level: r.verdict.level, rel: +r.verdict.rel.toFixed(2), symbol: r.verdict.symbol, record: r.verdict.record, vol24: Math.round(r.verdict.vol24) } : r), `${Date.now() - t}ms`);
  t = Date.now();
  const ctxWatch = vm.runInContext('watch', ctx); await ctxWatch();
  console.log('watcher notifications (last 7 days of flagged buys, max 3):', notes.length, notes[0] ? JSON.stringify({ title: notes[0].title, message: notes[0].message.replace(/\$[\d.]+ into \S+/, '$X into TOKEN') }) : '', `${Date.now() - t}ms`);
  const rp = await call({ type: 'REPLAY_FETCH', wallet });
  console.log('REPLAY_FETCH trades', rp.trades.length, 'pnl tokens', rp.pnl.length);
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
