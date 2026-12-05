/* Sophr background worker: wallet history cache, pre-sign checks, the trade watcher (for platforms
 * with embedded wallets such as Axiom), override log and replay fetches. Read-only: Sophr never signs and
 * never holds keys. Market data comes from Coingecko, through the Sophr proxy or the user's own key.
 * Every warning is the user's choice: per signal off, notice or block (`guards`, see src/mind.js).
 */
importScripts('src/core.js', 'src/mind.js', 'src/cg.js', 'src/log.js', 'ui/stats.js', 'ui/habits.js');
const C = self.SophrCore, CG = self.SophrCG, S = self.SOPHR_STATS, Mind = self.SophrMind, HB = self.SOPHR_HABITS, L = self.SophrLog;
const NOTICE_GAP = 30 * 60000;   // the same notice at most once per 30 minutes
const DAY = 86400000, HISTORY_DAYS = 90, FRESH_MS = 20000;
const mem = { hist: new Map(), histP: new Map(), symbols: new Map(), market: new Map(), pools: new Map(), warm: new Map() };
const MARKET_MS = 15000, WARM_MS = 15000;   // a price is reused for 15 s; one warm-up per mint set per 15 s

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
  const p = loadHistory(wallet, force, maxAge).finally(() => mem.histP.delete(k));
  mem.histP.set(k, p);
  return p;
}
async function loadHistory(wallet, force, maxAge) {
  let h = mem.hist.get(wallet) || (await store.get('hist:' + wallet, null));
  const now = Date.now();
  if (h && !force && now - h.checkedAt < maxAge) return h;
  if (!h || now - h.fetchedTo > 25 * DAY) {
    const trades = (await CG.walletTrades(wallet, now - HISTORY_DAYS * DAY, now)).map(slim);
    h = { trades, fetchedTo: now, checkedAt: now };
  } else {
    const fresh = (await CG.walletTrades(wallet, h.fetchedTo - 10 * 60000, now)).map(slim);
    const seen = new Set(h.trades.map(key));
    const add = fresh.filter((t) => !seen.has(key(t)));
    const cutoff = now - HISTORY_DAYS * DAY;
    h = { trades: add.concat(h.trades).filter((t) => Date.parse(t.block_timestamp) >= cutoff), fetchedTo: now, checkedAt: now };
  }
  mem.hist.set(wallet, h);
  await store.set('hist:' + wallet, h);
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
  p.then((v) => { if (!Number.isFinite(v.price)) mem.market.delete(mint); });
  return p;
}
async function fetchMarket(mint) {
  try {
    const j = await CG.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 });
    for (const p of j.data || []) {
      const base = p.relationships && p.relationships.base_token && p.relationships.base_token.data;
      if (base && base.id === 'solana_' + mint) {
        return { price: parseFloat(p.attributes.base_token_price_usd), vol24: parseFloat(p.attributes.volume_usd && p.attributes.volume_usd.h24), pool: p.attributes.address || String(p.id || '').replace(/^solana_/, '') };
      }
    }
  } catch (e) { /* fall through */ }
  return { price: await CG.tokenPrice(mint), vol24: NaN, pool: null };
}

const guardModes = async () => Mind.guards(await store.get('guards', null));
const research = (id) => { const r = HB && HB.signals[id]; return r ? { beat: r.holdout && r.holdout.beat, wallets: HB.sets.holdout.wallets, fresh: r.fresh && r.fresh.beat } : null; };

/** Notices are rate-limited per signal; blocks always show. */
async function dueNotice(id, now = Date.now()) {
  const at = await store.get('noticeAt', {});
  if (now - (at[id] || 0) < NOTICE_GAP) return false;
  at[id] = now; await store.set('noticeAt', at);
  return true;
}

/** Pre-sign check. candidates: mints named by the page URL; keys: static account keys of the transaction. */
async function check({ wallet, candidates = [], keys = [], sellHint = null }) {
  wallet = wallet || (await store.get('wallet', null));
  if (!wallet) return { skip: 'no-wallet' };
  const G = await guardModes();
  const h = await history(wallet);
  const trades = C.normalizeTrades(h.trades, []);
  // mints the wallet currently holds (only those can be add-ons)
  const held = C.heldMints(trades);
  const rp = C.replay(trades, null, { eligibleOnly: false });
  const cands = [...new Set([...candidates, ...keys.filter((k) => held.has(k))])].filter((m) => held.has(m) && m !== sellHint);
  let best = null;
  const picks = G.chase === 'off' ? [] : cands.slice(0, 3);
  const mks = await Promise.all(picks.map((m) => market(m)));
  for (const [i, mint] of picks.entries()) {
    const mk = mks[i];
    const v = C.checkBuy(trades, mint, mk.price, Date.now(), mk.vol24);
    if (v.flagged && (!best || (v.level === 'red') > (best.level === 'red') || v.rel > best.rel)) best = { ...v, mint, pool: mk.pool };
  }
  // your own record per signal (closed buys), for the card, the notices and the settings page
  const prof = Mind.profile(trades, rp, Date.now(), best ? best.rel : NaN);
  // the rest of your game: signals that can be seen before the buy's size is known
  const buying = [...candidates, ...keys.filter((k) => held.has(k))].find((m) => m !== sellHint) || null;
  const signals = [];
  for (const f of Mind.pending(trades, buying)) {
    const mode = G[f.id];
    if (mode === 'off' || (mode === 'notify' && !(await dueNotice(f.id)))) continue;
    signals.push({ ...f, mode, research: research(f.id), mine: prof[f.id], personal: personal(f.id) });
  }
  if (best) {
    best.mode = G.chase;
    if (best.mode === 'notify' && !(await dueNotice('chase:' + best.mint))) best = null;
  }
  if (!best) return signals.length ? { flagged: false, signals, logId: await logShown(null, signals, buying, trades) } : { ok: true, checked: cands.length };
  best.symbol = await symbol(best.mint);
  best.population = S.dose[best.rel > 2 ? 2 : best.rel > 1.5 ? 1 : 0];
  best.stats = { beat: S.beat, wallets: S.walletsEvaluated, pyramidMedianR: S.pyramidMedianR, otherMedianR: S.otherMedianR, dose: S.dose };
  best.overrides = overrideSummary(await store.get('overrides', []), rp.buys);
  best.profile = prof.chase;
  best.personal = personal('chase');
  return { flagged: true, verdict: best, signals, logId: await logShown(best, signals, buying, trades) };
}

// ---------- the Sophr log (chrome.storage `log`, newest first, at most 300 entries; see src/log.js)
const LOG_MAX = 300;
async function addLog(e) {
  const log = await store.get('log', []);
  log.unshift(e);
  await store.set('log', log.slice(0, LOG_MAX));
  return e.id;
}
/** A card or notice the user saw before signing. A card waits for the user's choice (DECISION); a notice lets the buy go. */
async function logShown(best, signals, buying, trades) {
  const card = (best && best.mode === 'block') || signals.some((x) => x.mode === 'block');
  const mint = best ? best.mint : buying;
  let price = best ? best.priceNow : NaN, pool = best ? best.pool : null;
  if (!best && mint) { try { const mk = await market(mint); price = mk.price; pool = mk.pool; } catch (e) { /* no price: no counterfactual */ } }
  const items = (best ? [{ id: 'chase', mode: best.mode, level: best.level }] : []).concat(signals.map((x) => ({ id: x.id, mode: x.mode })));
  return addLog({ id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), kind: card ? 'card' : 'notice',
    mint, symbol: best ? best.symbol : mint ? await symbol(mint) : null, rel: best ? best.rel : NaN, price, pool, items,
    usual: L.usualSize(trades), decision: card ? null : 'notice' });
}

/** The log page: every entry with its outcome, totals, and your chasing before Sophr. Candles are fetched at most
 * 12 per visit and cached once 25 h have passed, so opening the page stays cheap. */
async function buildLog() {
  const wallet = await store.get('wallet', null);
  const log = await store.get('log', []);
  const installedAt = (await store.get('installedAt', null)) || (log.length ? log[log.length - 1].ts : Date.now());
  let trades = [], rp = null, prof = null;
  if (wallet) {
    try { trades = C.normalizeTrades((await history(wallet)).trades, []); rp = C.replay(trades, null, { eligibleOnly: false }); prof = Mind.profile(trades, rp, installedAt); }
    catch (e) { /* offline: show what is stored */ }
  }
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
  if (dirty) await store.set('log', log);
  const rows = log.map((e) => {
    const row = { ...e, priceNow: prices[e.mint] };
    if (e.decision === 'cancel') row.cf = e.cf ? { ...e.cf, rNow: e.price > 0 && prices[e.mint] ? prices[e.mint] / e.price - 1 : NaN } : { rNow: e.price > 0 && prices[e.mint] ? prices[e.mint] / e.price - 1 : NaN };
    else row.buy = L.buyResult(L.matchBuy(rp, e), prices[e.mint]);
    return row;
  });
  for (const b of before) b.symbol = await symbol(b.mint);
  return { wallet: !!wallet, usual, installedAt, rows, summary: L.summarize(rows, usual), before, profile: prof,
    labels: Object.fromEntries(Mind.SIGNALS.map((x) => [x.id, x.label])) };
}

/** " Your past buys like this: 7/10 lost." for a notification, or "" when none closed yet. */
const mineLine = (m) => (m && m.closed ? ` Your past buys like this: ${m.lost}/${m.closed} lost.` : '');

/** Research result for wallets whose own history shows a habit cost them (strict rule, out of sample). */
function personal(id) {
  const p = HB && HB.personal && HB.personal[id];
  return p && p.holdout ? { beat: p.holdout.beat, n: p.holdout.n, fresh: p.fresh ? p.fresh.beat : null } : null;
}

/** Your record per signal for the settings page, from the cached history (no extra calls when it is fresh). */
async function profile() {
  const wallet = await store.get('wallet', null);
  if (!wallet) return { skip: 'no-wallet' };
  const h = await history(wallet);
  const trades = C.normalizeTrades(h.trades, []);
  const prof = Mind.profile(trades, C.replay(trades, null, { eligibleOnly: false }));
  return { profile: prof, personal: Object.fromEntries(Mind.SIGNALS.map((s) => [s.id, personal(s.id)])) };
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
  const held = C.heldMints(C.normalizeTrades(h.trades, []));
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
  for (const o of overrides) {
    if (o.signal && o.signal !== 'chase') continue;
    n++;
    const lots = buys.filter((l) => l.token === o.mint && l.ts >= o.ts - 60000 && l.ts <= o.ts + 10 * 60000);
    const done = lots.filter((l) => l.exitTs !== null);
    if (done.length) { closed++; const p = done.reduce((s, l) => s + l.realized, 0); pnl += p; if (p < 0) lost++; }
  }
  return { n, closed, lost, pnl };
}

/** Watcher: alerts on pyramid buys that already landed (works for any platform, e.g. Axiom). */
async function watch() {
  const wallet = await store.get('wallet', null);
  if (!wallet || !(await store.get('watch', true))) return;
  const G = await guardModes();
  const since = await store.get('watchSince', Date.now());
  const h = await history(wallet, true);
  const trades = C.normalizeTrades(h.trades, []);
  const rp = C.replay(trades, null, { eligibleOnly: false });
  const fresh = G.chase === 'off' ? [] : rp.buys.filter((l) => l.flagged && l.ts > since).slice(-3);
  for (const l of fresh) {
    const sym = await symbol(l.token);
    const pop = S.dose[l.rel > 2 ? 2 : l.rel > 1.5 ? 1 : 0];
    chrome.notifications.create('tilt-' + l.ts + '-' + l.token, {
      type: 'basic', iconUrl: 'icons/128.png', contextMessage: 'Data provided by CoinGecko', priority: 2,
      title: l.level === 'red' ? 'Sophr: red flag, you are chasing a winner' : 'Sophr: you just added to a winner',
      message: `$${l.usd.toFixed(2)} into ${sym} at ${Math.round((l.rel - 1) * 100)}% above your first buy. Add-ons ${pop.label} above entry lost a median ${Math.round(-pop.r * 100)}% in our holdout.`,
    });
    await addLog({ id: 'w' + l.ts.toString(36) + l.token.slice(0, 4), ts: l.ts, kind: 'after', mint: l.token, symbol: sym, rel: l.rel, buyTs: l.ts,
      items: [{ id: 'chase', mode: 'notify', level: l.level }], decision: 'landed' });
    const alerts = await store.get('alerts', []);
    alerts.unshift({ ts: l.ts, mint: l.token, symbol: sym, rel: l.rel, usd: l.usd, level: l.level, source: 'watcher' });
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
    await addLog({ id: 'w' + f.ts.toString(36) + f.id, ts: f.ts, kind: 'after', mint: f.token, symbol: sym, buyTs: f.ts, items: [{ id: f.id, mode: 'notify' }], decision: 'landed' });
    chrome.notifications.create('tilt-' + f.id + '-' + f.ts, {
      type: 'basic', iconUrl: 'icons/128.png', contextMessage: 'Data provided by CoinGecko', priority: 1,
      title: 'Sophr: ' + f.label.toLowerCase(),
      message: `$${f.usd.toFixed(2)} into ${sym}${Number.isFinite(f.sizeX) ? `, ${f.sizeX.toFixed(1)}× your usual buy` : ''}. ${f.note}.${mineLine(prof[f.id])} Change this in Sophr settings.`,
    });
  }
  if (rp.buys.length) await store.set('watchSince', Math.max(since, rp.buys[rp.buys.length - 1].ts));
}

async function state() {
  const [wallet, cgKey, watchOn, alerts, overrides, guards] = await Promise.all([store.get('wallet', null), store.get('cgKey', null),
    store.get('watch', true), store.get('alerts', []), store.get('overrides', []), guardModes()]);
  let ov = { n: overrides.length, closed: 0, lost: 0, pnl: 0 };
  if (wallet && overrides.length) {
    try { const h = await history(wallet); ov = overrideSummary(overrides, C.replay(C.normalizeTrades(h.trades, []), null, { eligibleOnly: false }).buys); } catch (e) { /* offline */ }
  }
  return { wallet, hasKey: !!cgKey, guards, watch: watchOn, alerts: alerts.slice(0, 6), overrides: ov, stats: S };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    try {
      if (msg.type === 'CHECK') return reply(await check(msg));
      if (msg.type === 'WALLET') {                         // a dApp connected a wallet
        if (msg.wallet && (await store.get('autoWallet', true))) {
          const prev = await store.get('wallet', null);
          if (prev !== msg.wallet) { await store.set('wallet', msg.wallet); await store.set('watchSince', Date.now()); }
        }
        return reply({ ok: true });
      }
      if (msg.type === 'DECISION') {
        if (msg.logId) {
          const log = await store.get('log', []), e = log.find((x) => x.id === msg.logId);
          if (e && !e.decision) { e.decision = msg.decision === 'proceed' ? 'proceed' : 'cancel'; if (msg.reason) e.reason = String(msg.reason).slice(0, 280); await store.set('log', log); }
        }
        if (msg.decision === 'proceed') {
          const o = await store.get('overrides', []);
          o.unshift({ ts: Date.now(), mint: msg.mint, symbol: msg.symbol, rel: msg.rel, level: msg.level, signal: msg.signal || 'chase', reason: String(msg.reason || '').slice(0, 280), site: msg.site });
          await store.set('overrides', o.slice(0, 200));
        }
        const alerts = await store.get('alerts', []);
        alerts.unshift({ ts: Date.now(), mint: msg.mint, symbol: msg.symbol, rel: msg.rel, level: msg.level, signal: msg.signal || 'chase', label: msg.label, source: msg.site, decision: msg.decision });
        await store.set('alerts', alerts.slice(0, 50));
        return reply({ ok: true });
      }
      if (msg.type === 'STATE') return reply(await state());
      if (msg.type === 'PROFILE') return reply(await profile());
      if (msg.type === 'LOG') return reply(await buildLog());
      if (msg.type === 'REPLAY_FETCH') {
        const now = Date.now();
        const [trades, pnl] = await Promise.all([CG.walletTrades(msg.wallet, now - HISTORY_DAYS * DAY, now), CG.walletPnl(msg.wallet)]);
        return reply({ trades, pnl });
      }
      if (msg.type === 'POOL_BASE') return reply({ mint: await poolBase(msg.pool) });
      if (msg.type === 'WARM') return reply(await warm(msg));
      if (msg.type === 'TEST_KEY') { await CG.get('/key', {}, { direct: true }); return reply({ ok: true }); }
      if (msg.type === 'TEST_PROXY') { await CG.tokenPrice(C.SOL); return reply({ ok: true }); }
      reply({ error: 'unknown message' });
    } catch (e) { reply({ error: e.message || String(e) }); }
  })();
  return true;
});

chrome.runtime.onInstalled.addListener(async (d) => {
  chrome.alarms.create('tilt-watch', { periodInMinutes: 1 });
  if (d.reason === 'install') { await store.set('watchSince', Date.now()); await store.set('installedAt', Date.now()); chrome.runtime.openOptionsPage(); }
  else if (!(await store.get('installedAt', null))) await store.set('installedAt', Date.now());
});
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('tilt-watch', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tilt-watch') watch().catch(() => {}); });
