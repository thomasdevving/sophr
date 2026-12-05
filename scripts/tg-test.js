// Local end-to-end test of the Telegram bot: runs api/tg.js and api/tg-watch.js with Telegram and the store faked
// in memory, and real Coingecko data (key from .env in the working folder). Prints the bot's replies with
// addresses removed. usage (cwd = the research folder with .env): node <sophr>/scripts/tg-test.js <wallet-file.json>
const fs = require('fs'), path = require('path');
const key = (fs.readFileSync('.env', 'utf8').match(/COINGECKO_API_KEY=(.*)/) || [])[1].trim();
Object.assign(process.env, { COINGECKO_API_KEY: key, TELEGRAM_BOT_TOKEN: 'test', TELEGRAM_WEBHOOK_SECRET: 's3cret', CRON_SECRET: 'cron', KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 't' });
const wallet = path.basename(process.argv[2], '.json');
const redis = new Map(), sets = new Map(), sent = [];
const realFetch = fetch;
global.fetch = async (url, opt = {}) => {
  if (String(url).startsWith('https://kv.test')) {
    const [c, k, v] = JSON.parse(opt.body);
    const s = sets.get(k) || new Set(); sets.set(k, s);
    const result = c === 'GET' ? redis.get(k) ?? null : c === 'SET' ? (redis.set(k, v), 'OK') : c === 'DEL' ? redis.delete(k) : c === 'SADD' ? (s.add(v), 1) : c === 'SREM' ? (s.delete(v), 1) : c === 'SMEMBERS' ? [...s] : null;
    return { ok: true, json: async () => ({ result }) };
  }
  if (String(url).startsWith('https://api.telegram.org')) { const b = JSON.parse(opt.body); if (b.text) sent.push(b.text); return { json: async () => ({ ok: true }) }; }
  return realFetch(url, opt);
};
const root = path.join(__dirname, '..');
const tg = require(path.join(root, 'api/tg.js')), watch = require(path.join(root, 'api/tg-watch.js'));
const C = require(path.join(root, 'extension/src/core.js'));
const run = (h, { method = 'POST', headers = {}, body, url = '/api/tg' }) => new Promise((resolve) => {
  const res = { statusCode: 0, setHeader() {}, end: (b) => resolve({ code: res.statusCode, body: b }) };
  h({ method, url, headers, body }, res);
});
const say = async (text) => {
  sent.length = 0;
  const t = Date.now();
  const r = await run(tg, { headers: { 'x-telegram-bot-api-secret-token': 's3cret' }, body: { message: { chat: { id: 42 }, text } } });
  console.log(`\n>>> ${text.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '<addr>')}   [${r.code}, ${Date.now() - t} ms]`);
  for (const m of sent) console.log(m.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '<addr>').replace(/<code>[^<]{4}…[^<]{4}<\/code>/g, '<code>…</code>'));
};

(async () => {
  // refused without the secret
  console.log('no secret:', (await run(tg, { body: { message: { chat: { id: 1 }, text: '/start' } } })).code);
  console.log('watch without auth:', (await run(watch, { method: 'GET' })).code);
  await say('/start');
  await say('/check');
  await say(`/wallet ${wallet}`);
  await say('/check');
  // a token the wallet holds (chase check), and the same token as a Dexscreener link to its pool
  const j = JSON.parse(fs.readFileSync(process.argv[2]));
  const trades = C.normalizeTrades((await require(path.join(root, 'api/_lib/sophr.js')).walletTrades(wallet)), []);
  const held = [...C.heldMints(trades)];
  await say(held[held.length - 1]);
  const pools = await require(path.join(root, 'api/_lib/sophr.js')).cg(`/onchain/networks/solana/tokens/${held[0]}/pools`, { page: 1 });
  const pool = pools && pools.data[0] && pools.data[0].attributes.address;
  if (pool) await say(`https://dexscreener.com/solana/${pool}`);
  await say('So11111111111111111111111111111111111111112');
  await say('/watch');
  const r = await run(watch, { method: 'GET', headers: { authorization: 'Bearer cron' } });
  console.log('\nwatch run:', r.body);
  await say('/forget');
  console.log('store after forget:', redis.size, 'watchers:', (sets.get('sophr:tg:watchers') || new Set()).size, '| trades in file', j.trades.length > 0);
})();
