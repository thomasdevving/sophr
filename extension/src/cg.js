/* Coingecko Pro client used by the background worker and the replay page.
 * By default requests go through the Sophr proxy (site/api/cg.js on Vercel), which holds the key server-side
 * and only forwards the few read-only endpoints Sophr needs. A user who adds their own key in settings
 * talks to pro-api.coingecko.com directly. No key is ever bundled with the extension.
 */
(function (root) {
  'use strict';
  const BASE = 'https://pro-api.coingecko.com/api/v3';
  const PROXY = 'https://sophr.vercel.app/api/cg';
  const DAY = 86400000;

  // an own key that Coingecko refused (typo, expired, out of credits) is set aside, so Sophr keeps guarding
  // through its own server instead of failing every check; settings shows why
  let badKey = null;
  async function ownKey() {
    const { cgKey } = await chrome.storage.local.get('cgKey');
    return cgKey && cgKey !== badKey ? cgKey : null;
  }

  async function get(path, params = {}, { direct = false } = {}) {
    const key = direct ? (await chrome.storage.local.get('cgKey')).cgKey || null : await ownKey();
    if (direct && !key) throw new Error('No own Coingecko key set.');
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null));
    const url = `${key ? BASE : PROXY}${path}${qs.toString() ? '?' + qs : ''}`;
    const headers = key ? { 'x-cg-pro-api-key': key, accept: 'application/json' } : { accept: 'application/json' };
    for (let attempt = 0; attempt < 5; attempt++) {
      let r;
      try { r = await fetch(url, { headers, signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined }); }
      catch (e) { await sleep(1500 * (attempt + 1)); continue; }
      if (key && !direct && (r.status === 401 || r.status === 403)) {
        badKey = key;
        try { await chrome.storage.local.set({ cgKeyError: `Coingecko refused your key (${r.status}). Sophr uses its own server until you replace it.` }); } catch (e) { /* page without storage */ }
        return get(path, params);
      }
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
  // from and to both round down to the minute: a 30-day window keeps its width and never reaches into the future
  const minDown = (ms) => Math.floor(ms / 60000) * 60, minUp = (ms) => Math.ceil(ms / 60000) * 60;
  const redact = (p) => p.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '…');

  /** Wallet trades between fromMs and toMs. Returns API attributes, oldest window first, newest first inside one.
   * Pages follow a cursor, so one window is fetched page after page; the range is therefore cut into 10-day windows
   * that are fetched side by side (at most 6 at a time). A 90-day history takes about as long as its busiest 10 days. */
  async function walletTrades(wallet, fromMs, toMs = Date.now(), maxPagesPerWindow = 25) {
    toMs = Math.min(toMs, Date.now() - 5000);   // 'to' may not be in the future
    const wins = [];
    for (let start = fromMs; start < toMs; start += WINDOW) wins.push([start, Math.min(start + WINDOW, toMs)]);
    const one = async ([start, end]) => {
      const part = [];
      let cursor;
      for (let page = 0; page < maxPagesPerWindow; page++) {
        const j = await get(`/onchain/networks/solana/wallets/${wallet}/trades`, { from: minDown(start), to: minDown(end), per_page: 300, cursor });
        for (const x of j.data || []) part.push(x.attributes);
        cursor = j.meta && j.meta.next_cursor;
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
    return out;
  }
  const WINDOW = 10 * DAY;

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

  const api = { get, walletTrades, walletPnl, tokenPrice, tokenPrices, ohlcvHour, poolBaseToken, DAY };
  root.SophrCG = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
