/* Sophr log: every time Sophr stepped in, what you chose, and what happened after.
 * Pure functions, shared by the background worker and the tests.
 * - You cancelled: what the token did after (1 h, 24 h, now), priced at your usual buy size, since the size of a
 *   buy you never signed is unknown.
 * - You bought anyway, or Sophr only showed a notice: the result of the buy you made (closed part + open part
 *   at the current price).
 */
(function (root) {
  'use strict';
  const HOUR = 3600000, DAY = 24 * HOUR;
  const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

  /** Your usual buy in USD: the median of your last 50 buys. */
  function usualSize(trades) {
    const b = trades.filter((t) => t.kind === 'buy' && t.usd > 0).slice(-50).map((t) => t.usd);
    return b.length >= 5 ? median(b) : NaN;
  }

  /** The buy that followed a log entry. In order: the exact transaction (its signature, when the wallet returned one),
   * the exact landed buy (watcher entries), else the first unclaimed buy of that token from 5 s before to 10 min after.
   * A buy only from the minute before counts too, marked uncertain. A card nobody answered claims nothing. */
  function matchBuy(rp, e, claimed = new Set()) {
    if (!rp || !e.mint) return null;
    const free = (l) => l.token === e.mint && !claimed.has(l.i);
    if (e.sig) { const l = rp.buys.find((x) => x.tx === e.sig && free(x)); if (l) return { lot: l, sure: true }; }
    if (e.buyTs) { const l = rp.buys.find((x) => x.ts === e.buyTs && free(x)); return l ? { lot: l, sure: true } : null; }
    if (e.kind === 'card' && e.decision !== 'proceed') return null;
    const after = rp.buys.find((l) => free(l) && l.ts >= e.ts - 5000 && l.ts <= e.ts + 10 * 60000);
    if (after) return { lot: after, sure: true };
    const before = rp.buys.filter((l) => free(l) && l.ts >= e.ts - 60000 && l.ts < e.ts - 5000).pop();
    return before ? { lot: before, sure: false } : null;
  }
  /** One buy per log entry: oldest entries pick first, and a buy is never given to two entries. Map id -> match. */
  function matchBuys(rp, entries) {
    const out = new Map(), claimed = new Set();
    for (const e of [...entries].sort((a, b) => a.ts - b.ts)) {
      if (e.decision === 'cancel') continue;
      const m = matchBuy(rp, e, claimed);
      if (m) { claimed.add(m.lot.i); out.set(e.id, m); }
    }
    return out;
  }

  /** Result of a buy you made: sold part at the sale prices, the rest at the current price. */
  function buyResult(lot, priceNow) {
    if (!lot) return null;
    const px = Number.isFinite(priceNow) && priceNow > 0 ? priceNow : NaN;
    const open = lot.open > 1e-12 ? lot.open : 0;
    if (open && !Number.isFinite(px)) return { usd: lot.usd, r: NaN, pnl: NaN, open: true };
    const value = lot.proceeds + (open ? open * px : 0);
    return { usd: lot.usd, r: value / lot.usd - 1, pnl: value - lot.usd, open: open > 0.01 * lot.units0 };
  }

  /** Close of the hourly candle that holds time `ts`. `list` = Coingecko ohlcv_list ([sec, o, h, l, c, v], any order). */
  function closeAt(list, ts) {
    let best = null;
    for (const c of list || []) {
      const t = c[0] * 1000;
      if (t <= ts && ts < t + HOUR) return c[4];
      if (t > ts && (!best || t < best[0] * 1000)) best = c;     // no candle in that hour (no trades): next one
    }
    return best && best[0] * 1000 - ts < 3 * HOUR ? best[4] : NaN;
  }

  /** What a token did after you cancelled: returns from the price at the card. `final` once 24 h have passed. */
  function counterfactual(e, list, priceNow, now = Date.now()) {
    const r = (p) => (Number.isFinite(p) && p > 0 && e.price > 0 ? p / e.price - 1 : NaN);
    return {
      r1h: now - e.ts >= HOUR ? r(closeAt(list, e.ts + HOUR)) : NaN,
      r24h: now - e.ts >= DAY ? r(closeAt(list, e.ts + DAY)) : NaN,
      rNow: r(priceNow),
      final: now - e.ts >= DAY + HOUR,
    };
  }

  /** Totals for the top of the log. Cancelled buys are priced at your usual buy size when the card showed
   * (`e.usual`), or `usual` (today's) for older entries without one. */
  function summarize(rows, usual) {
    const s = { n: rows.length, cards: 0, notices: 0,
      cancel: { n: 0, known: 0, down: 0, up: 0, medR24: NaN, usd: 0 },
      proceed: { n: 0, found: 0, lost: 0, pnl: 0 },
      notice: { n: 0, found: 0, lost: 0, pnl: 0 } };
    const r24 = [];
    for (const e of rows) {
      if (e.kind === 'card') s.cards++; else s.notices++;
      if (e.decision === 'cancel') {
        s.cancel.n++;
        const x = e.cf && e.cf.r24h;
        if (Number.isFinite(x)) { s.cancel.known++; r24.push(x); x < 0 ? s.cancel.down++ : s.cancel.up++; const u = Number.isFinite(e.usual) ? e.usual : usual; if (Number.isFinite(u)) s.cancel.usd += x * u; }
      } else if (e.kind === 'card' && !e.decision) {
        continue;   // a card nobody answered (page closed, or the check ran late) is neither a buy nor a notice
      } else {
        const g = e.decision === 'proceed' ? s.proceed : s.notice;
        g.n++;
        if (e.buy && Number.isFinite(e.buy.pnl)) { g.found++; g.pnl += e.buy.pnl; if (e.buy.pnl < 0) g.lost++; }
      }
    }
    s.cancel.medR24 = median(r24);
    return s;
  }

  /** Before Sophr: your closed add-ons above 1.1x from before `since`, worst first. */
  function before(rp, since, k = 5) {
    if (!rp) return [];
    return rp.buys.filter((l) => l.flagged && l.exitTs !== null && l.exitTs < since && Number.isFinite(l.pnl))
      .sort((a, b) => a.pnl - b.pnl).slice(0, k)
      .map((l) => ({ ts: l.ts, mint: l.token, usd: l.usd, rel: l.rel, r: l.r, pnl: l.pnl, level: l.level }));
  }

  const api = { usualSize, matchBuy, matchBuys, buyResult, closeAt, counterfactual, summarize, before, HOUR, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SophrLog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
