/* Sophr core: pure logic shared by the replay page, the background worker and the Node tests.
 * Mirrors src/build_buys.py from the research so the extension computes the same thing the
 * holdout validated: a "pyramid" buy is an add-on to a token you still hold, at a price more than
 * 1.1x the first buy of the current holding episode.
 */
(function (root) {
  'use strict';

  const SOL = 'So11111111111111111111111111111111111111112';
  const STABLE_MINTS = new Set([
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
    '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD
    'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',  // USD1
  ]);
  const STABLE_SYMBOLS = new Set(['USDC', 'USDT', 'USD1', 'PYUSD', 'USDS', 'USDH', 'UXD', 'EURC']);
  const PYRAMID = 1.1;          // amber: pre-registered `pyramid` state (holdout: these add-ons returned a median −53%, other buys −6%)
  const RED_REL = 1.65;         // red: frozen `tree` state, add-on > 1.65x entry ...
  const RED_VOL = 1547927.75;   // ... in a pool with < $1.55M of 24h volume (holdout: 73% beat)
  const RED_FALLBACK = 2.0;     // when pool volume is unknown: > 2x entry (dose bucket, median lot -83%)
  function levelOf(rel, vol24) {
    if (!(rel > PYRAMID)) return null;
    const red = Number.isFinite(vol24) ? (rel > RED_REL && vol24 <= RED_VOL) : rel > RED_FALLBACK;
    return red ? 'red' : 'amber';
  }

  const num = (x) => { const v = typeof x === 'number' ? x : parseFloat(x); return Number.isFinite(v) ? v : NaN; };

  /** Coingecko wallet trades (attributes objects) -> clean, sorted trades. */
  function normalizeTrades(raw, pnlStats, opts = {}) {
    const stable = new Set(STABLE_MINTS);
    for (const p of pnlStats || []) if (STABLE_SYMBOLS.has(String(p.symbol || '').toUpperCase())) stable.add(p.address);
    const out = [];
    for (let idx = 0; idx < raw.length; idx++) {
      const t = raw[idx];
      if (t.is_anomalous && !opts.keepUnpricedSells) continue;
      const buy = t.kind === 'buy';
      if (t.is_anomalous && buy) continue;
      const token = buy ? t.to_token_address : t.from_token_address;
      const units = num(buy ? t.to_token_amount : t.from_token_amount);
      const px = num(buy ? t.price_to_in_usd : t.price_from_in_usd);
      const usd = num(t.volume_in_usd);
      if (opts.keepUnpricedSells && !buy && token !== SOL && !stable.has(token) && units > 0 && (t.is_anomalous || !(usd > 0) || !(px > 0))) {
        // a sale Coingecko could not price still sold the units: keep it for "do you still hold this?", nothing else
        out.push({ ts: Date.parse(t.block_timestamp), kind: 'sell', token, units, px: NaN, usd: 0, pool: t.pool_address, idx, vol24: NaN, unpriced: true, tx: t.tx_hash || null });
        continue;
      }
      if (token === SOL || stable.has(token) || !(usd > 0) || !(px > 0) || !(units > 0)) continue;
      out.push({ ts: Date.parse(t.block_timestamp), kind: buy ? 'buy' : 'sell', token, units, px, usd, pool: t.pool_address, idx, vol24: num(t.vol24), tx: t.tx_hash || null });
    }
    // same order as the research: time, buys before sells within a block, then oldest-first API position
    out.sort((a, b) => a.ts - b.ts || (a.kind === b.kind ? 0 : a.kind === 'buy' ? -1 : 1) || b.idx - a.idx);
    return out;
  }

  /** Per-token exit info from the PnL endpoint, with the research's eligibility rule. */
  function tokenExits(trades, pnlStats) {
    const pn = new Map((pnlStats || []).map((p) => [p.address, p]));
    const byTok = new Map();
    for (const t of trades) { if (!byTok.has(t.token)) byTok.set(t.token, []); byTok.get(t.token).push(t); }
    const ex = new Map();
    for (const [tok, g] of byTok) {
      const p = pn.get(tok);
      if (!p || g[0].kind !== 'buy') continue;
      const tb = num(p.total_buy_usd), tu = num(p.total_buy_token_amount);
      const wb = g.filter((x) => x.kind === 'buy').reduce((s, x) => s + x.usd, 0);
      if (!(tb > 0 && tu > 0) || wb < 5 || Math.abs(tb - wb) / tb > 0.2) continue;
      const pnl = (num(p.realized_pnl_usd) || 0) + (num(p.unrealized_pnl_usd) || 0);
      const tsu = num(p.total_sell_usd) || 0, tst = num(p.total_sell_token_amount) || 0;
      const rem = tu - tst;
      const pNow = rem > 0.005 * tu ? Math.max(tb + pnl - tsu, 0) / rem : 0;
      ex.set(tok, { pNow, symbol: p.symbol || null, name: p.name || null });
    }
    return ex;
  }

  /**
   * Replay a wallet. Returns every buy with its point-in-time flags, lot-level outcomes (pro-rata exits,
   * leftovers marked at pNow), and realized equity paths for actual / Sophr / same-capital uniform.
   * opts.mode: 'block' (scale 0) or 'half' (scale 0.5). opts.eligibleOnly: score only tokens whose
   * whole buy history is in the data (as in the research); default true when exits are given.
   */
  function replay(trades, exits, opts = {}) {
    const mode = opts.mode || 'block';
    const scale = mode === 'half' ? 0.5 : 0;
    const eligibleOnly = opts.eligibleOnly !== undefined ? opts.eligibleOnly : !!exits;
    const elig = (tok) => !eligibleOnly || (exits && exits.has(tok));

    const hold = new Map(), peak = new Map(), firstPx = new Map(), known = new Set(), dirty = new Set();
    const lotsByTok = new Map();
    const buys = [];
    const events = []; // {ts, a, b}: realized PnL deltas for actual (a) and Sophr (b)
    const g = (m, k) => m.get(k) || 0;

    for (const t of trades) {
      const tok = t.token;
      if (t.kind === 'buy') {
        const addon = known.has(tok) && g(hold, tok) > 0;
        const rel = addon ? t.px / firstPx.get(tok) : NaN;
        const flagged = addon && rel > PYRAMID;
        const lot = { i: buys.length, ts: t.ts, token: tok, usd: t.usd, px: t.px, units0: t.units, open: t.units,
          proceeds: 0, addon, rel, flagged, level: flagged ? levelOf(rel, t.vol24) : null,
          scored: elig(tok), exitTs: null, realized: 0, vol24: t.vol24, label: t.label, tx: t.tx || null };
        buys.push(lot);
        if (!lotsByTok.has(tok)) lotsByTok.set(tok, []);
        lotsByTok.get(tok).push(lot);
        if (!known.has(tok) && !dirty.has(tok)) known.add(tok);
        if (g(hold, tok) <= 0) { firstPx.set(tok, t.px); peak.set(tok, 0); }
        hold.set(tok, g(hold, tok) + t.units);
        peak.set(tok, Math.max(g(peak, tok), g(hold, tok)));
      } else {
        // lot-level pro-rata exits (all lots of the token, as in the research)
        const lots = lotsByTok.get(tok) || [];
        const open = lots.reduce((s, l) => s + l.open, 0);
        if (open > 0) {
          const fr = Math.min(1, t.units / open);
          let a = 0, b = 0;
          for (const l of lots) {
            if (l.open <= 0) continue;
            const q = l.open * fr;
            if (t.unpriced) { l.open -= q; if (l.exitTs === null && l.open <= 0.01 * l.units0) l.exitTs = t.ts; continue; }   // sold, at a price nobody knows
            const r = q * (t.px - l.usd / l.units0);
            l.open -= q; l.proceeds += q * t.px; l.realized += r;
            if (l.exitTs === null && l.open <= 0.01 * l.units0) l.exitTs = t.ts;
            if (l.scored) { a += r; b += r * (l.flagged ? scale : 1); }
          }
          if (a !== 0 || b !== 0) events.push({ ts: t.ts, a, b });
        }
        // episode state (point-in-time features), only for tokens first seen as a buy
        if (!known.has(tok)) dirty.add(tok);
        else if (g(hold, tok) > 0) {
          const q = Math.min(t.units, g(hold, tok));
          hold.set(tok, g(hold, tok) - q);
          if (g(hold, tok) <= 0.01 * g(peak, tok)) hold.set(tok, 0);
        }
      }
    }

    // mark leftovers at pNow (or the last trade price when no exit info), compute lot returns
    const lastPx = new Map();
    for (const t of trades) if (!t.unpriced) lastPx.set(t.token, t.px);
    const endTs = trades.length ? trades[trades.length - 1].ts : Date.now();
    let ua = 0, ub = 0;
    for (const l of buys) {
      const pNow = exits && exits.has(l.token) ? exits.get(l.token).pNow : g(lastPx, l.token);
      const value = l.proceeds + l.open * pNow;
      l.r = value / l.usd - 1;
      l.pnl = value - l.usd;
      if (l.scored) { const u = l.pnl - l.realized; ua += u; ub += u * (l.flagged ? scale : 1); }
    }
    events.push({ ts: endTs, a: ua, b: ub, mark: true });

    const scored = buys.filter((l) => l.scored);
    const capA = scored.reduce((s, l) => s + l.usd, 0);
    const capB = scored.reduce((s, l) => s + l.usd * (l.flagged ? scale : 1), 0);
    const k = capA > 0 ? capB / capA : 1;
    let ca = 0, cb = 0;
    const curve = [{ ts: trades.length ? trades[0].ts : endTs, actual: 0, tilt: 0, uniform: 0 }];
    for (const e of events) { ca += e.a; cb += e.b; curve.push({ ts: e.ts, actual: ca, tilt: cb, uniform: k * ca, mark: !!e.mark }); }
    return { buys, scored, curve, k, capA, capB, summary: summarize(scored, curve, k, scale) };
  }

  function maxDD(xs) { let peak = 0, dd = 0; for (const x of xs) { peak = Math.max(peak, x); dd = Math.max(dd, peak - x); } return dd; }
  function median(a) { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  function summarize(scored, curve, k, scale) {
    const fl = scored.filter((l) => l.flagged), other = scored.filter((l) => !l.flagged);
    const A = scored.reduce((s, l) => s + l.pnl, 0);
    const B = scored.reduce((s, l) => s + l.pnl * (l.flagged ? scale : 1), 0);
    return {
      lots: scored.length, flagged: fl.length, red: fl.filter((l) => l.level === 'red').length,
      flaggedUsd: fl.reduce((s, l) => s + l.usd, 0), capital: scored.reduce((s, l) => s + l.usd, 0),
      flaggedMedianR: median(fl.map((l) => l.r)), otherMedianR: median(other.map((l) => l.r)),
      actual: A, tilt: B, uniform: k * A, k,
      ddActual: maxDD(curve.map((c) => c.actual)), ddTilt: maxDD(curve.map((c) => c.tilt)), ddUniform: maxDD(curve.map((c) => c.uniform)),
    };
  }

  /** The wallet's own record on earlier pyramid buys that were fully exited before `ts`. */
  function personalRecord(buys, ts) {
    const done = buys.filter((l) => l.flagged && l.exitTs !== null && l.exitTs < ts);
    return { n: done.length, lost: done.filter((l) => l.realized < 0).length, pnl: done.reduce((s, l) => s + l.realized, 0) };
  }

  /**
   * Live check before a buy: is `mint` an add-on above the first entry of the current holding?
   * `trades` = the wallet's normalized history up to now, `priceNow` = current USD price of the mint.
   */
  function checkBuy(trades, mint, priceNow, now = Date.now(), vol24 = NaN) {
    const rp = replay(trades, null, { eligibleOnly: false });
    // rebuild the episode state for the mint
    let hold = 0, peak = 0, first = NaN, known = false, dirty = false;
    for (const t of trades) {
      if (t.token !== mint) continue;
      if (t.kind === 'buy') {
        if (!known && !dirty) known = true;
        if (hold <= 0) { first = t.px; peak = 0; }
        hold += t.units; peak = Math.max(peak, hold);
      } else if (!known) dirty = true;
      else if (hold > 0) { hold -= Math.min(t.units, hold); if (hold <= 0.01 * peak) hold = 0; }
    }
    const holding = known && hold > 0;
    const rel = holding && priceNow > 0 ? priceNow / first : NaN;
    const flagged = holding && rel > PYRAMID;
    return { holding, firstPx: first, priceNow, rel, flagged, level: flagged ? levelOf(rel, vol24) : null, vol24,
      record: personalRecord(rp.buys, now), heldUnits: hold };
  }

  /** Mints the wallet currently holds (episode state, same rules as checkBuy). */
  function heldMints(trades) {
    const hold = new Map(), peak = new Map(), known = new Set(), dirty = new Set();
    for (const t of trades) {
      const tok = t.token, h = hold.get(tok) || 0;
      if (t.kind === 'buy') {
        if (!known.has(tok) && !dirty.has(tok)) known.add(tok);
        if (h <= 0) peak.set(tok, 0);
        hold.set(tok, h + t.units); peak.set(tok, Math.max(peak.get(tok) || 0, h + t.units));
      } else if (!known.has(tok)) dirty.add(tok);
      else if (h > 0) { const n = h - Math.min(t.units, h); hold.set(tok, n <= 0.01 * (peak.get(tok) || 0) ? 0 : n); }
    }
    return new Set([...hold].filter(([tok, h]) => known.has(tok) && h > 0).map(([tok]) => tok));
  }

  const api = { heldMints, SOL, PYRAMID, RED_REL, RED_VOL, RED_FALLBACK, levelOf, normalizeTrades, tokenExits, replay, personalRecord, checkBuy, median, maxDD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SophrCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
