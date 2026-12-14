// Server regression tests (api/): the position view, an unknown price, buys bound to their check, the shared budget,
// the watcher's outbox and round robin, and following a sent swap. No key, no wallet data, no network: Coingecko,
// Telegram, the store, Jupiter and the Solana RPC are faked, and every trade is made up here.
// usage: node scripts/test-api.js
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
Object.assign(process.env, { COINGECKO_API_KEY: 'test-key', TELEGRAM_BOT_TOKEN: 'test', TELEGRAM_WEBHOOK_SECRET: 'hook-secret', SOPHR_LINK_SECRET: 'link-secret',
  CRON_SECRET: 'cron', KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 't', CG_BUDGET_PER_MIN: '100000', CG_BUDGET_PER_DAY: '1000000', SOPHR_SEND_MS: '4000' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits ms, or fails like fetch does when the request's signal aborts. */
const wait = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(t); no(new Error('aborted')); });
});

// ---------- fakes
const kv = require('./fake-kv.js')();
const kvAnswer = (u, opt) => {   // the fake store, plus DECR (the budget gives back a raced reservation with it)
  const run = (a) => (String(a[0]).toUpperCase() === 'DECR' ? (kv.data.set(String(a[1]), String(Number(kv.data.get(String(a[1])) || 0) - 1)), Number(kv.data.get(String(a[1])))) : kv.run(a));
  const body = JSON.parse(opt.body);
  const result = String(u).endsWith('/pipeline') ? body.map((a) => ({ result: run(a) })) : { result: run(body) };
  return { ok: true, status: 200, json: async () => result };
};
const sentTg = [];
let tgMode = 'ok';   // 'ok', 'fail' (Telegram refuses) or 'down' (no answer)
const W = new Map(), PX = new Map(), SIMPLE = new Map(), tradeCalls = [], jupCalls = [];
let rpc = { send: async () => ({ result: 'x' }), status: async () => ({ result: { value: [null] } }) };
let swapTx = null;
global.fetch = async (url, opt = {}) => {
  const u = String(url);
  if (u.startsWith('https://kv.test')) return kvAnswer(u, opt);
  if (u.startsWith('https://api.telegram.org')) {
    const b = JSON.parse(opt.body || '{}'), method = u.split('/').pop();
    if (method === 'sendMessage' && tgMode === 'down') throw new Error('network');
    const ok = method !== 'sendMessage' || tgMode === 'ok';
    sentTg.push({ method, ok, ...b });
    return { json: async () => (ok ? { ok: true, result: { username: 'sophr_test_bot' } } : { ok: false, error_code: 502, description: 'Bad Gateway' }) };
  }
  if (u.startsWith('https://pro-api.coingecko.com')) {
    const j = cgAnswer(new URL(u));
    return j === undefined ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => j };
  }
  if (u.includes('jup.ag')) {
    jupCalls.push(u);
    if (u.includes('/quote')) return { ok: true, json: async () => ({ outAmount: '1000' }) };
    return { ok: true, json: async () => ({ swapTransaction: swapTx }) };
  }
  if (u.startsWith('https://api.mainnet-beta.solana.com')) {
    const b = JSON.parse(opt.body);
    const j = await (b.method === 'sendTransaction' ? rpc.send(b, opt.signal) : rpc.status(b, opt.signal));
    return { json: async () => j };
  }
  throw new Error('unexpected fetch ' + u);
};
function cgAnswer(u) {
  const p = u.pathname.replace('/api/v3', '');
  let m;
  if ((m = p.match(/\/wallets\/(\w+)\/trades$/))) {
    tradeCalls.push(m[1]);
    const f = +u.searchParams.get('from') * 1000, t = +u.searchParams.get('to') * 1000;
    return { data: (W.get(m[1]) || []).filter((x) => { const ts = Date.parse(x.block_timestamp); return ts >= f && ts <= t; }).map((a) => ({ attributes: a })) };
  }
  if ((m = p.match(/\/tokens\/(\w+)\/pools$/))) {
    if (!PX.has(m[1])) return { data: [] };
    return { data: [{ attributes: { base_token_price_usd: PX.get(m[1]) == null ? null : String(PX.get(m[1])), volume_usd: { h24: '500000' } }, relationships: { base_token: { data: { id: 'solana_' + m[1] } } } }] };
  }
  if ((m = p.match(/\/token_price\/(.+)$/))) {
    const out = {};
    for (const k of m[1].split(',')) if (SIMPLE.has(k)) out[k] = String(SIMPLE.get(k));
    return { data: { attributes: { token_prices: out } } };
  }
  if ((m = p.match(/\/tokens\/(\w+)$/))) return { data: { attributes: { symbol: 'TKN' } } };
  return undefined;   // 404
}

const C = require(path.join(root, 'extension/src/core.js'));
const T = require(path.join(root, 'api/_lib/sophr.js'));
const KV = require(path.join(root, 'api/_lib/kv.js'));
const M = require(path.join(root, 'api/_lib/memo.js'));
const P = require(path.join(root, 'api/_lib/phantom.js'));
const TX = require(path.join(root, 'api/_lib/tx.js'));
const bot = require(path.join(root, 'api/_lib/bot.js'));
const action = require(path.join(root, 'api/action.js'));
const wallet = require(path.join(root, 'api/wallet.js'));
const watch = require(path.join(root, 'api/tg-watch.js'));
const nacl = require('tweetnacl');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const DAY = 86400000, MIN = 60000, NOW = Date.now();
const SOL = 'So11111111111111111111111111111111111111112';
const addr = (tag) => (tag + '1'.repeat(44)).slice(0, 44);
let n = 0;
/** A trade as the Coingecko API gives it (its attributes); px null = a sale Coingecko could not price. */
const apiTrade = (mint, kind, ts, units, px) => ({ tx_hash: 'tx' + ++n, kind, block_timestamp: new Date(ts).toISOString(), pool_address: 'pool',
  from_token_address: kind === 'buy' ? SOL : mint, to_token_address: kind === 'buy' ? mint : SOL,
  from_token_amount: String(kind === 'buy' ? units * px / 150 : units), to_token_amount: String(kind === 'buy' ? units : (units * (px || 0)) / 150),
  price_from_in_usd: kind === 'buy' ? '150' : px == null ? '' : String(px), price_to_in_usd: kind === 'buy' ? String(px) : '150', volume_in_usd: String(units * (px || 0)) });
/** Calls a handler the way Vercel does; resolves with the status and body. */
const call = (h, { method = 'POST', url, body, ip = '10.0.0.1', headers = {} }) => new Promise((resolve) => {
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end: (b) => resolve({ code: res.statusCode, body: String(b), json: () => JSON.parse(b) }) };
  h({ method, url, headers: { 'x-forwarded-for': ip, ...headers }, body, socket: {} }, res);
});
const rel = (link) => { const u = new URL(link, 'https://sophr.vercel.app'); return u.pathname + u.search; };

// ---------- finding 2: a sale with no known price ends the holding everywhere on the server
const WU = addr('WaUnp'), MU = addr('MntUnp');
W.set(WU, [apiTrade(MU, 'buy', NOW - 3 * DAY, 1000, 1), apiTrade(MU, 'sell', NOW - 2 * DAY, 1000, null), apiTrade(MU, 'buy', NOW - DAY, 500, 2)]);
PX.set(MU, 2.1); SIMPLE.set(MU, 2.1);
test('after a sale with no known price, the entry is the new buy (2, so +5%), as in the extension', async () => {
  const w = await T.load(WU, 0);
  const r = await T.checkToken(w, MU);
  assert.ok(r.holding);
  assert.ok(Math.abs(r.rel - 1.05) < 1e-9, 'rel ' + r.rel);
  assert.ok(!r.flagged);
  const ext = C.checkBuy(C.normalizeTrades(W.get(WU), [], { keepUnpricedSells: true }), MU, 2.1, Date.now());
  assert.ok(Math.abs(ext.rel - r.rel) < 1e-12, 'server and extension agree');
  assert.deepStrictEqual(await T.chasing(w), [], 'not in the "would be chasing" list either');
  assert.strictEqual(w.posRp.buys[1].flagged, false, 'the watcher does not call the second buy an add-on');
  assert.strictEqual(w.rp.buys[1].flagged, true, '(the view without the sale would have)');
});

// ---------- finding 2: no price is "unknown", never "not chasing"
const WN = addr('WaNoPx'), MN = addr('MntNoPx'), MS = addr('MntSmp');
W.set(WN, [apiTrade(MN, 'buy', NOW - 3 * DAY, 1000, 1), apiTrade(MS, 'buy', NOW - 3 * DAY, 1000, 1)]);
PX.set(MN, null); PX.set(MS, null); SIMPLE.set(MS, 1.5);
test('no live price: priceUnknown, and the Blink and the bot leave it to you without saying "not chasing"', async () => {
  const w = await T.load(WN, 0);
  const r = await T.checkToken(w, MN);
  assert.ok(r.holding && r.priceUnknown && !r.flagged);
  const s = await T.checkToken(w, MS);
  assert.ok(!s.priceUnknown && s.flagged && Math.abs(s.rel - 1.5) < 1e-9, 'the simple price endpoint is the fallback');
  const a = await T.run({ channel: 'blink', client: 'ip-a' }, () => action.checkAction(WN, MN, 0.1));
  assert.ok(!/not chasing/i.test(a.next.description) && /could not get a live price/.test(a.next.description), a.next.description);
  const buy = a.next.links.actions.find((x) => x.type === 'transaction');
  assert.ok(buy && !buy.parameters, 'a plain buy button, no block');
  const cid = new URL(buy.href, 'https://x').searchParams.get('cid');
  assert.strictEqual(action.readCheck(cid, WN, MN, 0.1).v, 'na');
  const [reply] = await bot.handle(501, `${WN} ${MN}`);
  const text = typeof reply === 'string' ? reply : reply.text;
  assert.ok(!/not chasing/i.test(text) && /could not get a live price/.test(text));
});

// ---------- findings 6, 7: no blocking claims from the research
test('the Blink and the bot make no "blocking helped" claims; they quote the lot medians', async () => {
  const a = await T.run({ channel: 'blink', client: 'ip-b' }, () => action.checkAction(WN, MS, 0.1));
  const [reply] = await bot.handle(502, `${WN} ${MS}`);
  const report = await bot.handle(502, `/check ${WN}`);
  for (const t of [a.next.description, reply.text || reply, report[0]]) {
    assert.ok(!/helped|blocking it|tested wallets/i.test(t), t);
  }
  assert.ok(/Add-ons above 1\.1× lost a median −53% in our research; other buys −6%/.test(a.next.description));
  assert.ok(/Add-ons above 1\.1× lost a median −53% in our research/.test(reply.text || reply));
});

// ---------- finding 8: each Blink buy stands on a recorded check
const WB = addr('WaBnk'), WX = addr('WaXthr'), MB = addr('MntBnk');
W.set(WB, [apiTrade(MB, 'buy', NOW - 3 * DAY, 1000, 1)]);
PX.set(MB, 1.5);
{   // a small v0 swap that the memo fits in (as in scripts/test.js)
  const k = (b) => Uint8Array.from({ length: 32 }, () => b);
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return [...b]; };
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return [...b]; };
  swapTx = Buffer.from(M.serialize({ nSig: 1, sigs: new Uint8Array(64), header: [1, 0, 2], keys: [k(1), k(2), M.b58decode('ComputeBudget111111111111111111111111111111'), k(3)], blockhash: k(4),
    ixs: [{ program: 2, accounts: [], data: Uint8Array.from([2, ...u32(200000)]) }, { program: 2, accounts: [], data: Uint8Array.from([3, ...u64(1000)]) },
      { program: 3, accounts: [0, 1], data: Uint8Array.from([9]) }], luts: [] })).toString('base64');
}
const hasMemo = (tx) => M.parse(Buffer.from(tx, 'base64')).ixs.some((ix) => /sophr: bought anyway/.test(Buffer.from(ix.data).toString()));
const blink = (q, account = WB, data, ip = '10.1.0.' + (++n % 250)) => call(action, { url: '/api/action?' + new URLSearchParams(q), body: { account, ...(data ? { data } : {}) }, ip });
const backToCheck = (r) => { const a = r.json().links && r.json().links.next && r.json().links.next.action; return !!(a && /check again/i.test(a.title) && /step=check/.test(a.links.actions[0].href)); };
test('a Blink buy without a check, with an old one, or one for another wallet, token or amount goes back to the check', async () => {
  jupCalls.length = 0;
  assert.ok(backToCheck(await blink({ step: 'buy', token: MB, amount: '0.1' })), 'no check id');
  assert.ok(backToCheck(await blink({ step: 'buy', token: MB, amount: '0.1', cid: action.checkId(WB, MB, 0.1, 'ok', '', Date.now() - 11 * MIN) })), 'expired');
  const cid = action.checkId(WB, MB, 0.1, 'ok');
  assert.ok(backToCheck(await blink({ step: 'buy', token: MB, amount: '0.1', cid }, WX)), 'another wallet');
  assert.ok(backToCheck(await blink({ step: 'buy', token: MB, amount: '0.5', cid })), 'another amount');
  assert.ok(backToCheck(await blink({ step: 'buy', token: MS, amount: '0.1', cid })), 'another token');
  assert.ok(backToCheck(await blink({ step: 'buy', token: MB, amount: '0.1', cid: cid.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) })), 'forged');
  assert.strictEqual(jupCalls.length, 0, 'nothing was built');
});
test('a fresh check id buys; the memo follows the recorded verdict, not the client', async () => {
  const chk = await blink({ step: 'check', token: MB, amount: '0.1' });
  const next = chk.json().links.next.action;
  assert.ok(/chasing/.test(next.title));
  const href = new URL(next.links.actions.find((x) => x.type === 'transaction').href, 'https://x');
  assert.ok(!href.searchParams.has('flag'), 'the verdict is not a client flag any more');
  const q = Object.fromEntries(href.searchParams);
  // chase verdict: no reason, no swap, even though the client sent no flag
  const r1 = await blink({ ...q, reason: '{reason}' });
  assert.strictEqual(r1.code, 400); assert.ok(/Say why/.test(r1.json().message));
  const r2 = await blink({ ...q, reason: '{reason}' }, WB, { reason: 'still early' });
  assert.ok(r2.json().transaction && hasMemo(r2.json().transaction), 'swap with the memo');
  // ok verdict: a flag and a reason from the client add nothing
  const r3 = await blink({ step: 'buy', token: MB, amount: '0.1', cid: action.checkId(WB, MB, 0.1, 'ok'), flag: 'chase +50%', reason: 'xyz' });
  assert.ok(r3.json().transaction && !hasMemo(r3.json().transaction));
  // the check could not run: still a buy, by choice
  const r4 = await blink({ step: 'buy', token: MB, amount: '0.1', cid: action.checkId(WB, MB, 0.1, 'na') });
  assert.ok(r4.json().transaction && !hasMemo(r4.json().transaction));
});

// ---------- finding 8: a bot buy link is for the wallet and session it was made in
const WA = addr('WaAaa'), WB2 = addr('WaBbb'), MK = addr('MntGd');
PX.set(MK, 1);
async function connect(chat, pub, ip) {
  const ph = nacl.box.keyPair(), nonce = nacl.randomBytes(24);
  const data = nacl.box(Buffer.from(JSON.stringify({ public_key: pub, session: 's-' + pub.slice(0, 6) })), nonce, P.dappKeys(chat).publicKey, ph.secretKey);
  const q = Object.fromEntries(new URL(P.link({ a: 'connected', c: String(chat) }, 15 * MIN)).searchParams);
  const r = await call(wallet, { method: 'GET', ip, url: '/api/wallet?' + new URLSearchParams({ ...q, phantom_encryption_public_key: P.b58encode(ph.publicKey), nonce: P.b58encode(nonce), data: P.b58encode(data) }) });
  assert.ok(/Phantom is connected/.test(r.body), 'connected');
}
test('a buy link made while wallet A was connected does not buy after /disconnect and connecting wallet B', async () => {
  const chat = 777;
  await connect(chat, WA, '10.2.0.1');
  const [reply] = await bot.handle(chat, MK);
  const link = reply.reply_markup.inline_keyboard[0][0].url;
  assert.ok(/Sign in Phantom/.test((await call(wallet, { method: 'GET', url: rel(link), ip: '10.2.0.2' })).body), 'the link buys while A is connected');
  await bot.handle(chat, '/disconnect');
  assert.ok(!/Sign in Phantom/.test((await call(wallet, { method: 'GET', url: rel(link), ip: '10.2.0.3' })).body), 'not after /disconnect');
  await connect(chat, WB2, '10.2.0.4');
  const r = await call(wallet, { method: 'GET', url: rel(link), ip: '10.2.0.5' });
  assert.ok(/Run the check again/.test(r.body) && !/Sign in Phantom/.test(r.body), 'not with wallet B either');
  // and reconnecting A itself starts a new session: the old button stays dead
  await connect(chat, WA, '10.2.0.6');
  assert.ok(/Run the check again/.test((await call(wallet, { method: 'GET', url: rel(link), ip: '10.2.0.7' })).body));
  const [fresh] = await bot.handle(chat, MK);
  assert.ok(/Sign in Phantom/.test((await call(wallet, { method: 'GET', url: rel(fresh.reply_markup.inline_keyboard[0][0].url), ip: '10.2.0.8' })).body), 'a fresh check buys');
});

// ---------- finding 9: the shared Coingecko budget
const freshBudget = (env) => {
  for (const k of ['CG_SHARE_PROXY', 'CG_SHARE_BOT', 'CG_SHARE_WATCH', 'CG_SHARE_BLINK']) delete process.env[k];
  Object.assign(process.env, env);
  delete require.cache[require.resolve(path.join(root, 'api/_lib/budget.js'))];
  return require(path.join(root, 'api/_lib/budget.js'));
};
test('budget: a proxy at its share does not stop the first bot call, and refusals use no global budget', async () => {
  kv.data.clear();
  const B = freshBudget({ CG_BUDGET_PER_MIN: '20', CG_BUDGET_PER_DAY: '1000' });
  const now = Date.now(), m = Math.floor(now / 60000), res = [];
  for (let i = 0; i < 30; i++) res.push(await B.take(B.hid('ip|9'), now, 'proxy'));
  assert.strictEqual(res.filter((x) => x === null).length, 12); assert.ok(res.slice(12).every((x) => x === 'channel'));
  assert.strictEqual(await B.take(B.hid('bot|1'), now, 'bot'), null, 'the bot still gets its first call');
  assert.strictEqual(Number(kv.data.get(`sophr:cg:all:${m}`)), 13, '12 proxy calls + 1 bot call; the 18 refusals counted nothing');
  assert.strictEqual(B.denied()['proxy:channel'], 18, 'refusals are counted on their own');
  assert.ok([...kv.data.keys()].some((k) => k.startsWith('sophr:cg:denied:proxy:channel')));
});
test('budget: default shares add up to 100% at most; watcher capacity follows the budget', () => {
  const B = freshBudget({ CG_BUDGET_PER_MIN: '400', CG_BUDGET_PER_DAY: '15000' });
  const sum = Object.values(B.SHARE).reduce((a, b) => a + b, 0);
  assert.ok(sum <= 1 + 1e-9, 'sum ' + sum);
  assert.strictEqual(B.WATCH_PER_RUN, 7, '15000 x 15% / 288 runs');
  const B2 = freshBudget({ CG_SHARE_WATCH: '30' });
  assert.strictEqual(B2.SHARE.watch, 0.3, 'env still overrides'); assert.strictEqual(B2.WATCH_PER_RUN, 15);
  freshBudget({ CG_BUDGET_PER_MIN: '100000', CG_BUDGET_PER_DAY: '1000000' });
});
test('budget: per-chat and per-Blink-client limits hold without the shared store', async () => {
  const saved = { url: process.env.KV_REST_API_URL };
  delete process.env.KV_REST_API_URL;
  delete require.cache[require.resolve(path.join(root, 'api/_lib/kv.js'))];
  const B = freshBudget({ CG_BUDGET_PER_MIN: '1000', CG_BUDGET_PER_DAY: '100000', CG_CHAT_PER_DAY: '3', CG_BLINK_PER_DAY: '2' });
  try {
    const now = Date.now(), chat = [], ip = [];
    for (let i = 0; i < 4; i++) chat.push(await B.take(B.hid('bot|5'), now, 'bot'));
    for (let i = 0; i < 3; i++) ip.push(await B.take(B.hid('blink|1.2.3.4'), now, 'blink'));
    assert.deepStrictEqual(chat, [null, null, null, 'clientday']);
    assert.deepStrictEqual(ip, [null, null, 'clientday']);
    assert.strictEqual(await B.take(B.hid('bot|6'), now, 'bot'), null, 'another chat has its own day');
  } finally {
    process.env.KV_REST_API_URL = saved.url;
    delete process.env.CG_CHAT_PER_DAY; delete process.env.CG_BLINK_PER_DAY;
    delete require.cache[require.resolve(path.join(root, 'api/_lib/kv.js'))];
    freshBudget({ CG_BUDGET_PER_MIN: '100000', CG_BUDGET_PER_DAY: '1000000' });
  }
});

// ---------- finding 10: the watcher stores an alert, and lets it go only after Telegram took it
const WW = addr('WaWtch'), MW = addr('MntWtch');
W.set(WW, [apiTrade(MW, 'buy', NOW - 3 * DAY, 1000, 1), apiTrade(MW, 'buy', NOW - DAY, 400, 1.6)]);
const cron = () => call(watch, { method: 'GET', url: '/api/tg-watch', headers: { authorization: 'Bearer cron' } }).then((r) => r.json());
test('watcher: a failed send stays in the outbox and goes out on the next run, once', async () => {
  kv.data.clear(); kv.sets.clear();
  await KV.setChat(88, { wallet: WW, watch: true, since: NOW - 2 * DAY }, true);
  sentTg.length = 0; tgMode = 'fail';
  const r1 = await cron();
  assert.strictEqual(r1.sent, 0); assert.strictEqual(r1.failed, 1);
  const box = await KV.getOutbox(88);
  assert.strictEqual(box.length, 1); assert.ok(/added to a winner/.test(box[0].text)); assert.strictEqual(box[0].tries, 1);
  assert.ok((await KV.getChat(88)).since > NOW - 2 * DAY, 'the state moved on (the alert is safe in the outbox)');
  tgMode = 'ok';
  const r2 = await cron();
  assert.strictEqual(r2.sent, 1);
  assert.deepStrictEqual(await KV.getOutbox(88), []); assert.ok(!(await KV.outboxChats()).includes('88'));
  const got = sentTg.filter((m) => m.method === 'sendMessage' && m.ok && /added to a winner/.test(m.text));
  assert.strictEqual(got.length, 1, 'delivered exactly once');
  await cron();
  assert.strictEqual(sentTg.filter((m) => m.method === 'sendMessage' && m.ok && /added to a winner/.test(m.text)).length, 1, 'not again');
});
test('watcher: Telegram down counts as a failure; an alert is dropped after 5 failed runs', async () => {
  await KV.setOutbox(89, [{ id: 'x:1', text: 'hello', tries: 0 }]);
  await KV.setChat(89, { wallet: WW, watch: true, since: Date.now() }, true);
  tgMode = 'down';
  for (let i = 0; i < 4; i++) assert.strictEqual((await bot.deliver(89, async (c, t) => { const r = await require(path.join(root, 'api/_lib/telegram.js')).send(c, t); return r && r.ok ? 'ok' : 'fail'; })).failed, 1);
  assert.strictEqual((await KV.getOutbox(89))[0].tries, 4);
  const last = await bot.deliver(89, async () => 'fail');
  assert.strictEqual(last.dropped, 1); assert.deepStrictEqual(await KV.getOutbox(89), []);
  tgMode = 'ok';
});
test('watcher: round robin within the per-run budget, resuming where the last run stopped', async () => {
  kv.data.clear(); kv.sets.clear();
  const chats = [], wallets = new Map();
  for (let i = 1; i <= 5; i++) {
    const w = addr('WaRr' + 'ABCDE'[i - 1]);
    W.set(w, [apiTrade(addr('MntRr'), 'buy', NOW - 3 * DAY, 10, 1)]);
    await T.history(w, 0);   // warm: from now on one call per look
    await KV.setChat(900 + i, { wallet: w, watch: true, since: Date.now() }, true);
    chats.push(String(900 + i)); wallets.set(w, String(900 + i));
  }
  const looked = [];
  for (let run = 0; run < 3; run++) {
    tradeCalls.length = 0;
    const st = await watch.runOnce({ perRun: 2 });
    assert.ok(st.calls <= 2, 'calls ' + st.calls);
    looked.push(tradeCalls.map((w) => wallets.get(w)).sort());
  }
  assert.deepStrictEqual(looked, [['901', '902'], ['903', '904'], ['901', '905']]);
});

// ---------- finding 10: a sent swap is followed within one deadline, and later requests pick it up
const rawTx = (b) => Uint8Array.from([1, ...Array(64).fill(b), 9, 9, 9]);
test('a sent swap: the record keeps the signature, the request ends by its deadline, a later look finds the outcome', async () => {
  sentTg.length = 0;
  const raw = rawTx(7), sig = P.b58encode(raw.slice(1, 65));
  rpc = { send: async () => ({ result: sig }), status: async (b, signal) => { await wait(300, signal); return { result: { value: [null] } }; } };
  const t0 = Date.now(), until = t0 + 5000;
  const rec = await TX.track(raw, sig, { chat: 99, what: '0.1 SOL of TKN' }, until);
  assert.ok(Date.now() <= until + 200, 'ran ' + (Date.now() - t0) + ' ms');
  assert.strictEqual(rec.state, 'sent');
  const stored = JSON.parse(kv.data.get('sophr:tg:tx:' + sig));
  assert.strictEqual(stored.sig, sig); assert.strictEqual(stored.state, 'sent');
  assert.ok(kv.sets.get('sophr:tg:txq').has(sig), 'queued for a later look');
  assert.ok(/Confirming onchain, not final yet/.test(sentTg.filter((m) => m.method === 'sendMessage').pop().text), 'sent, confirming');
  rpc.status = async () => ({ result: { value: [{ confirmationStatus: 'confirmed', err: null }] } });
  assert.ok((await watch.runOnce({ perRun: 0 })).swaps >= 1, 'the cron run looks again');
  assert.strictEqual(JSON.parse(kv.data.get('sophr:tg:tx:' + sig)).state, 'confirmed');
  assert.strictEqual(sentTg.filter((m) => m.method === 'sendMessage' && /Bought/.test(m.text)).length, 1);
  await TX.resume(sig, Date.now() + 2000);
  assert.strictEqual(sentTg.filter((m) => m.method === 'sendMessage' && /Bought/.test(m.text)).length, 1, 'the outcome is posted once');
});
test('an RPC that never answers: the signature is saved and the request still ends by its deadline', async () => {
  const raw = rawTx(8), sig = P.b58encode(raw.slice(1, 65));
  rpc = { send: async (b, signal) => { await wait(60000, signal); }, status: async (b, signal) => { await wait(60000, signal); } };
  const t0 = Date.now(), until = t0 + 2500;
  const rec = await TX.track(raw, sig, { chat: 99, what: '0.1 SOL of TKN' }, until);
  assert.ok(Date.now() <= until + 700, 'ran ' + (Date.now() - t0) + ' ms');
  assert.strictEqual(rec.state, 'sending');
  assert.strictEqual(JSON.parse(kv.data.get('sophr:tg:tx:' + sig)).sig, sig);
});
test('the signed page shows "sent, confirming" with Solscan and a status link that later shows the outcome', async () => {
  const chat = 778;
  await connect(chat, WA, '10.3.0.1');
  const s = await KV.getChat(chat);
  const raw = rawTx(9), sig = P.b58encode(raw.slice(1, 65));
  rpc = { send: async () => ({ result: sig }), status: async () => ({ result: { value: [{ confirmationStatus: 'processed', err: null }] } }) };
  // what Phantom sends back: the signed transaction, encrypted for the chat
  const phPk = P.b58encode(nacl.box.keyPair.fromSecretKey(Uint8Array.from(Array(32).fill(3))).publicKey);
  s.phantom.pk = phPk; await KV.setChat(chat, s);
  const nonce = nacl.randomBytes(24);
  const data = nacl.box(Buffer.from(JSON.stringify({ transaction: P.b58encode(raw) })), nonce, P.dappKeys(chat).publicKey, Uint8Array.from(Array(32).fill(3)));
  const q = Object.fromEntries(new URL(P.link({ a: 'signed', c: String(chat), m: MK, x: '0.1', w: WA, v: s.sv, k: 'ok' }, 10 * MIN)).searchParams);
  const t0 = Date.now();
  const r = await call(wallet, { method: 'GET', ip: '10.3.0.2', url: '/api/wallet?' + new URLSearchParams({ ...q, nonce: P.b58encode(nonce), data: P.b58encode(data) }) });
  assert.ok(Date.now() - t0 < 4000 + 1500, 'within SOPHR_SEND_MS');
  assert.ok(/Sent, not confirmed yet/.test(r.body) && r.body.includes('https://solscan.io/tx/' + sig));
  const status = r.body.match(/class="btn" href="([^"]+)"/)[1].replace(/&amp;/g, '&');
  assert.ok(/a=status/.test(status));
  rpc.status = async () => ({ result: { value: [{ confirmationStatus: 'finalized', err: null }] } });
  const r2 = await call(wallet, { method: 'GET', ip: '10.3.0.3', url: rel(status) });
  assert.ok(/Bought 0\.1 SOL of TKN/.test(r2.body), 'the status page picks it up');
  // a reload of the signed page does not send again
  let sends = 0; rpc.send = async () => { sends++; return { result: sig }; };
  await call(wallet, { method: 'GET', ip: '10.3.0.4', url: '/api/wallet?' + new URLSearchParams({ ...q, nonce: P.b58encode(nonce), data: P.b58encode(data) }) });
  assert.strictEqual(sends, 0);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('ok  ', t.name); } catch (e) { failed++; console.log('FAIL', t.name, '\n     ', e && e.message); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
