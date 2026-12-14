// Tests that need no API key, no wallet data and no network: Coingecko, Telegram and the store are faked, and
// every trade is made up here. CI runs this on each push (.github/workflows/test.yml). usage: node scripts/test.js
// The checks against real data (parity with the Python research, the live background worker, the bot end to end)
// need the local research data and a key; see extension/README.md#tests.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
Object.assign(process.env, { COINGECKO_API_KEY: 'test-key', TELEGRAM_BOT_TOKEN: 'test', TELEGRAM_WEBHOOK_SECRET: 'hook-secret', SOPHR_LINK_SECRET: 'link-secret',
  KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 't', CG_BUDGET_PER_MIN: '100000', CG_BUDGET_PER_DAY: '1000000' });

const kv = require('./fake-kv.js')();
const sentTg = [], cgCalls = [];
let cgAnswer = () => ({ data: [] });
global.fetch = async (url, opt = {}) => {
  const u = String(url);
  if (u.startsWith('https://kv.test')) return kv.answer(u, opt);
  if (u.startsWith('https://api.telegram.org')) { const b = JSON.parse(opt.body || '{}'); sentTg.push({ method: u.split('/').pop(), ...b }); return { json: async () => ({ ok: true, result: { username: 'sophr_test_bot' } }) }; }
  if (u.startsWith('https://pro-api.coingecko.com')) { cgCalls.push(u); const j = await cgAnswer(new URL(u)); return { ok: true, status: 200, json: async () => j }; }
  throw new Error('unexpected fetch ' + u);
};

const C = require(path.join(root, 'extension/src/core.js'));
require(path.join(root, 'extension/src/cg.js'));
const CGX = globalThis.SophrCG;
const T = require(path.join(root, 'api/_lib/sophr.js'));
const KV = require(path.join(root, 'api/_lib/kv.js'));
const M = require(path.join(root, 'api/_lib/memo.js'));
const P = require(path.join(root, 'api/_lib/phantom.js'));
const nacl = require('tweetnacl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const DAY = 86400000, NOW = Date.now();
const MINT = 'Tok1111111111111111111111111111111111111111', SOL = 'So11111111111111111111111111111111111111112';
let n = 0;
/** A trade as the Coingecko API gives it (its attributes). */
const apiTrade = (kind, ts, units, px) => ({ tx_hash: 'tx' + ++n, kind, block_timestamp: new Date(ts).toISOString(), pool_address: 'pool',
  from_token_address: kind === 'buy' ? SOL : MINT, to_token_address: kind === 'buy' ? MINT : SOL,
  from_token_amount: String(kind === 'buy' ? units * px / 150 : units), to_token_amount: String(kind === 'buy' ? units : units * px / 150),
  price_from_in_usd: String(kind === 'buy' ? 150 : px), price_to_in_usd: String(kind === 'buy' ? px : 150), volume_in_usd: String(units * px) });

// ---------- the core: what counts as chasing
test('an add-on above 1.1x the first buy is chasing; below it is not', () => {
  const raw = [apiTrade('buy', NOW - 3 * DAY, 1000, 1), apiTrade('buy', NOW - 2 * DAY, 500, 1.3)];
  const tr = C.normalizeTrades(raw, []);
  const rp = C.replay(tr, null, { eligibleOnly: false });
  assert.deepStrictEqual(rp.buys.map((b) => b.flagged), [false, true]);
  assert.strictEqual(C.checkBuy(tr, MINT, 1.2, NOW).flagged, true);
  assert.strictEqual(C.checkBuy(tr, MINT, 1.05, NOW).flagged, false);
});
test('after selling out, the next buy starts a new holding', () => {
  const raw = [apiTrade('buy', NOW - 3 * DAY, 1000, 1), apiTrade('sell', NOW - 2 * DAY, 1000, 2), apiTrade('buy', NOW - DAY, 100, 3)];
  const tr = C.normalizeTrades(raw, []);
  assert.strictEqual(C.replay(tr, null, { eligibleOnly: false }).buys[1].flagged, false);
  assert.strictEqual(C.checkBuy(tr, MINT, 3.2, NOW).flagged, false);   // 3.2 / 3 is under 1.1x
});

// ---------- M4: one fetcher for the extension and the server
test('trades on a window edge come back once; pages follow the cursor', async () => {
  const edge = apiTrade('buy', NOW - DAY, 1, 1), extra = apiTrade('buy', NOW - DAY, 2, 1);
  const getter = async (p, q) => (q.cursor ? { data: [{ attributes: extra }] } : { data: [{ attributes: edge }], meta: { next_cursor: q.from === Math.floor((NOW - 20 * DAY) / 60000) * 60 ? 'c2' : null } });
  const out = await CGX.tradesWith(getter, 'W', NOW - 20 * DAY, NOW);
  assert.strictEqual(out.length, 2);
});
test('the server fetches 90 days in the same 10-day windows as the extension', async () => {
  cgCalls.length = 0; cgAnswer = () => ({ data: [] });
  await T.walletTrades('Wal1111111111111111111111111111111111111111');
  assert.strictEqual(cgCalls.length, 9);
});

// ---------- audit #1: the newest window asks up to the second, so a buy from seconds ago is in the check
test('the newest window ends on the exact second; older windows on the minute', async () => {
  const asked = [];
  const getter = async (p, q) => { asked.push(q); return { data: [] }; };
  const out = await CGX.tradesWith(getter, 'W', NOW - 25 * DAY, NOW);
  const last = asked[asked.length - 1], first = asked[0];
  assert.strictEqual(first.to % 60, 0);
  assert.ok(Date.now() - last.to * 1000 < 4000, 'the newest window reaches to a few seconds ago');
  assert.strictEqual(out.coveredTo, last.to * 1000);
});
test('two buys in the same minute both count', async () => {
  const t = Math.floor((NOW - 2 * DAY) / 60000) * 60000;
  const a = apiTrade('buy', t + 5000, 100, 1), b = apiTrade('buy', t + 40000, 100, 1.3);
  const out = await CGX.tradesWith(async () => ({ data: [{ attributes: a }, { attributes: b }] }), 'W', NOW - 5 * DAY, NOW);
  assert.strictEqual(out.length, 2);
  const rp = C.replay(C.normalizeTrades(out, []), null, { eligibleOnly: false });
  assert.deepStrictEqual(rp.buys.map((l) => l.flagged), [false, true]);
});

// ---------- audit #4: what a transaction buys, from its swap instruction
const TX = require(path.join(root, 'extension/src/txparse.js'));
const key = (i) => { const k = new Uint8Array(32); k[0] = 7; k[31] = i; return k; };
/** A legacy message: keys, then one instruction (program index, account indices, data). */
function message(keys, prog, acc, data) {
  const parts = [1, 0, 1, keys.length];
  for (const k of keys) parts.push(...k);
  parts.push(...new Uint8Array(32), 1, prog, acc.length, ...acc, data.length, ...data);
  return Uint8Array.from(parts);
}
const wire = (m) => Uint8Array.from([1, ...new Uint8Array(64), ...m]);
const disc = (h) => Array.from(Buffer.from(h, 'hex'));
test('a pump.fun sell reads as a sale, a buy as a buy of that token', () => {
  const keys = [key(1), key(2), key(3), TX.unb58(TX.PUMP)];
  const mint = TX.b58(keys[2]);
  const sell = TX.swapsOf(TX.msgOf(wire(message(keys, 3, [0, 1, 2], disc('33e685a4017f83ad')))));
  assert.deepStrictEqual(sell, [{ in: mint, out: SOL }]);
  const buy = TX.swapsOf(TX.msgOf(wire(message(keys, 3, [0, 1, 2], disc('66063d1201daebea')))));
  assert.deepStrictEqual(buy, [{ in: SOL, out: mint }]);
});
test('a Jupiter route names the token you receive; a transfer is no swap', () => {
  const keys = [key(1), key(2), key(3), key(4), key(5), key(6), TX.unb58(TX.JUP)];
  const r = TX.swapsOf(TX.msgOf(wire(message(keys, 6, [0, 1, 2, 3, 4, 5], disc('e517cb977ae3ad2a')))));
  assert.deepStrictEqual(r, [{ in: null, out: TX.b58(keys[5]) }]);
  const transfer = TX.swapsOf(TX.msgOf(wire(message([key(1), key(2), new Uint8Array(32)], 2, [0, 1], [2, 0, 0, 0]))));
  assert.deepStrictEqual(transfer, []);
});
test('two different swaps with the same accounts are two sign requests', () => {
  const keys = [key(1), key(2), key(3), TX.unb58(TX.PUMP)];
  const a = TX.msgOf(wire(message(keys, 3, [0, 1, 2], disc('66063d1201daebea'))));
  const b = TX.msgOf(wire(message(keys, 3, [0, 1, 2], disc('33e685a4017f83ad'))));
  assert.deepStrictEqual(TX.keysFromTx(wire(message(keys, 3, [0, 1, 2], disc('66063d1201daebea')))).sort(), keys.map(TX.b58).sort());
  assert.notStrictEqual(TX.idOf(a), TX.idOf(b));
  assert.strictEqual(TX.idOf(a), TX.idOf(TX.msgOf(wire(message(keys, 3, [0, 1, 2], disc('66063d1201daebea'))))));
  assert.strictEqual(TX.sigOf({ signature: new Uint8Array(64).fill(9) }).length > 60, true);
});

// ---------- audit #5: one buy per log entry
const L = require(path.join(root, 'extension/src/log.js'));
test('two log entries never claim the same buy; an unanswered card claims none', () => {
  const t0 = NOW - 3 * DAY;
  const tr = C.normalizeTrades([apiTrade('buy', t0, 100, 1), apiTrade('buy', t0 + 120000, 100, 1.5)], []);
  const rp = C.replay(tr, null, { eligibleOnly: false });
  const notice = { id: 'a', ts: t0 + 100000, kind: 'notice', mint: MINT, decision: 'notice' };
  const notice2 = { id: 'b', ts: t0 + 110000, kind: 'notice', mint: MINT, decision: 'notice' };
  const open = { id: 'c', ts: t0 + 115000, kind: 'card', mint: MINT, decision: null };
  const m = L.matchBuys(rp, [notice2, open, notice]);
  assert.strictEqual(m.get('a').lot.ts, t0 + 120000);
  assert.strictEqual(m.has('b'), false);
  assert.strictEqual(m.has('c'), false);
});
test('the transaction signature wins over time; a buy just before is marked unsure', () => {
  const t0 = NOW - 3 * DAY;
  const raw = [apiTrade('buy', t0, 100, 1), apiTrade('buy', t0 + 60000, 100, 1.5)];
  const rp = C.replay(C.normalizeTrades(raw, []), null, { eligibleOnly: false });
  const bySig = L.matchBuy(rp, { id: 'x', ts: t0 - 1000, kind: 'card', decision: 'proceed', mint: MINT, sig: raw[1].tx_hash });
  assert.strictEqual(bySig.lot.ts, t0 + 60000);
  const before = L.matchBuy(rp, { id: 'y', ts: t0 + 90000, kind: 'notice', decision: 'notice', mint: MINT });
  assert.strictEqual(before.sure, false);
});

// ---------- H2: server history cache, topped up with only the new trades
test('history is cached and later topped up with one window', async () => {
  const w = 'Wal2222222222222222222222222222222222222222', old = apiTrade('buy', NOW - 30 * DAY, 10, 1);
  cgAnswer = (u) => { const f = Number(u.searchParams.get('from')) * 1000, t = Number(u.searchParams.get('to')) * 1000; const ts = NOW - 30 * DAY; return { data: f <= ts && ts < t ? [{ attributes: old }] : [] }; };
  cgCalls.length = 0;
  const h1 = await T.history(w, 60000);
  assert.strictEqual(cgCalls.length, 9); assert.strictEqual(h1.trades.length, 1);
  assert.ok(kv.data.has('sophr:h:' + w), 'stored gzipped in the store');
  cgCalls.length = 0;
  await T.history(w, 60000);
  assert.strictEqual(cgCalls.length, 0, 'a fresh history is reused');
  const neu = apiTrade('buy', NOW, 5, 1.5);
  cgAnswer = () => ({ data: [{ attributes: neu }] });
  const h2 = await T.history(w, 0);
  assert.strictEqual(cgCalls.length, 1, 'only the new window'); assert.strictEqual(h2.trades.length, 2);
});

// ---------- H3: the deadline belongs to the request, not to the instance
test('an old request\'s deadline does not stop a later one', async () => {
  cgAnswer = () => ({ data: { attributes: { symbol: 'FRESH' } } });
  await T.run({ ms: 20 }, async () => {});
  await sleep(40);
  const s = await T.run({ ms: 5000 }, () => T.symbol('Sym1111111111111111111111111111111111111111'));
  assert.strictEqual(s, 'FRESH');
});
test('two requests at once keep their own deadlines', async () => {
  cgAnswer = () => ({ data: { attributes: { symbol: 'X' } } });
  const a = T.run({ ms: 10 }, async () => { await sleep(50); return T.cg('/x'); });
  const b = T.run({ ms: 5000 }, async () => { await sleep(60); return T.cg('/y'); });
  await assert.rejects(a, T.OutOfTime);
  assert.ok(await b);
});

// ---------- H1, L1: budgets per channel and per client
test('a spent channel does not stop the others; a client has its own day', async () => {
  kv.data.clear();
  Object.assign(process.env, { CG_BUDGET_PER_MIN: '20', CG_BUDGET_PER_DAY: '1000', CG_CHAT_PER_DAY: '3' });
  delete require.cache[require.resolve(path.join(root, 'api/_lib/budget.js'))];
  const B = require(path.join(root, 'api/_lib/budget.js'));
  const now = Date.now(), res = [];
  for (let i = 0; i < 13; i++) res.push(await B.take(B.hid('ip|1'), now, 'proxy'));
  assert.strictEqual(res.filter((x) => x === null).length, 12); assert.strictEqual(res[12], 'channel');   // 60% of 20
  const chat = B.hid('bot|42');
  const bot = [];
  for (let i = 0; i < 4; i++) bot.push(await B.take(chat, now, 'bot'));
  assert.deepStrictEqual(bot, [null, null, null, 'clientday']);
  const ttl = [...kv.data.keys()].filter((k) => k.startsWith('sophr:cg:'));
  assert.ok(ttl.length > 0);
  Object.assign(process.env, { CG_BUDGET_PER_MIN: '100000', CG_BUDGET_PER_DAY: '1000000' });
});
test('client ids are keyed and change by day (L7)', () => {
  const B = require(path.join(root, 'api/_lib/budget.js'));
  assert.notStrictEqual(B.hid('ip|1.2.3.4', 0), B.hid('ip|1.2.3.4', DAY));
  assert.ok(!/1\.2\.3\.4/.test(B.hid('ip|1.2.3.4')));
});

// ---------- M7: one atomic write per change; a forgotten chat stays forgotten
test('a write after /forget does not bring the chat back', async () => {
  kv.data.clear();
  assert.strictEqual(await KV.setChat(7, { wallet: 'A' }), false, 'no chat yet: not created');
  assert.strictEqual(await KV.setChat(7, { wallet: 'A', watch: true }, true), true);
  assert.ok(kv.sets.get('sophr:tg:watchers').has('7'));
  await KV.forget(7);
  assert.strictEqual(await KV.setChat(7, { wallet: 'A', watch: true }), false);
  assert.strictEqual(await KV.saveWatchState(7, 'A', { since: 1 }), false);
  assert.ok(!kv.data.has('sophr:tg:7')); assert.ok(!kv.sets.get('sophr:tg:watchers').has('7'));
});

// ---------- M6: private chats only
test('the bot does not answer checks in a group', async () => {
  const tg = require(path.join(root, 'api/tg.js'));
  const call = (chat, text) => new Promise((resolve) => {
    const res = { statusCode: 0, setHeader() {}, end: () => resolve() };
    tg({ method: 'POST', url: '/api/tg', headers: { 'x-telegram-bot-api-secret-token': 'hook-secret' }, body: { update_id: ++n, message: { chat, text } } }, res);
  });
  sentTg.length = 0;
  await call({ id: -100, type: 'group' }, '/check');
  assert.strictEqual(sentTg.filter((m) => m.method === 'sendMessage').length, 1);
  assert.ok(/private chat/.test(sentTg.find((m) => m.method === 'sendMessage').text));
  sentTg.length = 0;
  await call({ id: -100, type: 'group' }, 'just chatting');
  assert.strictEqual(sentTg.length, 0);
  await call({ id: 5, type: 'private' }, '/help');
  assert.ok(sentTg.some((m) => m.method === 'sendMessage' && /Sophr/.test(m.text)));
});

// ---------- L4: the memo, and a priority fee that stays the same
test('the memo goes in, accounts shift, and the fee (price x limit) does not grow', () => {
  const k = (b) => Uint8Array.from({ length: 32 }, () => b);
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return [...b]; };
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return [...b]; };
  const t = { nSig: 1, sigs: new Uint8Array(64), header: [1, 0, 2], keys: [k(1), k(2), M.b58decode('ComputeBudget111111111111111111111111111111'), k(3)], blockhash: k(4),
    ixs: [{ program: 2, accounts: [], data: Uint8Array.from([2, ...u32(200000)]) }, { program: 2, accounts: [], data: Uint8Array.from([3, ...u64(1000)]) },
      { program: 3, accounts: [0, 1, 4, 5], data: Uint8Array.from([9]) }], luts: [{ key: k(5), w: [7], r: [8] }] };
  const out = M.parse(Buffer.from(M.addMemo(Buffer.from(M.serialize(t)).toString('base64'), 'sophr: why'), 'base64'));
  assert.strictEqual(out.keys.length, 5); assert.strictEqual(out.header[2], 3);
  assert.deepStrictEqual(out.ixs[2].accounts, [0, 1, 5, 6]);
  assert.strictEqual(Buffer.from(out.ixs[3].data).toString(), 'sophr: why');
  const limit = Buffer.from(out.ixs[0].data).readUInt32LE(1), price = Buffer.from(out.ixs[1].data).readBigUInt64LE(1);
  assert.strictEqual(limit, 280000);
  assert.ok(price * BigInt(limit) <= 1000n * 200000n);
});

// ---------- buying from the bot: signed links and Phantom's encryption
test('a link cannot be changed, and expires', () => {
  const u = new URL(P.buyLink(42, MINT, '0.5'));
  const q = Object.fromEntries(u.searchParams);
  assert.strictEqual(P.check(q), 'ok');
  assert.strictEqual(P.check({ ...q, x: '50' }), 'bad');
  assert.strictEqual(P.check({ ...q, c: '43' }), 'bad');
  assert.strictEqual(P.check(Object.fromEntries(new URL(P.link({ a: 'buy', c: '42' }, -1)).searchParams)), 'old');
});
test('Phantom\'s answer opens only with the chat\'s key', () => {
  const ph = nacl.box.keyPair();
  const dapp = P.dappKeys(42).publicKey;
  const nonce = nacl.randomBytes(24);
  const data = nacl.box(Buffer.from(JSON.stringify({ public_key: 'x', session: 's' })), nonce, dapp, ph.secretKey);
  const pk = P.b58encode(ph.publicKey);
  assert.deepStrictEqual(P.decrypt(P.b58encode(data), P.b58encode(nonce), P.shared(42, pk)), { public_key: 'x', session: 's' });
  assert.strictEqual(P.decrypt(P.b58encode(data), P.b58encode(nonce), P.shared(43, pk)), null);
});

// ---------- L8: pseudonymized demo data computes the same
test('rescaling a token does not change what Sophr flags', () => {
  const { anonymize } = require(path.join(root, 'extension/tools/anonymize_demo.js'));
  const trades = C.normalizeTrades([apiTrade('buy', NOW - 5 * DAY, 1000, 1), apiTrade('buy', NOW - 4 * DAY, 400, 1.4), apiTrade('sell', NOW - 3 * DAY, 1400, 0.9)], [])
    .map((t) => ({ ts: t.ts, kind: t.kind, token: 'TOKEN 01', units: t.units, px: t.px, usd: t.usd, vol24: null }));
  const before = C.replay(trades, new Map([['TOKEN 01', { pNow: 1 }]]), {}).summary;
  const a = anonymize({ w: { trades, exits: { 'TOKEN 01': { pNow: 1 } } } }).w;
  const after = C.replay(a.trades, new Map(Object.entries(a.exits)), {}).summary;
  assert.strictEqual(after.flagged, before.flagged); assert.ok(Math.abs(after.actual - before.actual) < 0.05);
  assert.notStrictEqual(a.trades[0].units, trades[0].units); assert.notStrictEqual(a.trades[0].ts, trades[0].ts);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('ok  ', t.name); } catch (e) { failed++; console.log('FAIL', t.name, '\n     ', e && e.message); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
