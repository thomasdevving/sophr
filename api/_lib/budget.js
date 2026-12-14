/* The budget for every call that reaches Coingecko with the Sophr key: the proxy (api/cg.js), the bot, its watcher
 * and the Blink. CG_BUDGET_PER_MIN / CG_BUDGET_PER_DAY should sit below the key's plan, so the key never runs dry.
 *
 * Each channel gets its own share of that budget, so one channel spent (say, someone hammering the proxy) does not
 * stop the others. Inside a channel, each client has its own minute and day: an IP for the proxy, a chat for the bot,
 * a wallet or IP for the Blink. Counted per instance always, and across instances in the shared store (Upstash).
 *
 * A call is admitted only when every limit it touches has room, and only then counted: a call refused by its own
 * channel or client never uses up the global budget. Refusals are counted on their own (denied()). */
const crypto = require('crypto');
const KV = require('./kv.js');
const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
const ALL_MIN = num(process.env.CG_BUDGET_PER_MIN, 400), ALL_DAY = num(process.env.CG_BUDGET_PER_DAY, 15000);
// share of the whole budget per channel, in percent (CG_SHARE_PROXY, CG_SHARE_BOT, CG_SHARE_WATCH, CG_SHARE_BLINK).
// The defaults add up to 100%, so all channels at their cap still fit in the whole budget.
const SHARE = {
  proxy: num(process.env.CG_SHARE_PROXY, 60) / 100,
  bot: num(process.env.CG_SHARE_BOT, 15) / 100,
  watch: num(process.env.CG_SHARE_WATCH, 15) / 100,
  blink: num(process.env.CG_SHARE_BLINK, 10) / 100,
};
// per client, per minute and per UTC day
const CLIENT = {
  proxy: { min: 120, day: num(process.env.CG_IP_PER_DAY, 2000) },
  bot: { min: 60, day: num(process.env.CG_CHAT_PER_DAY, 400) },
  blink: { min: 40, day: num(process.env.CG_BLINK_PER_DAY, 200) },
  watch: null,   // bounded by the watcher's per-run budget instead (WATCH_PER_RUN)
};
const IP_MIN = CLIENT.proxy.min, IP_DAY = CLIENT.proxy.day;
const cap = (x) => Math.max(1, Math.floor(x + 1e-9));
// The watcher runs every SOPHR_WATCH_EVERY_MIN minutes (5, .github/workflows/tg-watch.yml). Its calls per run:
// 15000/day x 15% = 2250 calls/day, / 288 runs/day = 7 calls per run. A watched wallet whose history is warm costs
// 1 call per run (one 10-day window of new trades), so at the defaults 7 wallets can be looked at every run.
const WATCH_EVERY_MIN = num(process.env.SOPHR_WATCH_EVERY_MIN, 5);
const WATCH_PER_RUN = cap(Math.min(ALL_DAY * (SHARE.watch || 0.1) / (1440 / WATCH_EVERY_MIN), ALL_MIN * (SHARE.watch || 0.1)));

const local = { m: -1, d: -1, n: {} }, refused = {};

/** A client id that is useless outside these counters: keyed with a server secret and the day, so it cannot be
 * turned back into an IP or chat id by trying them all, and does not link one day to the next. */
const SALT = process.env.SOPHR_HASH_SALT || process.env.SOPHR_LINK_SECRET || process.env.COINGECKO_API_KEY || 'sophr';
function hid(text, now = Date.now()) {
  return crypto.createHmac('sha256', SALT).update(Math.floor(now / 86400000) + '|' + text).digest('base64url').slice(0, 16);
}

/** The limits one call touches: [local counter, store key, store ttl, limit, what to answer when it is full].
 * Judged in this order, so a client over its own cap hears about that, not about the shared budget. */
function limits(client, channel, m, d) {
  const share = SHARE[channel] || 0.1, lim = CLIENT[channel], k = 'sophr:cg:', out = [];
  if (client && lim) out.push([`${channel}:cd:${client}:d`, `${k}${channel}:cd:${client}:${d}`, 90000, lim.day, 'clientday'],
    [`${channel}:c:${client}:m`, `${k}${channel}:c:${client}:${m}`, 120, lim.min, 'client']);
  out.push(['all:m', `${k}all:${m}`, 120, ALL_MIN, 'all'], ['all:d', `${k}alld:${d}`, 90000, ALL_DAY, 'all'],
    [`${channel}:m`, `${k}${channel}:${m}`, 120, cap(ALL_MIN * share), 'channel'], [`${channel}:d`, `${k}${channel}d:${d}`, 90000, cap(ALL_DAY * share), 'channel']);
  return out;
}
const judge = (L, count) => { for (let i = 0; i < L.length; i++) if (count(i) > L[i][3]) return L[i][4]; return null; };

/** Takes one call from the budget of `channel`, for `client` (a hashed id, see hid()).
 * Returns null when the call may go ahead; 'client' or 'clientday' when that client is over its minute or day;
 * 'channel' when the channel's share is spent; 'all' when the whole budget is spent. */
async function take(client = null, now = Date.now(), channel = 'proxy') {
  const m = Math.floor(now / 60000), d = Math.floor(now / 86400000);
  if (local.m !== m) { local.m = m; for (const k in local.n) if (k.endsWith(':m')) delete local.n[k]; }
  if (local.d !== d) { local.d = d; local.n = {}; }
  if (Object.keys(local.n).length > 50000) for (const k in local.n) if (k.includes(':c')) delete local.n[k];   // many clients: start their counts over
  const L = limits(client, channel, m, d);
  const deny = async (why) => {
    refused[channel + ':' + why] = (refused[channel + ':' + why] || 0) + 1;
    if (KV.enabled) { const x = `sophr:cg:denied:${channel}:${why}:${d}`; await KV.pipeline([['SET', x, '0', 'EX', 90000, 'NX'], ['INCR', x]]).catch(() => {}); }
    return why;
  };
  // this instance first (check, then count), so it holds even without the shared store
  const bad = judge(L, (i) => (local.n[L[i][0]] || 0) + 1);
  if (bad) return deny(bad);
  for (const l of L) local.n[l[0]] = (local.n[l[0]] || 0) + 1;
  const undo = () => { for (const l of L) local.n[l[0]] = Math.max(0, (local.n[l[0]] || 0) - 1); };
  if (!KV.enabled) return null;
  try {
    // across instances: look first and refuse without counting; else count (each counter created with its expiry,
    // so none lives forever), and if a call that raced this one took the last room, give this one back
    const cur = await KV.pipeline(L.map((l) => ['GET', l[1]]));
    const full = judge(L, (i) => Number(cur[i] || 0) + 1);
    if (full) { undo(); return deny(full); }
    const r = await KV.pipeline(L.flatMap((l) => [['SET', l[1], '0', 'EX', l[2], 'NX'], ['INCR', l[1]]]));
    const lost = judge(L, (i) => Number(r[i * 2 + 1]));
    if (lost) { await KV.pipeline(L.map((l) => ['DECR', l[1]])).catch(() => {}); undo(); return deny(lost); }
    return null;
  } catch (e) { return null; }   // store down: the per-instance budget above still holds
}
/** Refused calls on this instance since it started, by channel and reason (they never count against a budget). */
const denied = () => ({ ...refused });

module.exports = { take, hid, denied, ALL_MIN, ALL_DAY, IP_MIN, IP_DAY, SHARE, CLIENT, WATCH_PER_RUN, WATCH_EVERY_MIN };
