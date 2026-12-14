/* Server side of Sophr for the Telegram bot: the same core, signals and research numbers as the extension
 * (extension/src/core.js, mind.js, ui/stats.js, ui/habits.js), with a Coingecko client that holds the key.
 * Files under api/_lib are not served as functions.
 */
const C = require('../../extension/src/core.js');
const Mind = require('../../extension/src/mind.js');
const B = require('./budget.js');
const KV = require('./kv.js');
const zlib = require('zlib');
const { AsyncLocalStorage } = require('async_hooks');
require('../../extension/src/cg.js');
const CGX = globalThis.SophrCG;
require('../../extension/ui/stats.js');
require('../../extension/ui/habits.js');
const S = globalThis.SOPHR_STATS, HB = globalThis.SOPHR_HABITS;

const BASE = 'https://pro-api.coingecko.com/api/v3';
const DAY = 86400000, HISTORY_DAYS = 90;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each request runs in its own context (T.run): its deadline (the function has a maxDuration, so calls past it fail
// fast instead of being killed), its budget channel and its client. Kept per request, not per instance: a warm
// instance serves many requests, and with concurrent requests a shared deadline would be another request's.
const ctx = new AsyncLocalStorage();
const NONE = { deadline: Infinity, channel: 'bot', client: null, meter: null };
const here = () => ctx.getStore() || NONE;
/** Runs fn with its own deadline (ms from now), budget channel ('bot', 'watch', 'blink') and client (chat id, wallet or
 * IP). `meter` ({ n }) counts the Coingecko calls made, so the watcher can stop at its per-run budget. */
function run({ ms = 20000, channel = 'bot', client = null, meter = null } = {}, fn) {
  return ctx.run({ deadline: Date.now() + ms, channel, client: client == null ? null : B.hid(channel + '|' + client), meter }, fn);
}
/** Moves the current request's deadline (no effect outside run()). */
const setDeadline = (ms) => { const c = ctx.getStore(); if (c) c.deadline = Date.now() + ms; };
class OutOfTime extends Error {}
/** This chat, wallet or IP used its share of checks for now. */
class Limited extends Error { constructor(day) { super(day ? 'daily limit' : 'minute limit'); this.day = day; } }

async function cg(path, params = {}) {
  const c = here();
  const b = await B.take(c.client, Date.now(), c.channel);
  if (b === 'client' || b === 'clientday') throw new Limited(b === 'clientday');
  if (b) throw new OutOfTime('Sophr is busy');   // the shared budget that protects the key's quota
  if (c.meter) c.meter.n++;
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error('COINGECKO_API_KEY is not set');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null));
  const url = `${BASE}${path}${qs.toString() ? '?' + qs : ''}`;
  for (let i = 0; i < 4; i++) {
    const left = c.deadline - Date.now();
    if (left < 500) throw new OutOfTime('out of time');
    const r = await fetch(url, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(Math.min(10000, left)) });
    if (r.status === 429) { if (c.deadline - Date.now() < 2000 * (i + 1) + 500) throw new OutOfTime('rate limited'); await sleep(2000 * (i + 1)); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Coingecko ${r.status}`);
    return r.json();
  }
  throw new Error('Coingecko busy');
}

/** The wallet's trades between two times: the extension's own fetcher (extension/src/cg.js), so the bot, the Blink
 * and the extension see the same trades (10-day windows, the same page limit, duplicates at window edges removed). */
const walletTrades = (wallet, from = Date.now() - HISTORY_DAYS * DAY, to = Date.now()) => CGX.tradesWith(cg, wallet, from, to);

// The wallet's history, cached like the extension does: in memory and in the store (gzipped), topped up with only
// the trades since the last look. A check reuses a history up to a minute old; the watcher tops it up every run.
const SLIM = ['block_timestamp', 'kind', 'from_token_address', 'to_token_address', 'from_token_amount', 'to_token_amount',
  'price_from_in_usd', 'price_to_in_usd', 'volume_in_usd', 'is_anomalous', 'tx_hash', 'pool_address'];
const slim = (t) => Object.fromEntries(SLIM.map((k) => [k, t[k]]));
const tkey = (t) => `${t.tx_hash}|${t.kind}|${t.from_token_address}|${t.to_token_address}`;
const memHist = new Map(), HIST_TTL = 3 * 86400;
async function readHist(wallet) {
  if (memHist.has(wallet)) return memHist.get(wallet);
  if (!KV.enabled) return null;
  try {
    const [v, to] = await KV.pipeline([['GET', 'sophr:h:' + wallet], ['GET', 'sophr:hto:' + wallet]]);
    if (!v) return null;
    const h = JSON.parse(zlib.gunzipSync(Buffer.from(v, 'base64')));
    if (Number(to) > h.fetchedTo) h.fetchedTo = h.checkedAt = Number(to);
    return h;
  } catch (e) { return null; }
}
async function history(wallet, maxAge = 60000) {
  const now = Date.now();
  let h = await readHist(wallet);
  if (h && now - h.checkedAt < maxAge) return h;
  let changed = true;
  if (!h || now - h.fetchedTo > 25 * DAY) h = { trades: (await walletTrades(wallet, now - HISTORY_DAYS * DAY, now)).map(slim) };
  else {
    const seen = new Set(h.trades.map(tkey)), cutoff = now - HISTORY_DAYS * DAY;
    const add = (await walletTrades(wallet, h.fetchedTo - 10 * 60000, now)).map(slim).filter((t) => !seen.has(tkey(t)));
    changed = add.length > 0;
    h = { trades: add.concat(h.trades).filter((t) => Date.parse(t.block_timestamp) >= cutoff) };
  }
  h.fetchedTo = h.checkedAt = now;
  memHist.delete(wallet); memHist.set(wallet, h);
  if (memHist.size > 100) memHist.delete(memHist.keys().next().value);
  if (KV.enabled) {
    // the full history only when it changed; otherwise just when it was checked
    const cmds = [['SET', 'sophr:hto:' + wallet, String(now), 'EX', HIST_TTL]];
    if (changed) cmds.push(['SET', 'sophr:h:' + wallet, zlib.gzipSync(JSON.stringify(h)).toString('base64'), 'EX', HIST_TTL]);
    await KV.pipeline(cmds).catch(() => {});
  }
  return h;
}

// small lookups that rarely change: a token's symbol, and which token a pool trades (memory, then the store)
const memLook = new Map();
async function cached(key, ttl, make) {
  if (memLook.has(key)) return memLook.get(key);
  let v = null;
  if (KV.enabled) v = await KV.cmd('GET', key).catch(() => null);
  if (v == null) { v = await make(); if (v != null && KV.enabled) await KV.cmd('SET', key, v, 'EX', ttl).catch(() => {}); }
  if (v != null) { memLook.set(key, v); if (memLook.size > 5000) memLook.clear(); }
  return v;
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
  const known = memLook.get('sophr:pool:' + addr) || (KV.enabled ? await KV.cmd('GET', 'sophr:pool:' + addr).catch(() => null) : null);
  if (known) { memLook.set('sophr:pool:' + addr, known); return { mint: known, mk: await market(known) }; }
  const mk = await market(addr);
  if (mk) return { mint: addr, mk };
  const j = await cg(`/onchain/networks/solana/pools/${addr}`);
  const id = j && j.data && j.data.relationships && j.data.relationships.base_token && j.data.relationships.base_token.data && j.data.relationships.base_token.data.id;
  if (!id) return null;
  const mint = id.replace(/^solana_/, '');
  memLook.set('sophr:pool:' + addr, mint);
  if (KV.enabled) await KV.cmd('SET', 'sophr:pool:' + addr, mint, 'EX', 30 * 86400).catch(() => {});
  return { mint, mk: await market(mint) };
}
async function symbol(mint) {
  try {
    return (await cached('sophr:sym:' + mint, 7 * 86400, async () => { const j = await cg(`/onchain/networks/solana/tokens/${mint}`); return (j && j.data.attributes.symbol) || null; })) || mint.slice(0, 4) + '…';
  } catch (e) { return mint.slice(0, 4) + '…'; }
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

/** Everything Sophr knows about a wallet from its trades. `pos` is the position view: like the extension, a sale
 * Coingecko could not price still sold the units, so it ends a holding and the next buy starts a new one (its
 * proceeds stay out of every return: the core's replay skips them). Holdings, entries and chase flags use `pos`. */
async function load(wallet, maxAge) {
  const h = await history(wallet, maxAge);
  const trades = C.normalizeTrades(h.trades, []);
  const rp = C.replay(trades, null, { eligibleOnly: false });
  const pos = C.normalizeTrades(h.trades, [], { keepUnpricedSells: true });
  return { wallet, trades, rp, pos, posRp: C.replay(pos, null, { eligibleOnly: false }), held: C.heldMints(pos), profile: Mind.profile(trades, rp), mirror: Mind.mirror(trades, rp) };
}

/** The pre-trade check for one token, as the extension does before you sign. */
async function checkToken(w, addr) {
  const r = await resolveMint(addr);
  if (!r) return { found: false };
  const { mint, mk } = r;
  const sym = await symbol(mint);
  const out = { found: true, mint, symbol: sym, holding: w.held.has(mint) };
  if (out.holding) {
    let price = mk && mk.price > 0 ? mk.price : NaN;
    // no pool price: try the simple price endpoint; a price that cannot be had is "unknown", never "not chasing"
    if (!(price > 0)) { try { price = (await prices([mint]))[mint]; } catch (e) { price = NaN; } }
    if (price > 0) {
      const v = C.checkBuy(w.pos || w.trades, mint, price, Date.now(), mk ? mk.vol24 : NaN);
      Object.assign(out, { rel: v.rel, flagged: v.flagged, level: v.level, population: S.dose[v.rel > 2 ? 2 : v.rel > 1.5 ? 1 : 0], band: Mind.profile(w.trades, w.rp, Date.now(), v.rel).chase.band });
    } else out.priceUnknown = true;
  }
  out.signals = Mind.pending(w.trades, mint);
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
    const v = C.checkBuy(w.pos || w.trades, m, px[m], Date.now(), NaN);
    if (v.flagged) rows.push({ mint: m, rel: v.rel, level: v.level });
  }
  rows.sort((a, b) => b.rel - a.rel);
  for (const r of rows.slice(0, max)) r.symbol = await symbol(r.mint);
  return rows.slice(0, max);
}

module.exports = { C, Mind, S, HB, B58, cg, run, setDeadline, OutOfTime, Limited, walletTrades, history, market, resolveMint, symbol, prices, load, checkToken, chasing };
