/* Tiny Upstash Redis REST client (the store Vercel's Upstash integration adds). Optional: without it the bot
 * still answers checks, it just cannot remember a wallet or watch it. Stores only chat id -> wallet + settings. */
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const enabled = !!(URL_ && TOKEN);

async function cmd(...args) {
  if (!enabled) return null;
  const r = await fetch(URL_, { signal: AbortSignal.timeout(3000), method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`store ${r.status}`);
  return (await r.json()).result;
}
/** Several commands in one round trip (Upstash /pipeline); returns their results in order, or null without a store. */
async function pipeline(cmds) {
  if (!enabled) return null;
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`store ${r.status}`);
  return (await r.json()).map((x) => x.result);
}
const key = (chat) => `sophr:tg:${chat}`;
async function getChat(chat) { const v = await cmd('GET', key(chat)); return v ? JSON.parse(v) : null; }
async function setChat(chat, data) {
  await cmd('SET', key(chat), JSON.stringify(data));
  await cmd(data.watch ? 'SADD' : 'SREM', 'sophr:tg:watchers', String(chat));
}
/** The watcher's bookkeeping (since, noticeAt). Written only if the chat still has the same wallet and still
 * watches, so a /stop or /forget that landed during a slow watch run is not undone. */
async function saveWatchState(chat, wallet, patch) {
  const cur = await getChat(chat);
  if (!cur || !cur.watch || cur.wallet !== wallet) return false;
  await cmd('SET', key(chat), JSON.stringify({ ...cur, ...patch }));
  return true;
}
async function countWatchers() { return (await cmd('SCARD', 'sophr:tg:watchers')) || 0; }
/** True the first time an id is seen within ttl seconds (Telegram resends an update it got no 200 for). */
async function firstTime(id, ttl = 900) { return enabled ? (await cmd('SET', `sophr:tg:upd:${id}`, '1', 'EX', ttl, 'NX')) === 'OK' : true; }
async function forget(chat) { await cmd('DEL', key(chat)); await cmd('SREM', 'sophr:tg:watchers', String(chat)); }
async function watchers() { return (await cmd('SMEMBERS', 'sophr:tg:watchers')) || []; }

module.exports = { enabled, cmd, pipeline, getChat, setChat, saveWatchState, countWatchers, firstTime, forget, watchers };
