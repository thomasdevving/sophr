/* Sophr proxy for the Coingecko Pro on-chain API.
 * The key lives only in the Vercel environment (COINGECKO_API_KEY); the extension never sees it.
 * Only the read-only endpoints Sophr uses are forwarded, with a fixed set of query parameters.
 * Requests are rate-limited per IP (best effort, per instance). Nothing about the request is logged.
 */
const UPSTREAM = 'https://pro-api.coingecko.com/api/v3/';
const A = '[1-9A-HJ-NP-Za-km-z]{32,44}';
const ROUTES = [
  { re: new RegExp(`^onchain/networks/solana/wallets/${A}/trades$`), ttl: 15 },
  { re: new RegExp(`^onchain/wallets/${A}/pnl$`), ttl: 120 },
  { re: new RegExp(`^onchain/networks/solana/tokens/${A}/pools$`), ttl: 15 },
  { re: new RegExp(`^onchain/networks/solana/tokens/${A}$`), ttl: 86400 },
  { re: new RegExp(`^onchain/simple/networks/solana/token_price/${A}(,${A}){0,29}$`), ttl: 15 },
  { re: new RegExp(`^onchain/networks/solana/pools/${A}$`), ttl: 86400 },
  { re: new RegExp(`^onchain/networks/solana/pools/${A}/ohlcv/hour$`), ttl: 300 },
];
// allowed query parameters and their shape (Coingecko's pagination cursor is an opaque token of a few hundred chars)
const PARAMS = { from: /^\d{1,13}$/, to: /^\d{1,13}$/, per_page: /^\d{1,3}$/, page: /^\d{1,3}$/, networks: /^solana$/, cursor: /^[A-Za-z0-9_\-+/=.:%]{1,2048}$/,
  aggregate: /^(1|4|12)$/, before_timestamp: /^\d{1,13}$/, limit: /^\d{1,4}$/, currency: /^(usd|token)$/ };
const LIMIT = 120, WINDOW = 60000;   // requests per IP per minute
const hits = new Map();

function limited(ip, now = Date.now()) {
  const h = hits.get(ip);
  if (!h || now - h.start > WINDOW) { hits.set(ip, { start: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > LIMIT;
}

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
    if (!Object.hasOwn(PARAMS, k) || !PARAMS[k].test(v)) return send(400, { error: 'Parameter not allowed' });
    qs.append(k, v);
  }
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return send(503, { error: 'Proxy not configured' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return send(429, { error: 'Too many requests' }, { 'retry-after': '20' });
  try {
    const r = await fetch(UPSTREAM + path + (qs.toString() ? '?' + qs : ''), { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' } });
    const body = await r.text();
    const cache = r.ok ? `public, s-maxage=${route.ttl}, stale-while-revalidate=${route.ttl}` : 'no-store';
    return send(r.status, body, { 'cache-control': cache });
  } catch (e) {
    return send(502, { error: 'Upstream unreachable' });
  }
};
