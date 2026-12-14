/* Coingecko on-chain client used by the background worker and the replay page. Every request goes through the
 * Sophr proxy (api/cg.js on Vercel), which holds the key server-side and forwards only the few read-only endpoints
 * Sophr needs. The extension never holds or sends an API key.
 */
(function (root) {
  'use strict';
  const PROXY = 'https://sophr.vercel.app/api/cg';
  const DAY = 86400000;

  async function get(path, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null));
    const url = `${PROXY}${path}${qs.toString() ? '?' + qs : ''}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      let r;
      try { r = await fetch(url, { headers: { accept: 'application/json' }, signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined }); }
      catch (e) { await sleep(1500 * (attempt + 1)); continue; }
      if (r.status === 429) { const ra = +r.headers.get('retry-after'); await sleep(Math.min(8000, (ra > 0 ? ra * 1000 : 3000) + Math.random() * 1000)); continue; }
      if (!r.ok) {
        let detail = '';
        try { const j = await r.json(); detail = (j.status && j.status.error_message) || j.error || ''; } catch (e) { /* no body */ }
        throw new Error(`Coingecko ${r.status} on ${redact(path)}${detail ? ': ' + detail : ''}`);
      }
      return r.json();
    }
    throw new Error(`Coingecko unreachable (${redact(path)})`);
  }
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  // the API wants UNIX seconds; whole minutes, so repeat requests share one URL and the Sophr proxy's edge cache can answer them
  // from and to both round down to the minute: a 30-day window keeps its width and never reaches into the future.
  // The newest window is the exception: its end is the exact second, so a buy from a few seconds ago is in the check.
  const minDown = (ms) => Math.floor(ms / 60000) * 60, minUp = (ms) => Math.ceil(ms / 60000) * 60;
  const RECENT = 120000;   // a window ending less than 2 minutes ago asks up to the second
  const redact = (p) => p.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '…');

  /** Wallet trades between fromMs and toMs. Returns API attributes, oldest window first, newest first inside one.
   * Pages follow a cursor, so one window is fetched page after page; the range is therefore cut into 10-day windows
   * that are fetched side by side (at most 6 at a time). A 90-day history takes about as long as its busiest 10 days.
   * `getter(path, params)` makes the call: the proxy here, Coingecko itself on the server (api/_lib/sophr.js uses
   * this same function, so the extension, the bot and the Blink see the same trades). */
  async function tradesWith(getter, wallet, fromMs, toMs = Date.now(), maxPagesPerWindow = 25) {
    const now = Date.now();
    toMs = Math.min(toMs, now - 2000);   // 'to' may not be in the future
    const endOf = (end) => (end >= now - RECENT ? Math.floor(end / 1000) : minDown(end));
    const wins = [];
    for (let start = fromMs; start < toMs; start += WINDOW) wins.push([start, Math.min(start + WINDOW, toMs)]);
    const one = async ([start, end]) => {
      const part = [];
      let cursor;
      for (let page = 0; page < maxPagesPerWindow; page++) {
        const j = await getter(`/onchain/networks/solana/wallets/${wallet}/trades`, { from: minDown(start), to: endOf(end), per_page: 300, cursor });
        for (const x of (j && j.data) || []) part.push(x.attributes);
        cursor = j && j.meta && j.meta.next_cursor;
        if (!cursor) break;
      }
      return part;
    };
    const parts = new Array(wins.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, wins.length) }, async () => {
      while (next < wins.length) { const i = next++; parts[i] = await one(wins[i]); }
    }));
    // a trade on the second where two windows meet comes back in both
    const seen = new Set(), out = [];
    for (const t of parts.flat()) {
      const k = `${t.tx_hash}|${t.kind}|${t.from_token_address}|${t.to_token_address}`;
      if (!seen.has(k)) { seen.add(k); out.push(t); }
    }
    // up to when these trades are complete (ms): callers keep it, so a top-up starts there and a check can tell
    // how fresh its history is. Coingecko itself may index a trade a little later.
    out.coveredTo = wins.length ? endOf(wins[wins.length - 1][1]) * 1000 : toMs;
    return out;
  }
  const WINDOW = 10 * DAY;
  const walletTrades = (wallet, fromMs, toMs, maxPages) => tradesWith(get, wallet, fromMs, toMs, maxPages);

  async function walletPnl(wallet, maxPages = 5) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const j = await get(`/onchain/wallets/${wallet}/pnl`, { networks: 'solana', per_page: 300, page });
      const ts = (j.data && j.data.attributes && j.data.attributes.token_stats) || [];
      out.push(...ts);
      if (ts.length < 300) break;
    }
    return out;
  }

  async function tokenPrice(mint) {
    const j = await get(`/onchain/simple/networks/solana/token_price/${mint}`);
    const p = j.data && j.data.attributes && j.data.attributes.token_prices;
    return p ? parseFloat(p[mint] ?? p[mint.toLowerCase()]) : NaN;
  }

  /** Pool -> base token (used on sites whose URL carries a pair address, e.g. Axiom). */
  async function poolBaseToken(pool) {
    const j = await get(`/onchain/networks/solana/pools/${pool}`);
    const rel = j.data && j.data.relationships;
    const id = rel && rel.base_token && rel.base_token.data && rel.base_token.data.id;  // "solana_<mint>"
    return id ? id.replace(/^solana_/, '') : null;
  }

  /** Current USD prices for many tokens (30 per call). Returns { mint: price }. */
  async function tokenPrices(mints) {
    const out = {};
    for (let i = 0; i < mints.length; i += 30) {
      const part = mints.slice(i, i + 30);
      const j = await get(`/onchain/simple/networks/solana/token_price/${part.join(',')}`);
      const p = (j.data && j.data.attributes && j.data.attributes.token_prices) || {};
      for (const m of part) { const v = parseFloat(p[m] ?? p[m.toLowerCase()]); if (Number.isFinite(v)) out[m] = v; }
    }
    return out;
  }

  /** Hourly USD candles of a pool's base token, ending before `beforeMs`. Returns ohlcv_list ([sec, o, h, l, c, v]). */
  async function ohlcvHour(pool, beforeMs, limit = 30) {
    const j = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/hour`, { aggregate: 1, before_timestamp: minUp(beforeMs), limit, currency: 'usd' });
    return (j.data && j.data.attributes && j.data.attributes.ohlcv_list) || [];
  }

  const api = { get, walletTrades, tradesWith, walletPnl, tokenPrice, tokenPrices, ohlcvHour, poolBaseToken, DAY };
  root.SophrCG = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
