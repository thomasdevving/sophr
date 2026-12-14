/* Sophr background worker: wallet history cache, pre-sign checks, the trade watcher (for trading bots and
 * platforms without a wallet popup, such as Axiom), override log and replay fetches.
 * Read-only: Sophr never signs and never holds keys. Market data comes from Coingecko, through the Sophr proxy.
 * Every warning is the user's choice: per signal off, notice or block (`guards`, see src/mind.js).
 */
importScripts('src/core.js', 'src/mind.js', 'src/cg.js', 'src/log.js', 'ui/stats.js', 'ui/habits.js');
const C = self.SophrCore, CG = self.SophrCG, S = self.SOPHR_STATS, Mind = self.SophrMind, HB = self.SOPHR_HABITS, L = self.SophrLog;
const NOTICE_GAP = 30 * 60000;   // the same notice at most once per 30 minutes
const DAY = 86400000, HISTORY_DAYS = 90, FRESH_MS = 20000;
const mem = { hist: new Map(), histP: new Map(), symbols: new Map(), market: new Map(), pools: new Map(), warm: new Map() };
const MARKET_MS = 15000, WARM_MS = 15000;   // a price is reused for 15 s; one warm-up per mint set per 15 s

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const isAddr = (x) => typeof x === 'string' && B58.test(x);
const addrs = (xs) => (Array.isArray(xs) ? xs.filter(isAddr).slice(0, 64) : []);
/** History for the "do you still hold it?" question: also counts sales Coingecko could not price. */
const heldView = (h) => C.normalizeTrades(h.trades, [], { keepUnpricedSells: true });

const store = {
  get: async (k, d) => ((await chrome.storage.local.get(k))[k] ?? d),
  set: (k, v) => chrome.storage.local.set({ [k]: v }),
};
const SLIM = ['block_timestamp', 'kind', 'from_token_address', 'to_token_address', 'from_token_amount', 'to_token_amount',
  'price_from_in_usd', 'price_to_in_usd', 'volume_in_usd', 'is_anomalous', 'tx_hash', 'pool_address'];
const slim = (t) => Object.fromEntries(SLIM.map((k) => [k, t[k]]));
const key = (t) => `${t.tx_hash}|${t.kind}|${t.from_token_address}|${t.to_token_address}`;

/** Wallet trades for the last 90 days, newest first (API order), cached and topped up incrementally. */
async function history(wallet, force = false, maxAge = FRESH_MS) {
  const k = wallet + (force ? ':force' : '');
  if (mem.histP.has(k)) return mem.histP.get(k);
  const p = (async () => loadHistory(wallet, force, maxAge, (await store.get('wallet', null)) === wallet))().finally(() => mem.histP.delete(k));
  mem.histP.set(k, p);
  return p;
}
// Only the wallet in settings is kept on disk (as the privacy policy says). Another wallet that signs is checked
// from memory, and its history is gone when the browser closes.
async function loadHistory(wallet, force, maxAge, persist) {
  let h = mem.hist.get(wallet);
  if (!h && persist) {
    // the history (a few MB) is written only when it changed; when it was last topped up is a small key of its own
    const got = await chrome.storage.local.get(['hist:' + wallet, 'histTo:' + wallet]);
    h = got['hist:' + wallet] || null;
    const to = got['histTo:' + wallet];
    if (h && to > h.fetchedTo) h = { ...h, fetchedTo: to, checkedAt: to };
    if (h) mem.hist.set(wallet, h);
  }
  const now = Date.now();
  if (h && !force && now - h.checkedAt < maxAge) return h;
  let changed = true;
  if (!h || now - h.fetchedTo > 25 * DAY) {
    const got = await CG.walletTrades(wallet, now - HISTORY_DAYS * DAY, now);
    h = { trades: got.map(slim), fetchedTo: got.coveredTo || now, checkedAt: now };
  } else {
    const got = await CG.walletTrades(wallet, h.fetchedTo - 10 * 60000, now), fresh = got.map(slim);
    const seen = new Set(h.trades.map(key));
    const add = fresh.filter((t) => !seen.has(key(t)));
    const cutoff = now - HISTORY_DAYS * DAY;
    changed = add.length > 0 || h.trades.some((t) => Date.parse(t.block_timestamp) < cutoff);
    h = { trades: changed ? add.concat(h.trades).filter((t) => Date.parse(t.block_timestamp) >= cutoff) : h.trades, fetchedTo: got.coveredTo || now, checkedAt: now };
  }
  mem.hist.set(wallet, h);
  if (mem.hist.size > 4) mem.hist.delete(mem.hist.keys().next().value);
  if (!persist) return h;
  if (changed) await chrome.storage.local.set({ ['hist:' + wallet]: h, ['histTo:' + wallet]: h.fetchedTo });
  else await store.set('histTo:' + wallet, h.fetchedTo);
  return h;
}

async function symbol(mint) {
  if (mem.symbols.has(mint)) return mem.symbols.get(mint);
  let s = mint.slice(0, 4) + '…';
  try { const j = await CG.get(`/onchain/networks/solana/tokens/${mint}`); s = j.data.attributes.symbol || s; } catch (e) { /* keep short mint */ }
  mem.symbols.set(mint, s);
  return s;
}

/** Current price and 24h volume of the token's top pool (falls back to the simple price endpoint). */
function market(mint) {
  const c = mem.market.get(mint);
  if (c && Date.now() - c.t < MARKET_MS) return c.p;
  const p = fetchMarket(mint);
  mem.market.set(mint, { t: Date.now(), p });
  p.then((v) => { if (!Number.isFinite(v.price)) mem.market.delete(mint); }, () => mem.market.delete(mint));
  return p;
}
async function fetchMarket(mint) {
  try {
    const j = await CG.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 });
    for (const p of j.data || []) {
      const base = p.relationships && p.relationships.base_token && p.relationships.base_token.data;
      if (base && base.id === 'solana_' + mint) {
        const price = parseFloat(p.attributes.base_token_price_usd);
        const found = { price, vol24: parseFloat(p.attributes.volume_usd && p.attributes.volume_usd.h24), pool: p.attributes.address || String(p.id || '').replace(/^solana_/, '') };
        if (price > 0) return found;
        let px = NaN;   // a pool with no usable price: the simple price endpoint may still have one
        try { px = await CG.tokenPrice(mint); } catch (e) { /* no price */ }
        return { ...found, price: px };
      }
    }
  } catch (e) { /* fall through */ }
  let price = NaN;
  try { price = await CG.tokenPrice(mint); } catch (e) { /* no price */ }
  return { price, vol24: NaN, pool: null };
}

// your thresholds (settings); every path that judges a buy loads them first, so a change counts from the next check
const knobs = async () => Mind.setThresholds(await store.get('thresholds', null));
const isChase = (l) => Mind.SIGNALS[0].test(l);   // a flagged add-on above your chase threshold
const guardModes = async () => { await knobs(); return Mind.guards(await store.get('guards', null)); };

/** Notices are rate-limited per signal; blocks always show. */
async function dueNotice(id, now = Date.now()) {
  const at = await store.get('noticeAt', {});
  if (now - (at[id] || 0) < NOTICE_GAP) return false;
  at[id] = now; await store.set('noticeAt', at);
  return true;
}

// buys Sophr let through in the last minutes, per wallet: Coingecko can take a moment to list a trade, and until then
// the history does not show that buy (a second buy right after it would look like a first one). A buy counts only once
// the wallet actually signed it: a request rejected in the wallet is no buy (the page reports SIGNED with the passId).
const RECENT_MS = 3 * 60000;
const recentPass = [];
const heldPass = new Map();   // passId -> { wallet, mints, ts }: let through, not signed (yet)
function holdPass(wallet, mints) {
  const now = Date.now(), id = 'p' + now.toString(36) + Math.random().toString(36).slice(2, 7);
  for (const [k, v] of heldPass) if (now - v.ts > 10 * 60000) heldPass.delete(k);
  heldPass.set(id, { wallet, mints, ts: now });
  return id;
}
function notePass(wallet, mints) {
  const now = Date.now();
  for (const mint of mints) if (isAddr(mint)) recentPass.unshift({ wallet, mint, ts: now });
  while (recentPass.length > 30 || (recentPass.length && now - recentPass[recentPass.length - 1].ts > RECENT_MS)) recentPass.pop();
}
const STABLE = new Set([C.SOL, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

/** Pre-sign check. wallet: the wallet that signs (that is the one checked). candidates: mints named by the page;
 * keys: static account keys of the transaction; swaps: { in, out } mints read from the swap instructions, when known. */
async function check({ wallet, candidates = [], keys = [], swaps = [], sellHint = null, side = null, deadline = Date.now() + 8000 }) {
  if (!(deadline > Date.now())) deadline = Date.now() + 8000;
  const late = () => Date.now() > deadline - 1000;
  swaps = (Array.isArray(swaps) ? swaps : []).filter((x) => x && (isAddr(x.in) || isAddr(x.out)));
  // the instructions say what is bought: a swap into SOL or a stablecoin is a sale, whatever the page or the button say
  const bought = swaps.map((x) => x.out).filter((m) => isAddr(m) && !STABLE.has(m));
  if (swaps.length && !bought.length && swaps.some((x) => STABLE.has(x.out))) return { ok: true, side: 'sell' };
  if (!bought.length && side === 'sell') return { ok: true, side: 'sell' };   // the user clicked Sell and the transaction does not say otherwise
  wallet = isAddr(wallet) ? wallet : await store.get('wallet', null);
  if (!isAddr(wallet)) return { skip: 'no-wallet' };
  candidates = addrs(candidates); keys = addrs(keys); sellHint = isAddr(sellHint) ? sellHint : null;
  const G = await guardModes();
  const h = await history(wallet);
  const trades = C.normalizeTrades(h.trades, []), tradesAll = heldView(h);
  // mints the wallet currently holds (only those can be add-ons), and every token it traded (a re-buy of one it sold)
  const held = C.heldMints(tradesAll), traded = new Set(tradesAll.map((t) => t.token));
  const rp = C.replay(trades, null, { eligibleOnly: false });
  // what this transaction buys: from the instructions when Sophr can read them, else the page's hints and the
  // transaction's accounts (a hint, not proof: those name both sides of a swap)
  const target = (bought.length ? bought : [...candidates, ...keys.filter((k) => traded.has(k))]).filter((m) => m !== sellHint && !STABLE.has(m));
  const cands = [...new Set(target)].filter((m) => held.has(m));
  let best = null;
  const picks = G.chase === 'off' ? [] : cands.slice(0, 3);
  // one price that fails does not sink the whole check
  const mks = (await Promise.allSettled(picks.map((m) => market(m)))).map((x) => (x.status === 'fulfilled' ? x.value : { price: NaN }));
  const worse = (v, b) => (v.level === 'red') !== (b.level === 'red') ? v.level === 'red' : v.rel > b.rel;   // red first, then the higher price
  const unknown = [];
  for (const [i, mint] of picks.entries()) {
    const mk = mks[i];
    if (!(mk.price > 0)) { unknown.push(mint); continue; }   // no price: Sophr cannot tell, and says so
    const v = C.checkBuy(tradesAll, mint, mk.price, Date.now(), mk.vol24);
    if (v.flagged && !(v.rel <= Mind.threshold('chase')) && (!best || worse(v, best))) best = { ...v, mint, pool: mk.pool };
  }
  // your own record per signal (closed buys), for the card, the notices and the settings page
  const prof = Mind.profile(trades, rp, Date.now(), best ? best.rel : NaN);
  const buying = target[0] || null;
  // the page gives up at its deadline and lets the buy through: then nothing here may count as shown
  if (late()) return { error: 'late' };
  const signals = [];
  for (const f of Mind.pending(trades, buying)) {
    const mode = G[f.id];
    if (mode === 'off' || (mode === 'notify' && !(await dueNotice(f.id)))) continue;
    signals.push({ ...f, mode, mine: prof[f.id] });
  }
  // what Sophr could not see: a held token without a price, or a buy from a minute ago that is not listed yet
  if (!best && G.chase !== 'off') {
    for (const mint of unknown.slice(0, 1)) {
      if (!(await dueNotice('noprice:' + mint))) continue;
      const sym = await symbol(mint);
      signals.push({ id: 'unknown', mode: 'notify', label: 'Price unknown', note: `Sophr could not get a live price for ${sym}, so it cannot tell whether this is chasing. Your call`, text: `Sophr could not get a live price for ${esc(sym)}, so it cannot tell whether this is chasing. Your call.` });
    }
    const lastBuy = (m) => { let t = 0; for (const x of trades) if (x.kind === 'buy' && x.token === m) t = x.ts; return t; };
    const missing = recentPass.find((x) => x.wallet === wallet && target.includes(x.mint) && lastBuy(x.mint) < x.ts - 30000);
    if (missing && (await dueNotice('recent:' + missing.mint))) {
      const sym = await symbol(missing.mint), min = Math.max(1, Math.round((Date.now() - missing.ts) / 60000));
      signals.push({ id: 'recent', mode: 'notify', label: 'Your last buy is not listed yet', note: `Your buy of ${sym} ${min} min ago is not in the data yet, so this check may miss it`, text: `Your buy of ${esc(sym)} ${min} min ago is not in the data yet, so this check may miss it.` });
    }
  }
  if (best) {
    best.mode = G.chase;
    if (best.mode === 'notify' && !(await dueNotice('chase:' + best.mint))) best = null;
  }
  const allowed = !best && !signals.some((x) => x.mode === 'block');
  const passId = allowed && target.length ? holdPass(wallet, [...new Set(target)].slice(0, 2)) : null;
  if (!best) return signals.length ? { flagged: false, signals, passId, logId: await logShown(null, signals, buying, trades, wallet) } : { ok: true, checked: cands.length, passId };
  best.symbol = await symbol(best.mint);
  best.population = S.dose[best.rel > 2 ? 2 : best.rel > 1.5 ? 1 : 0];
  best.stats = { pyramidMedianR: S.pyramidMedianR, otherMedianR: S.otherMedianR, dose: S.dose };
  best.overrides = overrideSummary((await store.get('overrides', [])).filter((o) => !o.wallet || o.wallet === wallet), rp.buys);
  best.profile = prof.chase;
  best.wallet = wallet;
  return { flagged: true, verdict: best, signals, logId: await logShown(best, signals, buying, trades, wallet) };
}
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- the Sophr log (chrome.storage `log`, newest first, at most 300 entries; see src/log.js)
const LOG_MAX = 300;
// every read-modify-write of the log goes through this queue, so no writer overwrites another's entry
let logQ = Promise.resolve();
function withLog(fn) {
  const run = logQ.then(async () => { const log = await store.get('log', []); const r = await fn(log); if (r && r.write) await store.set('log', log.slice(0, LOG_MAX)); return r && r.value; });
  logQ = run.catch(() => {});
  return run;
}
const addLog = (e) => withLog((log) => {
  if (log.some((x) => x.id === e.id)) return { value: e.id };
  log.unshift(e);
  return { write: true, value: e.id };
});
/** A card or notice the user saw before signing. A card waits for the user's choice (DECISION); a notice lets the buy go. */
async function logShown(best, signals, buying, trades, wallet) {
  const card = (best && best.mode === 'block') || signals.some((x) => x.mode === 'block');
  const mint = best ? best.mint : buying;
  let price = best ? best.priceNow : NaN, pool = best ? best.pool : null;
  if (!best && mint) {   // a price for the counterfactual, but never at the cost of a slow card
    try { const mk = await Promise.race([market(mint), new Promise((_, no) => setTimeout(no, 1500))]); price = mk.price; pool = mk.pool; } catch (e) { /* no price: no counterfactual */ }
  }
  const items = (best ? [{ id: 'chase', mode: best.mode, level: best.level }] : []).concat(signals.map((x) => ({ id: x.id, mode: x.mode })));
  return addLog({ id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), kind: card ? 'card' : 'notice',
    mint, symbol: best ? best.symbol : mint ? await symbol(mint) : null, rel: best ? best.rel : NaN, price, pool, items,
    usual: L.usualSize(trades), decision: card ? null : 'notice', wallet, shown: false });
}
// an entry the page never confirmed (the check came too late, the tab closed) is dropped after a minute
const SHOWN_WAIT = 60000;
const visible = (e) => e.shown !== false || Date.now() - e.ts < SHOWN_WAIT;

/** The log page: every entry with its outcome, totals, and your chasing before Sophr. Candles are fetched at most
 * 12 per visit and cached once 25 h have passed, so opening the page stays cheap. */
async function buildLog() {
  const wallet = await store.get('wallet', null);
  await withLog((log) => { const n = log.length; const keep = log.filter(visible); if (keep.length === n) return null; log.splice(0, n, ...keep); return { write: true }; });
  const log = (await store.get('log', [])).filter((e) => e.shown !== false);
  const installedAt = (await store.get('installedAt', null)) || (log.length ? log[log.length - 1].ts : Date.now());
  let trades = [], rp = null, prof = null;
  await knobs();
  if (wallet) {
    try { trades = C.normalizeTrades((await history(wallet)).trades, []); rp = C.replay(trades, null, { eligibleOnly: false }); prof = Mind.profile(trades, rp, installedAt); }
    catch (e) { /* offline: show what is stored */ }
  }
  // an entry belongs to the wallet that signed it; entries from before 0.1.6 have none and count as the current one
  const mine = (e) => !e.wallet || e.wallet === wallet;
  const usual = L.usualSize(trades);
  const before = L.before(rp, installedAt);
  const mints = [...new Set(log.map((e) => e.mint).concat(before.map((b) => b.mint)).filter(Boolean))];
  let prices = {};
  try { prices = await CG.tokenPrices(mints); } catch (e) { /* keep going without current prices */ }
  const now = Date.now();
  let fetched = 0, dirty = false;
  for (const e of log) {
    if (e.decision !== 'cancel' || !e.pool || !(e.price > 0) || (e.cf && e.cf.final) || now - e.ts < L.HOUR || fetched >= 12) continue;
    try { fetched++; e.cf = L.counterfactual(e, await CG.ohlcvHour(e.pool, Math.min(now, e.ts + 26 * L.HOUR)), prices[e.mint], now); dirty = true; } catch (err) { /* try again next visit */ }
  }
  // merge the new outcomes into the log as it is now: entries and decisions written meanwhile stay
  if (dirty) {
    const cfs = new Map(log.filter((e) => e.cf).map((e) => [e.id, e.cf]));
    await withLog((cur) => { for (const e of cur) if (cfs.has(e.id) && !(e.cf && e.cf.final)) e.cf = cfs.get(e.id); return { write: true }; });
  }
  const matched = L.matchBuys(rp, log.filter(mine));
  const rows = log.map((e) => {
    const row = { ...e, priceNow: prices[e.mint], other: !mine(e) };
    if (e.decision === 'cancel') row.cf = e.cf ? { ...e.cf, rNow: e.price > 0 && prices[e.mint] ? prices[e.mint] / e.price - 1 : NaN } : { rNow: e.price > 0 && prices[e.mint] ? prices[e.mint] / e.price - 1 : NaN };
    else if (mine(e)) { const m = matched.get(e.id); row.buy = m ? L.buyResult(m.lot, prices[e.mint]) : null; if (m && !m.sure) row.unsure = true; }
    return row;
  });
  for (const b of before) b.symbol = await symbol(b.mint);
  return { wallet: !!wallet, usual, installedAt, rows, summary: L.summarize(rows.filter((r) => !r.other), usual), before, profile: prof,
    labels: Object.fromEntries(Mind.SIGNALS.map((x) => [x.id, x.label]).concat([['unknown', 'Price unknown'], ['recent', 'Last buy not listed yet']])) };
}

/** " Your past buys like this: 7/10 lost." for a notification, or "" when none closed yet. */
const mineLine = (m) => (m && m.closed ? ` Your past buys like this: ${m.lost}/${m.closed} lost.` : '');

/** Your record per signal for the settings page, from the cached history (no extra calls when it is fresh). */
async function profile() {
  const wallet = await store.get('wallet', null);
  if (!wallet) return { skip: 'no-wallet' };
  await knobs();
  const h = await history(wallet);
  const trades = C.normalizeTrades(h.trades, []);
  const prof = Mind.profile(trades, C.replay(trades, null, { eligibleOnly: false }));
  return { profile: prof, trades: h.trades.length, updated: h.fetchedTo };
}

/**
 * Warm-up: the page shows a token (or the user is active on a trading site), so fetch what the check at the
 * click will need: the wallet history, the pool's base token, and price + symbol for held candidates.
 * Same calls the check would make, made earlier; nothing new is sent.
 */
async function warm({ candidates = [], sellHint = null }) {
  const wallet = await store.get('wallet', null);
  if (!wallet) return { skip: 'no-wallet' };
  const id = wallet + '|' + candidates.join(',');
  const last = mem.warm.get(id);
  if (last && Date.now() - last < WARM_MS) return { ok: true, cached: true };
  mem.warm.set(id, Date.now());
  const h = await history(wallet, false, 10000);   // fresher than the check needs, so the click finds it cached
  const held = C.heldMints(heldView(h));
  candidates = addrs(candidates);
  const mints = candidates.filter((m) => held.has(m) && m !== sellHint).slice(0, 3);
  await Promise.all(mints.map((m) => Promise.all([market(m), symbol(m)])));
  return { ok: true, held: mints.length };
}

/** Pool -> base token, kept for the session (a pool's base token never changes). */
async function poolBase(pool) {
  if (!mem.pools.has(pool)) mem.pools.set(pool, CG.poolBaseToken(pool).catch((e) => { mem.pools.delete(pool); throw e; }));
  return mem.pools.get(pool);
}

/** How the user's earlier overrides turned out: buys of that mint within 10 minutes after the override. */
function overrideSummary(overrides, buys) {
  let n = 0, closed = 0, lost = 0, pnl = 0;
  const used = new Set();
  for (const o of [...overrides].sort((a, b) => a.ts - b.ts)) {
    if (o.signal && o.signal !== 'chase') continue;
    n++;
    // the first buy of that token from just before the choice to 10 minutes after; one buy per override
    const l = buys.find((x) => x.token === o.mint && x.ts >= o.ts - 5000 && x.ts <= o.ts + 10 * 60000 && !used.has(x.i));
    if (l) used.add(l.i);
    const done = l && l.exitTs !== null ? [l] : [];
    if (done.length) { closed++; const p = done.reduce((s, l) => s + l.realized, 0); pnl += p; if (p < 0) lost++; }
  }
  return { n, closed, lost, pnl };
}

/** Watcher: alerts on pyramid buys that already landed (works for any platform, including trading bots). */
let watching = null;
function watch() {   // one run at a time: a slow run (429s) does not overlap the next alarm
  if (!watching) watching = watchRun().finally(() => { watching = null; });
  return watching;
}
// The watcher looks every minute while you trade (a trading site was in use in the last 15 minutes), and every
// 10 minutes otherwise, so an idle browser does not spend the shared Coingecko budget once a minute.
const ACTIVE_MS = 15 * 60000, IDLE_EVERY = 10 * 60000;
// kept in session storage: it survives the worker going to sleep between alarms, not a browser restart
const session = {
  get: async (k) => { try { return await chrome.storage.session.get(k); } catch (e) { return {}; } },
  set: async (o) => { try { await chrome.storage.session.set(o); } catch (e) { /* no session storage: always active */ } },
};
async function active(now = Date.now()) {
  const { lastActive = 0, watchRanAt = 0 } = await session.get(['lastActive', 'watchRanAt']);
  return now - lastActive < ACTIVE_MS || now - watchRanAt >= IDLE_EVERY;
}
const markActive = () => session.set({ lastActive: Date.now() });
async function watchRun() {
  const wallet = await store.get('wallet', null);
  if (!isAddr(wallet)) return;
  if (!(await active())) return;
  await session.set({ watchRanAt: Date.now() });
  // while the watcher is off, its clock moves on, so turning it back on does not alert on old buys
  if (!(await store.get('watch', true))) { await store.set('watchSince', Date.now()); return; }
  const G = await guardModes();
  const since = await store.get('watchSince', Date.now());
  const h = await history(wallet, false, 30000);
  const trades = C.normalizeTrades(h.trades, []);
  const rp = C.replay(heldView(h), null, { eligibleOnly: false });
  // move the clock first: if anything below fails, the same buys do not alert again every minute
  const lastTs = rp.buys.length ? rp.buys[rp.buys.length - 1].ts : since;
  if (lastTs > since) await store.set('watchSince', lastTs);
  // a buy the user already confirmed on a Sophr card ("Buy anyway") gets no second alert
  const log = (await store.get('log', [])).filter((e) => e.shown !== false && (!e.wallet || e.wallet === wallet));
  const seenBuys = new Set([...L.matchBuys(rp, log.filter((e) => e.kind !== 'after')).values()].map((m) => m.lot.i));
  const confirmed = (l) => seenBuys.has(l.i);
  const fresh = G.chase === 'off' ? [] : rp.buys.filter((l) => isChase(l) && l.ts > since && !confirmed(l)).slice(-3);
  for (const l of fresh) {
    const sym = await symbol(l.token);
    const pop = S.dose[l.rel > 2 ? 2 : l.rel > 1.5 ? 1 : 0];
    chrome.notifications.create('tilt-' + l.ts + '-' + l.token, {
      type: 'basic', iconUrl: 'icons/128.png', contextMessage: 'Powered by Coingecko API', priority: 2,
      title: l.level === 'red' ? 'Sophr: red flag, you are chasing a winner' : 'Sophr: you just added to a winner',
      message: `$${l.usd.toFixed(2)} into ${sym} at ${Math.round((l.rel - 1) * 100)}% above your first buy. Add-ons ${pop.label} above entry lost a median ${Math.round(-pop.r * 100)}% in our holdout.`,
    });
    await addLog({ id: 'w' + l.ts.toString(36) + l.token.slice(0, 4), ts: l.ts, kind: 'after', mint: l.token, symbol: sym, rel: l.rel, buyTs: l.ts, wallet,
      items: [{ id: 'chase', mode: 'notify', level: l.level }], decision: 'landed' });
    const alerts = await store.get('alerts', []);
    alerts.unshift({ ts: l.ts, mint: l.token, symbol: sym, rel: l.rel, usd: l.usd, level: l.level, source: 'watcher', wallet });
    await store.set('alerts', alerts.slice(0, 50));
  }
  // other signals on buys that landed (sizes are known now); one notification per signal
  const seen = new Set();
  const landed = Mind.landed(trades, rp.buys, since).reverse();
  const prof = landed.length ? Mind.profile(trades, rp) : null;
  for (const f of landed) {
    if (G[f.id] === 'off' || seen.has(f.id)) continue;
    seen.add(f.id);
    if (!(await dueNotice(f.id))) continue;
    const sym = await symbol(f.token);
    await addLog({ id: 'w' + f.ts.toString(36) + f.id, ts: f.ts, kind: 'after', mint: f.token, symbol: sym, buyTs: f.ts, wallet, items: [{ id: f.id, mode: 'notify' }], decision: 'landed' });
    chrome.notifications.create('tilt-' + f.id + '-' + f.ts, {
      type: 'basic', iconUrl: 'icons/128.png', contextMessage: 'Powered by Coingecko API', priority: 1,
      title: 'Sophr: ' + f.label.toLowerCase(),
      message: `$${f.usd.toFixed(2)} into ${sym}${Number.isFinite(f.sizeX) ? `, ${f.sizeX.toFixed(1)}× your usual buy` : ''}. ${f.note}.${mineLine(prof[f.id])} Change this in Sophr settings.`,
    });
  }
}

async function state() {
  const [wallet, watchOn, alerts, overrides, guards] = await Promise.all([store.get('wallet', null),
    store.get('watch', true), store.get('alerts', []), store.get('overrides', []), guardModes()]);
  let ov = { n: overrides.length, closed: 0, lost: 0, pnl: 0 };
  if (wallet && overrides.length) {
    try { const h = await history(wallet); ov = overrideSummary(overrides.filter((o) => !o.wallet || o.wallet === wallet), C.replay(C.normalizeTrades(h.trades, []), null, { eligibleOnly: false }).buys); } catch (e) { /* offline */ }
  }
  // what Sophr knows about the wallet, from the stored history only (the popup must open at once)
  let hist = null;
  if (wallet) {
    const got = await chrome.storage.local.get(['hist:' + wallet, 'histTo:' + wallet]), h = got['hist:' + wallet];
    if (h && h.trades) hist = { trades: h.trades.length, updated: Math.max(h.fetchedTo || 0, got['histTo:' + wallet] || 0) };
  }
  return { wallet, hist, guards, watch: watchOn, alerts: alerts.slice(0, 6), overrides: ov, stats: S };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    try {
      if (msg.type === 'CHECK' || msg.type === 'WARM') markActive();   // someone is trading: the watcher looks every minute
      if (msg.type === 'CHECK') return reply(await check(msg));
      if (msg.type === 'PANEL_READY') {                    // this page can host the floating panel: the button shows it there
        if (sender.tab && sender.frameId === 0) await chrome.action.setPopup({ tabId: sender.tab.id, popup: '' });
        return reply({ ok: true });
      }
      if (msg.type === 'WALLET') {                         // a dApp connected a wallet
        // the top frame only; the first wallet is taken as it is, a different one only after you say so (any page
        // can fake a wallet provider, and a silent switch would point every check at someone else's history)
        if (sender.frameId === 0 && isAddr(msg.wallet) && (await store.get('autoWallet', true))) {
          const prev = await store.get('wallet', null);
          if (!prev) await useWallet(msg.wallet);
          else if (prev !== msg.wallet) await askSwitch(prev, msg.wallet, sender);
        }
        return reply({ ok: true });
      }
      if (msg.type === 'SIGNED') {                       // the wallet signed a buy Sophr let through
        const p = typeof msg.passId === 'string' && heldPass.get(msg.passId);
        if (p) { heldPass.delete(msg.passId); notePass(p.wallet, p.mints); }
        return reply({ ok: true });
      }
      if (msg.type === 'SHOWN' || msg.type === 'SIG') {
        if (typeof msg.logId === 'string') await withLog((log) => {
          const e = log.find((x) => x.id === msg.logId);
          if (!e) return null;
          if (msg.type === 'SHOWN') e.shown = true;
          else if (typeof msg.signature === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(msg.signature)) e.sig = msg.signature;
          return { write: true };
        });
        return reply({ ok: true });
      }
      if (msg.type === 'DECISION') {
        let who = null;
        if (msg.logId) await withLog((log) => {
          const e = log.find((x) => x.id === msg.logId);
          if (e) who = e.wallet || null;
          if (!e || e.decision) return null;
          e.decision = msg.decision === 'proceed' ? 'proceed' : 'cancel'; if (msg.reason) e.reason = String(msg.reason).slice(0, 280);
          return { write: true };
        });
        if (msg.decision === 'proceed') {
          const o = await store.get('overrides', []);
          o.unshift({ ts: Date.now(), mint: msg.mint, symbol: msg.symbol, rel: msg.rel, level: msg.level, signal: msg.signal || 'chase', reason: String(msg.reason || '').slice(0, 280), site: msg.site, wallet: who });
          await store.set('overrides', o.slice(0, 200));
        }
        const alerts = await store.get('alerts', []);
        alerts.unshift({ ts: Date.now(), mint: msg.mint, symbol: msg.symbol, rel: msg.rel, level: msg.level, signal: msg.signal || 'chase', label: msg.label, source: msg.site, decision: msg.decision, wallet: who });
        await store.set('alerts', alerts.slice(0, 50));
        return reply({ ok: true });
      }
      if (msg.type === 'STATE') return reply(await state());
      if (msg.type === 'PROFILE') return reply(await profile());
      if (msg.type === 'LOG') return reply(await buildLog());
      if (msg.type === 'REPLAY_FETCH') {
        const now = Date.now();
        if (!isAddr(msg.wallet)) return reply({ error: 'That does not look like a Solana address.' });
        const [trades, pnl] = await Promise.all([CG.walletTrades(msg.wallet, now - HISTORY_DAYS * DAY, now), CG.walletPnl(msg.wallet)]);
        return reply({ trades, pnl });
      }
      if (msg.type === 'POOL_BASE') return reply(isAddr(msg.pool) ? { mint: await poolBase(msg.pool) } : { error: 'bad pool' });
      if (msg.type === 'WARM') return reply(await warm(msg));
      reply({ error: 'unknown message' });
    } catch (e) { reply({ error: e.message || String(e) }); }
  })();
  return true;
});

// The toolbar button. A Chrome popup is always a hard-edged rectangle, so on a web page Sophr shows its panel floating
// over the page instead, with soft corners like the rest of Sophr. Pages that can't host it (chrome:// pages, the new
// tab page, the Web Store, plain http) keep the regular popup: the manifest's default_popup, cleared per tab only once
// the page's content script reports in. If the tab later moves to a page without it, the click finds no panel to
// toggle and opens the regular popup after all.
chrome.action.onClicked.addListener(async (tab) => {
  const ok = await chrome.tabs.sendMessage(tab.id, { type: 'PANEL_TOGGLE' }, { frameId: 0 }).then((r) => !!(r && r.ok), () => false);
  if (ok) return;
  await chrome.action.setPopup({ tabId: tab.id, popup: 'ui/popup.html' });
  if (chrome.action.openPopup) chrome.action.openPopup({ windowId: tab.windowId }).catch(() => {});
});

chrome.runtime.onInstalled.addListener(async (d) => {
  chrome.alarms.create('tilt-watch', { periodInMinutes: 1 });
  if (d.reason === 'install') { await store.set('watchSince', Date.now()); await store.set('installedAt', Date.now()); chrome.tabs.create({ url: chrome.runtime.getURL('ui/welcome.html') }); }
  else if (!(await store.get('installedAt', null))) await store.set('installedAt', Date.now());
  // versions before 0.1.0 could hold an own Coingecko key; that option is gone, so the key is not kept around
  await chrome.storage.local.remove(['cgKey', 'cgKeyError', 'axiomGuard']);
});
async function useWallet(w) {
  await store.set('wallet', w); await store.set('watchSince', Date.now()); await dropOtherHistories(w);
}
const shortA = (a) => a.slice(0, 4) + '…' + a.slice(-4);
/** A site connected a wallet other than the one Sophr checks: ask once (per wallet, per 10 minutes) before switching. */
async function askSwitch(prev, next, sender) {
  const p = await store.get('pendingWallet', null);
  if (p && p.wallet === next && Date.now() - p.ts < 10 * 60000) return;
  let site = '';
  try { site = new URL(sender.url || sender.origin).hostname; } catch (e) { /* no url */ }
  await store.set('pendingWallet', { wallet: next, ts: Date.now(), site });
  chrome.notifications.create('sophr-wallet', {
    type: 'basic', iconUrl: 'icons/128.png', requireInteraction: true, priority: 1,
    title: 'Check a different wallet?',
    message: `${site || 'A site'} connected ${shortA(next)}. Sophr checks ${shortA(prev)} now.`,
    buttons: [{ title: `Switch to ${shortA(next)}` }, { title: `Keep ${shortA(prev)}` }],
  });
}
chrome.notifications.onButtonClicked.addListener(async (id, i) => {
  if (id !== 'sophr-wallet') return;
  const p = await store.get('pendingWallet', null);
  if (i === 0 && p && isAddr(p.wallet)) await useWallet(p.wallet);
  await chrome.storage.local.remove('pendingWallet');
  chrome.notifications.clear(id);
});
chrome.notifications.onClosed.addListener((id) => { if (id === 'sophr-wallet') chrome.storage.local.remove('pendingWallet'); });

/** Fetch or top up the wallet history ahead of time, so the first buy check of a session does not wait for it. */
async function prefetch(wallet) {
  if (!isAddr(wallet)) return;
  try { await history(wallet); } catch (e) { /* offline: the check tries again */ }
}
chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create('tilt-watch', { periodInMinutes: 1 });
  const w = await store.get('wallet', null);
  await dropOtherHistories(w);
  await prefetch(w);
});
// the settings page saves the wallet straight to storage: clean up there too, and start loading the new history
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.wallet && c.wallet.newValue !== c.wallet.oldValue) {
    mem.hist.clear();
    dropOtherHistories(c.wallet.newValue).catch(() => {}).then(() => prefetch(c.wallet.newValue));
  }
});

/** Cached histories of wallets that are not the current one (a few MB each) are removed. */
async function dropOtherHistories(keep) {
  // only the key names are needed: getKeys (Chrome 130+) does not read the histories themselves
  const names = chrome.storage.local.getKeys ? await chrome.storage.local.getKeys() : Object.keys(await chrome.storage.local.get(null));
  const old = names.filter((k) => (k.startsWith('hist:') && k !== 'hist:' + keep) || (k.startsWith('histTo:') && k !== 'histTo:' + keep));
  if (old.length) await chrome.storage.local.remove(old);
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tilt-watch') watch().catch(() => {}); });
