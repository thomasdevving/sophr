/* The budget for every call that reaches Coingecko with the Sophr key: the proxy (api/cg.js), the bot, its watcher
 * and the Blink. CG_BUDGET_PER_MIN / CG_BUDGET_PER_DAY should sit below the key's plan, so the key never runs dry.
 *
 * Each channel gets its own share of that budget, so one channel spent (say, someone hammering the proxy) does not
 * stop the others. Inside a channel, each client has its own minute and day: an IP for the proxy, a chat for the bot,
 * a wallet or IP for the Blink. Counted per instance always, and across instances in the shared store (Upstash). */
const crypto = require('crypto');
const KV = require('./kv.js');
const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
const ALL_MIN = num(process.env.CG_BUDGET_PER_MIN, 400), ALL_DAY = num(process.env.CG_BUDGET_PER_DAY, 15000);
// share of the whole budget per channel (they add up to more than 1: a channel rarely uses all of its share)
const SHARE = { proxy: 0.6, bot: 0.25, watch: 0.15, blink: 0.15 };
// per client, per minute and per UTC day
const CLIENT = {
  proxy: { min: 120, day: num(process.env.CG_IP_PER_DAY, 2000) },
  bot: { min: 60, day: num(process.env.CG_CHAT_PER_DAY, 400) },
  blink: { min: 40, day: num(process.env.CG_BLINK_PER_DAY, 200) },
  watch: null,   // bounded by SOPHR_MAX_WATCHERS instead
};
const IP_MIN = CLIENT.proxy.min, IP_DAY = CLIENT.proxy.day;
const local = { m: -1, d: -1, n: {} };

/** A client id that is useless outside these counters: keyed with a server secret and the day, so it cannot be
 * turned back into an IP or chat id by trying them all, and does not link one day to the next. */
const SALT = process.env.SOPHR_HASH_SALT || process.env.SOPHR_LINK_SECRET || process.env.COINGECKO_API_KEY || 'sophr';
function hid(text, now = Date.now()) {
  return crypto.createHmac('sha256', SALT).update(Math.floor(now / 86400000) + '|' + text).digest('base64url').slice(0, 16);
}

/** Takes one call from the budget of `channel`, for `client` (a hashed id, see hid()).
 * Returns null when the call may go ahead; 'client' or 'clientday' when that client is over its minute or day;
 * 'channel' when the channel's share is spent; 'all' when the whole budget is spent. */
async function take(client = null, now = Date.now(), channel = 'proxy') {
  const m = Math.floor(now / 60000), d = Math.floor(now / 86400000);
  if (local.m !== m) { local.m = m; for (const k in local.n) if (k.endsWith(':m')) delete local.n[k]; }
  if (local.d !== d) { local.d = d; local.n = {}; }
  const share = SHARE[channel] || 0.1, lim = CLIENT[channel];
  const inc = (k) => (local.n[k] = (local.n[k] || 0) + 1);
  if (inc('all:m') > ALL_MIN || inc('all:d') > ALL_DAY) return 'all';
  if (inc(channel + ':m') > ALL_MIN * share || inc(channel + ':d') > ALL_DAY * share) return 'channel';
  if (!KV.enabled) return null;
  const k = 'sophr:cg:';
  const keys = [[`${k}all:${m}`, 120], [`${k}alld:${d}`, 90000], [`${k}${channel}:${m}`, 120], [`${k}${channel}d:${d}`, 90000]];
  if (client && lim) keys.push([`${k}${channel}:c:${client}:${m}`, 120], [`${k}${channel}:cd:${client}:${d}`, 90000]);
  try {
    // one round trip: create each counter with its expiry if it is new, then count (a counter never lives forever)
    const r = await KV.pipeline(keys.flatMap(([x, ttl]) => [['SET', x, '0', 'EX', ttl, 'NX'], ['INCR', x]]));
    const n = (i) => Number(r[i * 2 + 1]);
    if (n(0) > ALL_MIN || n(1) > ALL_DAY) return 'all';
    if (n(2) > ALL_MIN * share || n(3) > ALL_DAY * share) return 'channel';
    if (client && lim && n(5) > lim.day) return 'clientday';
    if (client && lim && n(4) > lim.min) return 'client';
    return null;
  } catch (e) { return null; }   // store down: the per-instance budget above still holds
}

module.exports = { take, hid, ALL_MIN, ALL_DAY, IP_MIN, IP_DAY, SHARE, CLIENT };
