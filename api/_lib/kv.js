/* Tiny Upstash Redis REST client (the store Vercel's Upstash integration adds). Optional: without it the bot
 * still answers checks, it just cannot remember a wallet or watch it. Stores only chat id -> wallet + settings. */
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const enabled = !!(URL_ && TOKEN);

async function cmd(...args) {
  if (!enabled) return null;
  const r = await fetch(URL_, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`store ${r.status}`);
  return (await r.json()).result;
}
const key = (chat) => `sophr:tg:${chat}`;
async function getChat(chat) { const v = await cmd('GET', key(chat)); return v ? JSON.parse(v) : null; }
async function setChat(chat, data) {
  await cmd('SET', key(chat), JSON.stringify(data));
  await cmd(data.watch ? 'SADD' : 'SREM', 'sophr:tg:watchers', String(chat));
}
async function forget(chat) { await cmd('DEL', key(chat)); await cmd('SREM', 'sophr:tg:watchers', String(chat)); }
async function watchers() { return (await cmd('SMEMBERS', 'sophr:tg:watchers')) || []; }

module.exports = { enabled, getChat, setChat, forget, watchers };
