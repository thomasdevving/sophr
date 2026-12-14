// Offline check of the "last buy not listed yet" notice: a buy counts as made only once the wallet signed it, the
// notice shows once per token per notice gap, and a swap into a stablecoin is never taken for a buy.
// usage: node extension/test/bg-recent.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const EXT = path.join(__dirname, '..');
const W = '1'.repeat(32), SOL = 'So11111111111111111111111111111111111111112', USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', JUP = 'J'.repeat(32);
const storage = { wallet: W, watch: false, installedAt: Date.now() };
let listener;
const chrome = {
  storage: { onChanged: { addListener() {} }, local: { remove: async (k) => { for (const x of [].concat(k)) delete storage[x]; }, get: async (k) => (typeof k === 'string' ? { [k]: storage[k] } : Object.fromEntries((k || []).map((x) => [x, storage[x]]))), set: async (o) => Object.assign(storage, o) } },
  runtime: { onMessage: { addListener: (f) => (listener = f) }, onInstalled: { addListener() {} }, onStartup: { addListener() {} }, getURL: (p) => p },
  action: { onClicked: { addListener() {} }, setPopup: async () => {} },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClosed: { addListener() {} } },
};
const ctx = { chrome, fetch: async () => { throw new Error('offline'); }, AbortSignal, URLSearchParams, setTimeout, console, Date, Math, JSON, Promise, Map, Set, Number, String, Object, Array, Error, parseFloat, isNaN };
ctx.self = ctx; ctx.globalThis = ctx;
ctx.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx));
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx);
ctx.history = async () => ({ trades: [] });   // an empty history: the buy never shows up in the data
ctx.symbol = async () => 'JUP';
ctx.market = async () => ({ price: 1 });
const call = (msg) => new Promise((res) => listener(msg, { frameId: 0 }, res));
const buy = () => call({ type: 'CHECK', wallet: W, swaps: [{ in: SOL, out: JUP }], candidates: [JUP] });
const recent = (r) => (r.signals || []).filter((s) => s.id === 'recent').length;
let fails = 0;
const ok = (cond, name) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fails++; };
(async () => {
  const a = await buy();
  ok(a.ok && typeof a.passId === 'string', 'a buy that is let through gets a pass');
  for (let i = 0; i < 3; i++) ok(recent(await buy()) === 0, `rejected in the wallet, try ${i + 2}: no "not listed yet" notice`);
  const b = await buy();
  await call({ type: 'SIGNED', passId: b.passId });
  ok(recent(await buy()) === 1, 'signed and not in the data: one notice');
  ok(recent(await buy()) === 0, 'the same notice does not repeat right away');
  const s = await call({ type: 'CHECK', wallet: W, swaps: [], candidates: [USDC], side: null });
  ok(!s.passId && recent(s) === 0, 'a stablecoin on the page is never taken for a buy');
  console.log(fails ? `${fails} failed` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
