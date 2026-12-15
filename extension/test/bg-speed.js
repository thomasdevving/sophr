// How long the pre-sign check takes, cold vs after a warm-up. Runs background.js in Node with a mocked chrome.*
// API against the live Sophr proxy (no key needed). Each run starts with empty storage and memory, like a fresh
// browser session. The add-on candidate is a token the wallet holds, so the check does the full work.
// usage: node extension/test/bg-speed.js <wallet-file.json> [runs]   (prints timings only, no address)
const fs = require('fs'), vm = require('vm'), path = require('path');
const EXT = path.join(__dirname, '..');
const wallet = path.basename(process.argv[2], '.json');
const runs = +(process.argv[3] || 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(init = {}) {
  const storage = { wallet, watch: false, ...init };
  let listener;
  const chrome = {
    storage: { onChanged: { addListener() {} }, local: { remove: async (k) => { for (const x of [].concat(k)) delete storage[x]; }, get: async (k) => (typeof k === 'string' ? { [k]: storage[k] } : Object.fromEntries((k || []).map((x) => [x, storage[x]]))), set: async (o) => Object.assign(storage, o) } },
    runtime: { onMessage: { addListener: (f) => (listener = f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClosed: { addListener() {} } },
  };
  // any chrome.* API the timing does not use (action, sidePanel, tabs, ...) is a silent no-op
  const noop = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : noop()), apply: () => undefined });
  const chromeAll = new Proxy(chrome, { get: (o, k) => (k in o ? o[k] : noop()) });
  const ctx = { chrome: chromeAll, fetch, AbortSignal, URLSearchParams, setTimeout, console, Date, Math, JSON, Promise, Map, Set, Number, String, Object, Array, Error, parseFloat, isNaN };
  ctx.self = ctx; ctx.globalThis = ctx;
  ctx.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);
  return { ctx, storage, call: (msg) => new Promise((res) => listener(msg, {}, res)) };
}
const timed = async (f) => { const t = Date.now(); const r = await f(); return [Date.now() - t, r]; };

(async () => {
  // find a held token from the live history
  const b0 = boot();
  await b0.call({ type: 'CHECK', candidates: [], keys: [] });
  const h = await b0.ctx.history(wallet);
  const held = [...b0.ctx.SophrCore.heldMints(b0.ctx.SophrCore.normalizeTrades(h.trades, []))];
  if (!held.length) { console.log('wallet holds nothing in its 90-day history; pick another'); return; }
  const mint = held[held.length - 1];
  console.log(`history trades ${h.trades.length}, held tokens ${held.length}`);
  const cold = [], stored = [], warm = [];
  for (let i = 0; i < runs; i++) {
    await sleep(20000);   // let the proxy's 15 s price cache expire
    const a = boot();
    const [ms] = await timed(() => a.call({ type: 'CHECK', candidates: [mint], keys: [] }));
    cold.push(ms);
    await sleep(20000);
    const b = boot();
    const [wms] = await timed(() => b.call({ type: 'WARM', candidates: [mint] }));
    await sleep(3000);    // the user looks at the token, then clicks buy
    const [ms2, r] = await timed(() => b.call({ type: 'CHECK', candidates: [mint], keys: [] }));
    warm.push(ms2);
    await sleep(25000);   // a later click in a new browser session: history in storage but older than 20 s, no warm-up
    const c = boot(JSON.parse(JSON.stringify(b.storage)));
    const [ms3] = await timed(() => c.call({ type: 'CHECK', candidates: [mint], keys: [] }));
    stored.push(ms3);
    console.log(`run ${i + 1}: cold check ${ms} ms | stored history, no warm-up ${ms3} ms | warm-up ${wms} ms, then check ${ms2} ms${r && r.error ? ' (error)' : ''}`);
  }
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  console.log(`median: cold ${med(cold)} ms, stored ${med(stored)} ms, warm ${med(warm)} ms`);
})();
