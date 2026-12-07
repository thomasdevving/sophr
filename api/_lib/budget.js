/* One budget for every call that reaches Coingecko with the Sophr key, from the proxy (api/cg.js) and the bot alike.
 * Per minute and per day: always counted per instance, and across instances in the shared store when there is one
 * (Upstash). CG_BUDGET_PER_MIN / CG_BUDGET_PER_DAY should sit below the key's plan, so the key itself never runs dry. */
const KV = require('./kv.js');
const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
const ALL_MIN = num(process.env.CG_BUDGET_PER_MIN, 400), ALL_DAY = num(process.env.CG_BUDGET_PER_DAY, 15000);
const IP_MIN = 120, IP_DAY = num(process.env.CG_IP_PER_DAY, 5000);   // per client, per minute and per UTC day
const local = { m: -1, nm: 0, d: -1, nd: 0 };

/** Takes one call from the budget. `ip` (a hashed client id) also counts against that client's own minute.
 * Returns null when the call may go ahead, 'ip' or 'ipday' when that client is over its minute or day, 'all' when the budget is spent. */
async function take(ip = null, now = Date.now()) {
  const m = Math.floor(now / 60000), d = Math.floor(now / 86400000);
  if (local.m !== m) { local.m = m; local.nm = 0; }
  if (local.d !== d) { local.d = d; local.nd = 0; }
  if (++local.nm > ALL_MIN || ++local.nd > ALL_DAY) return 'all';
  if (!KV.enabled) return null;
  const k = 'sophr:cg:', keys = [`${k}all:${m}`, `${k}alld:${d}`], ttl = [120, 90000];
  if (ip) { keys.push(`${k}ip:${ip}:${m}`, `${k}ipd:${ip}:${d}`); ttl.push(120, 90000); }
  try {
    const r = await KV.pipeline(keys.map((x) => ['INCR', x]));
    const exp = keys.map((x, i) => (r[i] === 1 ? ['EXPIRE', x, ttl[i]] : null)).filter(Boolean);
    if (exp.length) await KV.pipeline(exp);
    if (ip && r[3] > IP_DAY) return 'ipday';
    if (ip && r[2] > IP_MIN) return 'ip';
    return r[0] > ALL_MIN || r[1] > ALL_DAY ? 'all' : null;
  } catch (e) { return null; }   // store down: the per-instance budget above still holds
}

module.exports = { take, ALL_MIN, ALL_DAY, IP_MIN, IP_DAY };
