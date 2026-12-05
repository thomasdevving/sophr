/* Tilt mind: the mental game you can see in a wallet's own trades, measured against that wallet's
 * own normal (its usual buy size, its usual pace), using only what happened before each buy.
 *
 * Tilt SHOWS these signals. It does not block them: on 639 holdout wallets and 277 fresh ones, blocking
 * any of them did not beat simply trading smaller (see ui/habits.js and the research repo). The one habit
 * that does cost money, adding to a winner, is the `chase` flag from core.js and stays a hard stop.
 * Definitions match the research script src/mental.js (frozen before the holdout run).
 */
(function (root) {
  'use strict';
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

  function median(a) { const s = a.filter(Number.isFinite).sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; }

  /** Wilson score interval for k successes out of n (95%). */
  function wilson(k, n, z = 1.96) {
    if (!n) return { p: NaN, lo: NaN, hi: NaN };
    const p = k / n, z2 = z * z, d = 1 + z2 / n;
    const c = (p + z2 / (2 * n)) / d, h = (z / d) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
    return { p, lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
  }

  /**
   * One pass over normalized trades; sets `l.m` on every buy lot of core.replay(...).buys (same order).
   * Realized results use average cost per token (tokens first seen as a buy, as in core).
   */
  function annotate(trades, buys) {
    const units = new Map(), cost = new Map(), known = new Set(), dirty = new Set(), lastSell = new Map();
    const sizes = [], gaps = [], hourCount = new Array(24).fill(0), dayCount = new Map();
    let nTrades = 0, lastTradeTs = -Infinity, sessStart = 0, sessPnl = 0;
    let lossStreak = 0, winStreak = 0, lastLoss = null, lastBuyTs = null, bi = 0, j24 = 0;
    for (const t of trades) {
      if (t.ts - lastTradeTs > 30 * MIN) { sessStart = t.ts; sessPnl = 0; }
      lastTradeTs = t.ts;
      const tok = t.token;
      if (t.kind === 'sell') {
        if (!known.has(tok)) dirty.add(tok);
        else {
          const u = units.get(tok) || 0;
          if (u > 0) {
            const q = Math.min(t.units, u), basis = (cost.get(tok) || 0) * (q / u), pnl = q * t.px - basis;
            units.set(tok, u - q); cost.set(tok, (cost.get(tok) || 0) - basis);
            sessPnl += pnl;
            if (pnl < 0) { lossStreak++; winStreak = 0; lastLoss = { ts: t.ts, usd: -pnl, token: tok }; } else if (pnl > 0) { winStreak++; lossStreak = 0; }
            lastSell.set(tok, { ts: t.ts, px: t.px, pnl });
          }
        }
      } else {
        const l = buys[bi++];
        if (!l) break;
        const medSize = sizes.length >= 10 ? median(sizes.slice(-50)) : NaN;
        const medGap = gaps.length >= 10 ? median(gaps.slice(-50)) : NaN;
        const ls = lastSell.get(tok);
        const prev3 = sizes.slice(-2).concat([t.usd]);
        while (j24 < bi - 1 && buys[j24].ts <= t.ts - DAY) j24++;
        const days = [...dayCount.values()];
        l.m = {
          sizeX: t.usd / medSize, gapX: lastBuyTs === null ? NaN : (t.ts - lastBuyTs) / medGap,
          sinceLoss: lastLoss ? t.ts - lastLoss.ts : Infinity, lossRel: lastLoss ? lastLoss.usd / medSize : 0, lossTok: lastLoss ? lastLoss.token : null,
          lossStreak, winStreak, rising: prev3.length === 3 && prev3[0] < prev3[1] && prev3[1] < prev3[2],
          sessPnlX: sessPnl / medSize, sessHours: (t.ts - sessStart) / HOUR,
          last24: bi - 1 - j24, medDay: days.length >= 5 ? median(days) : NaN,
          sameTokSell: ls ? { since: t.ts - ls.ts, loss: ls.pnl < 0, above: t.px / ls.px } : null,
        };
        if (!known.has(tok) && !dirty.has(tok)) known.add(tok);
        units.set(tok, (units.get(tok) || 0) + t.units); cost.set(tok, (cost.get(tok) || 0) + t.usd);
        if (lastBuyTs !== null) gaps.push(t.ts - lastBuyTs);
        lastBuyTs = t.ts; sizes.push(t.usd);
        const dk = Math.floor(t.ts / DAY); dayCount.set(dk, (dayCount.get(dk) || 0) + 1);
      }
      hourCount[new Date(t.ts).getUTCHours()]++; nTrades++;
    }
    return buys;
  }

  const M = (f) => (l) => !!l.m && f(l.m, l);
  /** What Tilt recognises. `blocked` marks the one habit Tilt stops; the rest are shown, not blocked. */
  const SIGNALS = [
    { id: 'chase', group: 'greed', blocked: true, label: 'Adding to a winner', note: 'More of a token you hold, above 1.1× your first buy', test: (l) => !!l.flagged },
    { id: 'revengeSize', group: 'loss', label: 'Sizing up after a loss', note: '1.5× your usual buy, within 30 min of a real loss', test: M((m) => m.sinceLoss <= 30 * MIN && m.lossRel >= 0.5 && m.sizeX >= 1.5) },
    { id: 'revengeFast', group: 'loss', label: 'Jumping straight back in', note: 'A new token within 3 min of a real loss', test: M((m, l) => m.sinceLoss <= 3 * MIN && m.lossRel >= 0.5 && m.lossTok !== l.token) },
    { id: 'getEven', group: 'loss', label: 'Trying to win it back', note: 'Re-buying a token you just sold at a loss', test: M((m) => m.sameTokSell && m.sameTokSell.loss && m.sameTokSell.since <= HOUR) },
    { id: 'martingale', group: 'loss', label: 'Doubling down on a losing streak', note: 'Bigger and bigger buys after 2+ losses', test: M((m) => m.lossStreak >= 2 && m.rising && m.sizeX >= 1.5) },
    { id: 'tiltSessionDeep', group: 'session', label: 'Trading deep in the red', note: 'Session down 3× your usual buy', test: M((m) => m.sessPnlX <= -3) },
    { id: 'longSession', group: 'session', label: 'Marathon session', note: '3 h or more without a 30 min break', test: M((m) => m.sessHours >= 3) },
    { id: 'overtradeDay', group: 'session', label: 'Overtrading', note: '3× as many buys as your usual day', test: M((m) => m.last24 >= 3 * m.medDay) },
    { id: 'hotHand', group: 'win', label: 'Hot hand', note: '2× your usual size after 3+ wins', test: M((m) => m.winStreak >= 3 && m.sizeX >= 2) },
  ];
  const MIN_N = 5;

  /**
   * The mirror for one wallet. `rp` = core.replay(trades, exits, ...). Outcomes use rp.scored lots.
   * Returns the after-loss shift (pace and size vs the wallet's own normal) and one row per signal.
   */
  function mirror(trades, rp) {
    annotate(trades, rp.buys);
    const buys = rp.buys.filter((l) => l.m);
    const isPost = (l) => l.m.sinceLoss <= 30 * MIN && l.m.lossRel >= 0.5;
    const post = buys.filter((l) => isPost(l) && Number.isFinite(l.m.sizeX)), other = buys.filter((l) => !(l.m.sinceLoss <= 30 * MIN) && Number.isFinite(l.m.sizeX));
    const after = post.length >= MIN_N && other.length >= MIN_N
      ? { n: post.length, pace: median(other.map((l) => l.m.gapX)) / median(post.map((l) => l.m.gapX)), size: median(post.map((l) => l.m.sizeX)) / median(other.map((l) => l.m.sizeX)) }
      : { n: post.length, pace: NaN, size: NaN };
    const scored = new Set(rp.scored);
    const rows = SIGNALS.map((s) => {
      const hit = rp.buys.filter(s.test), sc = hit.filter((l) => scored.has(l)), rest = rp.scored.filter((l) => !s.test(l));
      const wins = sc.filter((l) => l.r > 0).length;
      return { id: s.id, group: s.group, blocked: !!s.blocked, label: s.label, note: s.note, n: hit.length, share: rp.buys.length ? hit.length / rp.buys.length : 0,
        outcomes: sc.length, medR: sc.length >= MIN_N ? median(sc.map((l) => l.r)) : NaN, restMedR: median(rest.map((l) => l.r)),
        win: wilson(wins, sc.length), usd: sc.reduce((a, l) => a + l.pnl, 0), last: hit.length ? hit[hit.length - 1].ts : null };
    });
    return { after, rows, buys: rp.buys.length };
  }

  const api = { wilson, median, annotate, SIGNALS, MIN_N, mirror };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TiltMind = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
