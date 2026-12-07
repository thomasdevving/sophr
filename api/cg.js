/* Sophr proxy for the Coingecko Pro on-chain API.
 * The key lives only in the Vercel environment (COINGECKO_API_KEY); the extension never sees it.
 * Only the read-only endpoints Sophr uses are forwarded, with a fixed set of query parameters.
 * Requests are rate-limited per IP (IPv6 per /64) and against a global per-minute and per-day budget, counted in
 * the shared store when there is one (Upstash), else per instance. Nothing about the request is logged.
 * Responses are cached at Vercel's edge (public on-chain data); timestamps are snapped to the minute so they hit.
 */
const KV = require('./_lib/kv.js');
const crypto = require('crypto');
const UPSTREAM = 'https://pro-api.coingecko.com/api/v3/';
const A = '[1-9A-HJ-NP-Za-km-z]{32,44}';
// each route takes only the parameters the extension sends to it
const ROUTES = [
  { re: new RegExp(`^onchain/networks/solana/wallets/${A}/trades$`), ttl: 15, params: ['from', 'to', 'per_page', 'cursor'] },
  { re: new RegExp(`^onchain/wallets/${A}/pnl$`), ttl: 120, params: ['networks', 'per_page', 'page'] },
  { re: new RegExp(`^onchain/networks/solana/tokens/${A}/pools$`), ttl: 15, params: ['page'] },
  { re: new RegExp(`^onchain/networks/solana/tokens/${A}$`), ttl: 86400, params: [] },
  { re: new RegExp(`^onchain/simple/networks/solana/token_price/${A}(,${A}){0,29}$`), ttl: 15, params: [] },
  { re: new RegExp(`^onchain/networks/solana/pools/${A}$`), ttl: 86400, params: [] },
  { re: new RegExp(`^onchain/networks/solana/pools/${A}/ohlcv/hour$`), ttl: 300, params: ['aggregate', 'before_timestamp', 'limit', 'currency'] },
];
// allowed query parameters and their shape (Coingecko's pagination cursor is an opaque token of a few hundred chars)
const PARAMS = { from: /^\d{1,13}$/, to: /^\d{1,13}$/, per_page: /^\d{1,3}$/, page: /^\d{1,3}$/, networks: /^solana$/, cursor: /^[A-Za-z0-9_\-+/=.:%]{1,2048}$/,
  aggregate: /^(1|4|12)$/, before_timestamp: /^\d{1,13}$/, limit: /^\d{1,4}$/, currency: /^(usd|token)$/ };
// budgets for calls that reach Coingecko (edge-cache hits never get here); the global ones protect the key's quota
const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
const IP_MIN = 120, IP_DAY = 5000;
const ALL_MIN = num(process.env.CG_BUDGET_PER_MIN, 400), ALL_DAY = num(process.env.CG_BUDGET_PER_DAY, 15000);
const hits = new Map();

/** The client: IPv4 as is, IPv6 by its /64 (one user gets a whole /64, so rotating inside it does not help). */
function clientOf(req) {
  const ip = String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0]).trim() || 'unknown';
  const id = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + '::/64' : ip;
  return crypto.createHash('sha256').update('sophr|' + id).digest('base64url').slice(0, 16);   // counters never hold the address itself
}
/** in-memory fallback when there is no shared store (one instance only) */
function limitedLocal(ip, now) {
  const h = hits.get(ip);
  if (!h || now - h.start > 60000) { if (hits.size > 5000) hits.clear(); hits.set(ip, { start: now, n: 1 }); return false; }
  return ++h.n > IP_MIN;
}
async function limited(ip, now = Date.now()) {
  if (!KV.enabled) return limitedLocal(ip, now) ? 'ip' : null;
  const m = Math.floor(now / 60000), d = Math.floor(now / 86400000), k = 'sophr:cg:';
  try {
    const r = await KV.pipeline([['INCR', `${k}ip:${ip}:${m}`], ['EXPIRE', `${k}ip:${ip}:${m}`, 120], ['INCR', `${k}ipd:${ip}:${d}`], ['EXPIRE', `${k}ipd:${ip}:${d}`, 90000],
      ['INCR', `${k}all:${m}`], ['EXPIRE', `${k}all:${m}`, 120], ['INCR', `${k}alld:${d}`], ['EXPIRE', `${k}alld:${d}`, 90000]]);
    if (r[0] > IP_MIN || r[2] > IP_DAY) return 'ip';
    if (r[4] > ALL_MIN || r[6] > ALL_DAY) return 'all';
    return null;
  } catch (e) { return limitedLocal(ip, now) ? 'ip' : null; }   // store down: fall back, do not take the extension down with it
}
// snap time parameters to the whole minute so the edge cache can answer repeat requests. from and to both round
// down: a window keeps its width (never past Coingecko's 30-day limit) and never reaches into the future
const down = (v) => Math.floor(v / 60) * 60, up = (v) => Math.ceil(v / 60) * 60;
const SNAP = { to: down, from: down, before_timestamp: up };

module.exports = async (req, res) => {
  const send = (code, body, extra = {}) => { res.statusCode = code; for (const [k, v] of Object.entries({ 'content-type': 'application/json', ...extra })) res.setHeader(k, v); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (req.method !== 'GET') return send(405, { error: 'GET only' });
  const url = new URL(req.url, 'http://x');
  const path = String(url.searchParams.get('path') || '').replace(/^\/+/, '');
  const route = ROUTES.find((r) => r.re.test(path));
  if (!route) return send(404, { error: 'Not an allowed endpoint' });
  const qs = new URLSearchParams();
  for (const [k, v] of url.searchParams) {
    if (k === 'path') continue;
    if (!route.params.includes(k) || !PARAMS[k].test(v) || qs.has(k)) return send(400, { error: 'Parameter not allowed' });
    qs.append(k, SNAP[k] ? String(SNAP[k](+v)) : v);
  }
  qs.sort();
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return send(503, { error: 'Proxy not configured' });
  const lim = await limited(clientOf(req));
  if (lim) return send(429, { error: lim === 'all' ? 'Sophr server is busy' : 'Too many requests' }, { 'retry-after': lim === 'all' ? '60' : '20', 'cache-control': 'no-store' });
  try {
    const r = await fetch(UPSTREAM + path + (qs.toString() ? '?' + qs : ''), { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    const cache = r.ok ? `public, s-maxage=${route.ttl}, stale-while-revalidate=${route.ttl}` : 'no-store';
    return send(r.status, body, { 'cache-control': cache });
  } catch (e) {
    return send(502, { error: 'Upstream unreachable' });
  }
};
