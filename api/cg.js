/* Sophr proxy for the Coingecko Pro on-chain API.
 * The key lives only in the Vercel environment (COINGECKO_API_KEY); the extension never sees it.
 * Only the read-only endpoints Sophr uses are forwarded, with a fixed set of query parameters.
 * Requests are rate-limited per IP (IPv6 per /48, per minute and per day) and against a global per-minute and per-day budget: always per
 * instance, and across instances in the shared store when there is one (Upstash). Other websites are refused. Nothing about the request is logged.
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
// budgets for calls that reach Coingecko (edge-cache hits never get here): per IP, and the global one shared
// with the bot that protects the key's quota (api/_lib/budget.js)
const B = require('./_lib/budget.js');
const hits = new Map();

/** IPv6 written out in full (eight groups of four), so its first groups can be compared. */
function expand6(ip) {
  const [h, t = ''] = ip.split('::'), a = h ? h.split(':') : [], b = ip.includes('::') && t ? t.split(':') : [];
  const g = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return g.map((x) => x.padStart(4, '0').toLowerCase());
}
/** The client: IPv4 as is, IPv6 by its /48 (a user can get a whole /48, so rotating inside it does not help). The id
 * is keyed with a server secret and the day (budget.js hid), so the counters never hold an address or a plain hash of one. */
function clientOf(req) {
  const ip = String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0]).trim() || 'unknown';
  const id = ip.includes(':') ? expand6(ip.replace(/%.*$/, '')).slice(0, 3).join(':') + '::/48' : ip;
  return B.hid('ip|' + id);
}
/** Per IP per minute and per UTC day on this instance; a quick first stop before the shared counters. */
function limitedLocal(ip, now) {
  const d = Math.floor(now / 86400000);
  let h = hits.get(ip);
  if (!h || h.d !== d) { if (!h && hits.size > 20000) hits.clear(); h = { start: now, n: 0, d, nd: 0 }; hits.set(ip, h); }
  if (now - h.start > 60000) { h.start = now; h.n = 0; }
  h.n++; h.nd++;
  return h.nd > B.IP_DAY ? 'ipday' : h.n > B.IP_MIN ? 'ip' : null;
}
const NAMES = { client: 'ip', clientday: 'ipday', channel: 'all', all: 'all' };
async function limited(ip, now = Date.now()) { return limitedLocal(ip, now) || NAMES[await B.take(ip, now, 'proxy')] || null; }
// browsers send an Origin: requests from other websites are refused before they cost anything (the extension's
// own requests carry chrome-extension://<id>; scripts without a browser are held by the limits above)
const ORIGIN_OK = (o) => !o || /^chrome-extension:\/\/[a-p]{32}$/.test(o) || o === 'https://sophr.vercel.app';
// snap time parameters to the whole minute so the edge cache can answer repeat requests. from and to both round
// down: a window keeps its width (never past Coingecko's 30-day limit) and never reaches into the future.
// A 'to' within the last 2 minutes stays exact (the newest trades decide a check), and is cached for 5 s only.
const RECENT_S = 120;
const isRecent = (v) => v >= Date.now() / 1000 - RECENT_S;
const down = (v) => Math.floor(v / 60) * 60, up = (v) => Math.ceil(v / 60) * 60;
const SNAP = { to: (v) => (isRecent(v) ? v : down(v)), from: down, before_timestamp: up };

module.exports = async (req, res) => {
  const send = (code, body, extra = {}) => { res.statusCode = code; for (const [k, v] of Object.entries({ 'content-type': 'application/json', ...extra })) res.setHeader(k, v); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (req.method !== 'GET') return send(405, { error: 'GET only' });
  if (!ORIGIN_OK(req.headers.origin)) return send(403, { error: 'Not allowed from this site' }, { 'cache-control': 'no-store' });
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
  if (lim) {
    const toMidnight = String(Math.ceil((86400000 - (Date.now() % 86400000)) / 1000));
    const [error, after] = lim === 'all' ? ['Sophr server is busy', '60'] : lim === 'ipday' ? ['Daily limit reached for this connection', toMidnight] : ['Too many requests', '20'];
    return send(429, { error }, { 'retry-after': after, 'cache-control': 'no-store' });
  }
  try {
    const r = await fetch(UPSTREAM + path + (qs.toString() ? '?' + qs : ''), { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    const ttl = qs.has('to') && isRecent(+qs.get('to')) ? 5 : route.ttl;
    const cache = r.ok ? `public, s-maxage=${ttl}, stale-while-revalidate=${ttl}` : 'no-store';
    return send(r.status, body, { 'cache-control': cache });
  } catch (e) {
    return send(502, { error: 'Upstream unreachable' });
  }
};
