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
const WATCHERS = 'sophr:tg:watchers';
async function getChat(chat) { const v = await cmd('GET', key(chat)); return v ? JSON.parse(v) : null; }

// Each write to a chat is one Lua script, so it runs whole or not at all, and nothing lands between its read and its
// write. In particular, a /forget is never undone by a write that read the chat just before it.
const LUA = {
  // sophr:setChat. Writes the chat and its place in the watcher set; only if the chat exists, unless `create`.
  set: "-- sophr:setChat\nif redis.call('EXISTS', KEYS[1]) == 0 and ARGV[2] ~= '1' then return 0 end\n" +
    "redis.call('SET', KEYS[1], ARGV[1])\n" +
    "if ARGV[3] == '1' then redis.call('SADD', KEYS[2], ARGV[4]) else redis.call('SREM', KEYS[2], ARGV[4]) end\nreturn 1",
  // sophr:saveWatchState. Merges the watcher's bookkeeping into the chat, if it still watches the same wallet.
  watch: "-- sophr:saveWatchState\nlocal v = redis.call('GET', KEYS[1])\nif not v then return 0 end\n" +
    "local cur = cjson.decode(v)\nif cur.watch ~= true or cur.wallet ~= ARGV[1] then return 0 end\n" +
    "for k, x in pairs(cjson.decode(ARGV[2])) do cur[k] = x end\nredis.call('SET', KEYS[1], cjson.encode(cur))\nreturn 1",
  // sophr:forget. The chat and its place in the watcher set, together.
  forget: "-- sophr:forget\nredis.call('DEL', KEYS[1])\nredis.call('SREM', KEYS[2], ARGV[1])\nreturn 1",
};
/** Saves the chat. Without `create`, a chat that no longer exists (after /forget) stays gone; returns false then. */
async function setChat(chat, data, create = false) {
  return (await cmd('EVAL', LUA.set, 2, key(chat), WATCHERS, JSON.stringify(data), create ? '1' : '0', data.watch ? '1' : '0', String(chat))) === 1;
}
/** The watcher's bookkeeping (since, noticeAt). Written only if the chat still has the same wallet and still
 * watches, so a /stop or /forget that landed during a slow watch run is not undone. */
async function saveWatchState(chat, wallet, patch) {
  return (await cmd('EVAL', LUA.watch, 1, key(chat), wallet, JSON.stringify(patch))) === 1;
}
async function countWatchers() { return (await cmd('SCARD', WATCHERS)) || 0; }
/** True the first time an id is seen within ttl seconds (Telegram resends an update it got no 200 for). */
async function firstTime(id, ttl = 900) { return enabled ? (await cmd('SET', `sophr:tg:upd:${id}`, '1', 'EX', ttl, 'NX')) === 'OK' : true; }
// The watcher's outbox per chat: alerts that are stored before they are sent, and leave only once Telegram took them
// (or after a few tries). OUTQ lists the chats with something in it, so the next run retries them first.
const OUT = (chat) => `sophr:tg:out:${chat}`, OUTQ = 'sophr:tg:outq';
async function forget(chat) {
  await pipeline([['EVAL', LUA.forget, 2, key(chat), WATCHERS, String(chat)], ['DEL', OUT(chat)], ['SREM', OUTQ, String(chat)]]);
}
async function watchers() { return (await cmd('SMEMBERS', WATCHERS)) || []; }
/** [{ id, text, tries }] waiting to be sent to the chat */
async function getOutbox(chat) { const v = await cmd('GET', OUT(chat)); return v ? JSON.parse(v) : []; }
async function setOutbox(chat, items) {
  if (items.length) await pipeline([['SET', OUT(chat), JSON.stringify(items), 'EX', 86400], ['SADD', OUTQ, String(chat)]]);
  else await pipeline([['DEL', OUT(chat)], ['SREM', OUTQ, String(chat)]]);
}
async function outboxChats() { return (await cmd('SMEMBERS', OUTQ)) || []; }

module.exports = { enabled, cmd, pipeline, LUA, getChat, setChat, saveWatchState, countWatchers, firstTime, forget, watchers, getOutbox, setOutbox, outboxChats };
