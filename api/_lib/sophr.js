/* Server side of Sophr for the Telegram bot: the same core, signals and research numbers as the extension
 * (extension/src/core.js, mind.js, ui/stats.js, ui/habits.js), with a Coingecko client that holds the key.
 * Files under api/_lib are not served as functions.
 */
const C = require('../../extension/src/core.js');
const Mind = require('../../extension/src/mind.js');
const B = require('./budget.js');
require('../../extension/ui/stats.js');
require('../../extension/ui/habits.js');
const S = globalThis.SOPHR_STATS, HB = globalThis.SOPHR_HABITS;

const BASE = 'https://pro-api.coingecko.com/api/v3';
const DAY = 86400000, HISTORY_DAYS = 90;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a deadline for the whole request (the function has maxDuration): calls past it fail fast instead of being killed
let deadline = Infinity;
const setDeadline = (ms) => { deadline = Date.now() + ms; };
class OutOfTime extends Error {}

async function cg(path, params = {}) {
  if (await B.take()) throw new OutOfTime('Sophr is busy');   // the shared budget that protects the key's quota
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error('COINGECKO_API_KEY is not set');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null));
  const url = `${BASE}${path}${qs.toString() ? '?' + qs : ''}`;
  for (let i = 0; i < 4; i++) {
    const left = deadline - Date.now();
    if (left < 500) throw new OutOfTime('out of time');
    const r = await fetch(url, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(Math.min(10000, left)) });
    if (r.status === 429) { if (deadline - Date.now() < 2000 * (i + 1) + 500) throw new OutOfTime('rate limited'); await sleep(2000 * (i + 1)); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Coingecko ${r.status}`);
    return r.json();
  }
  throw new Error('Coingecko busy');
}

/** The wallet's trades of the last 90 days (30-day windows, cursor pages of 300). */
async function walletTrades(wallet, now = Date.now()) {
  const out = [], to = now - 5000, from = now - HISTORY_DAYS * DAY;
  for (let start = from; start < to; start += 30 * DAY) {
    const end = Math.min(start + 30 * DAY, to);
    let cursor;
    for (let page = 0; page < 10; page++) {
      const j = await cg(`/onchain/networks/solana/wallets/${wallet}/trades`, { from: Math.floor(start / 1000), to: Math.floor(end / 1000), per_page: 300, cursor });
      for (const x of (j && j.data) || []) out.push(x.attributes);
      cursor = j && j.meta && j.meta.next_cursor;
      if (!cursor) break;
    }
  }
  return out;
}

/** Price and 24 h volume of the token's top pool where it is the base token, or null when it has no pool. */
async function market(mint) {
  const j = await cg(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 });
  for (const p of (j && j.data) || []) {
    const base = p.relationships && p.relationships.base_token && p.relationships.base_token.data;
    if (base && base.id === 'solana_' + mint) return { price: parseFloat(p.attributes.base_token_price_usd), vol24: parseFloat(p.attributes.volume_usd && p.attributes.volume_usd.h24) };
  }
  return null;
}
/** A pasted address can be a token or a pool (Dexscreener, Photon and Axiom links carry the pool): return the token. */
async function resolveMint(addr) {
  const mk = await market(addr);
  if (mk) return { mint: addr, mk };
  const j = await cg(`/onchain/networks/solana/pools/${addr}`);
  const id = j && j.data && j.data.relationships && j.data.relationships.base_token && j.data.relationships.base_token.data && j.data.relationships.base_token.data.id;
  if (!id) return null;
  const mint = id.replace(/^solana_/, '');
  return { mint, mk: await market(mint) };
}
async function symbol(mint) {
  try { const j = await cg(`/onchain/networks/solana/tokens/${mint}`); return (j && j.data.attributes.symbol) || mint.slice(0, 4) + '…'; } catch (e) { return mint.slice(0, 4) + '…'; }
}
async function prices(mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 30) {
    const part = mints.slice(i, i + 30);
    const j = await cg(`/onchain/simple/networks/solana/token_price/${part.join(',')}`);
    const p = (j && j.data && j.data.attributes && j.data.attributes.token_prices) || {};
    for (const m of part) { const v = parseFloat(p[m]); if (Number.isFinite(v)) out[m] = v; }
  }
  return out;
}

/** Everything Sophr knows about a wallet from its trades. */
async function load(wallet) {
  const trades = C.normalizeTrades(await walletTrades(wallet), []);
  const rp = C.replay(trades, null, { eligibleOnly: false });
  return { wallet, trades, rp, held: C.heldMints(trades), profile: Mind.profile(trades, rp), mirror: Mind.mirror(trades, rp) };
}

/** The pre-trade check for one token, as the extension does before you sign. */
async function checkToken(w, addr) {
  const r = await resolveMint(addr);
  if (!r) return { found: false };
  const { mint, mk } = r;
  const sym = await symbol(mint);
  const out = { found: true, mint, symbol: sym, holding: w.held.has(mint) };
  if (out.holding && mk && mk.price > 0) {
    const v = C.checkBuy(w.trades, mint, mk.price, Date.now(), mk.vol24);
    Object.assign(out, { rel: v.rel, flagged: v.flagged, level: v.level, population: S.dose[v.rel > 2 ? 2 : v.rel > 1.5 ? 1 : 0], band: Mind.profile(w.trades, w.rp, Date.now(), v.rel).chase.band });
  }
  out.signals = Mind.pending(w.trades, mint).map((f) => ({ ...f, holdout: HB.signals[f.id] && HB.signals[f.id].holdout }));
  return out;
}

/** Holdings where buying more now would be chasing (above 1.1x the first entry), worst first. */
async function chasing(w, max = 5) {
  const mints = [...w.held];
  if (!mints.length) return [];
  const px = await prices(mints.slice(0, 60));
  const rows = [];
  for (const m of mints) {
    if (!(px[m] > 0)) continue;
    const v = C.checkBuy(w.trades, m, px[m], Date.now(), NaN);
    if (v.flagged) rows.push({ mint: m, rel: v.rel, level: v.level });
  }
  rows.sort((a, b) => b.rel - a.rel);
  for (const r of rows.slice(0, max)) r.symbol = await symbol(r.mint);
  return rows.slice(0, max);
}

module.exports = { C, Mind, S, HB, B58, cg, setDeadline, OutOfTime, walletTrades, market, resolveMint, symbol, prices, load, checkToken, chasing };
