/* Sophr mind: the mental game you can see in a wallet's own trades, measured against that wallet's
 * own normal (its usual buy size, its usual pace), using only what happened before each buy.
 *
 * By default Sophr stops only `chase` (adding to a winner) and gives a light notice for the rest: on the
 * research wallets, blocking any other signal did not beat simply trading smaller (see ui/habits.js).
 * Every signal is the user's choice though: off, notice or block (GUARD_DEFAULTS, chrome.storage `guards`).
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

  /** What Sophr recognises. `blocked` marks the one habit Sophr stops; the rest are shown, not blocked. */
  /** Thresholds you can change in settings (chrome.storage `thresholds`). The research ran with the defaults, so its
   * numbers hold for those; setThresholds() is only called by the extension's background and settings page. */
  const KNOBS = {
    chase: { def: 1.1, min: 1.1, max: 10, step: 0.1, unit: '×' },
    revengeSize: { def: 1.5, min: 1.1, max: 10, step: 0.1, unit: '×' },
    revengeFast: { def: 3, min: 1, max: 120, step: 1, unit: ' min' },
    getEven: { def: 60, min: 5, max: 1440, step: 5, unit: ' min' },
    martingale: { def: 2, min: 2, max: 10, step: 1, unit: '' },
    tiltSessionDeep: { def: 3, min: 1, max: 50, step: 0.5, unit: '×' },
    longSession: { def: 3, min: 0.5, max: 24, step: 0.5, unit: ' h' },
    overtradeDay: { def: 3, min: 1.5, max: 20, step: 0.5, unit: '×' },
    hotHand: { def: 2, min: 1.1, max: 10, step: 0.1, unit: '×' },
  };
  let knob = {};
  const k = (id) => (id in knob ? knob[id] : KNOBS[id].def);
  /** Sets your thresholds; values outside a knob's range, or equal to its default, are dropped. */
  function setThresholds(t) {
    knob = {};
    for (const [id, v] of Object.entries(t || {})) {
      const K = KNOBS[id], x = Math.round(+v * 100) / 100;
      if (K && Number.isFinite(x) && x >= K.min && x <= K.max && x !== K.def) knob[id] = x;
    }
    return { ...knob };
  }
  const fmt = (x) => String(Math.round(x * 100) / 100);
  // `tmpl` has {v} where the threshold goes; `note` is the sentence with the current value
  const sig = (o) => Object.defineProperty(o, 'note', { enumerable: true, get() { return o.tmpl.replace('{v}', fmt(k(o.id))); } });
  const M = (f) => (l) => !!l.m && f(l.m, l);
  const SIGNALS = [
    // a flagged buy is an add-on above 1.1x the first entry (core.js); a higher threshold of your own narrows it
    sig({ id: 'chase', group: 'greed', blocked: true, label: 'Adding to a winner', tmpl: 'More of a token you hold, above {v}× your first buy', test: (l) => !!l.flagged && (k('chase') <= KNOBS.chase.def || l.rel > k('chase')) }),
    sig({ id: 'revengeSize', group: 'loss', label: 'Sizing up after a loss', tmpl: '{v}× your usual buy, within 30 min of a real loss', test: M((m) => m.sinceLoss <= 30 * MIN && m.lossRel >= 0.5 && m.sizeX >= k('revengeSize')) }),
    sig({ id: 'revengeFast', presign: true, group: 'loss', label: 'Jumping straight back in', tmpl: 'A new token within {v} min of a real loss', test: M((m, l) => m.sinceLoss <= k('revengeFast') * MIN && m.lossRel >= 0.5 && m.lossTok !== l.token) }),
    sig({ id: 'getEven', presign: true, group: 'loss', label: 'Trying to win it back', tmpl: 'Re-buying a token within {v} min of selling it at a loss', test: M((m) => m.sameTokSell && m.sameTokSell.loss && m.sameTokSell.since <= k('getEven') * MIN) }),
    sig({ id: 'martingale', group: 'loss', label: 'Doubling down on a losing streak', tmpl: 'Bigger and bigger buys after {v}+ losses', test: M((m) => m.lossStreak >= k('martingale') && m.rising && m.sizeX >= 1.5) }),
    sig({ id: 'tiltSessionDeep', presign: true, group: 'session', label: 'Trading deep in the red', tmpl: 'Session down {v}× your usual buy', test: M((m) => m.sessPnlX <= -k('tiltSessionDeep')) }),
    sig({ id: 'longSession', presign: true, group: 'session', label: 'Marathon session', tmpl: '{v} h or more without a 30 min break', test: M((m) => m.sessHours >= k('longSession')) }),
    sig({ id: 'overtradeDay', presign: true, group: 'session', label: 'Overtrading', tmpl: '{v}× as many buys as your usual day', test: M((m) => m.last24 >= k('overtradeDay') * m.medDay) }),
    sig({ id: 'hotHand', group: 'win', label: 'Hot hand', tmpl: '{v}× your usual size after 3+ wins', test: M((m) => m.winStreak >= 3 && m.sizeX >= k('hotHand')) }),
  ];
  const MIN_N = 5;
  /** Default mode per signal. 'block' = card before you sign, 'notify' = a notice, 'off' = nothing. */
  const GUARD_DEFAULTS = Object.fromEntries(SIGNALS.map((s) => [s.id, s.blocked ? 'block' : 'notify']));
  /** Modes a signal supports. Signals that depend on the buy's size can only be seen after the buy lands. */
  const modesOf = (s) => (s.blocked || s.presign ? ['off', 'notify', 'block'] : ['off', 'notify']);
  function guards(stored) {
    const g = { ...GUARD_DEFAULTS, ...(stored || {}) };
    for (const s of SIGNALS) if (!modesOf(s).includes(g[s.id])) g[s.id] = GUARD_DEFAULTS[s.id];
    return g;
  }

  /**
   * Signals that fire for a buy that is about to be signed (its size is not known yet, so only
   * `presign` signals can fire). `trades` = normalized history, `mint` = the token being bought (or null).
   */
  function pending(trades, mint, now = Date.now()) {
    const buys = [];
    for (const t of trades) if (t.kind === 'buy') buys.push({ ts: t.ts, token: t.token });
    const next = { ts: now, token: mint || null };
    buys.push(next);
    annotate(trades.concat([{ ts: now, kind: 'buy', token: mint || '__pending', units: 0, px: NaN, usd: NaN }]), buys);
    const m = next.m;
    if (!m) return [];
    return SIGNALS.filter((s) => s.presign && s.test(next)).map((s) => ({
      id: s.id, label: s.label, note: s.note, group: s.group,
      ctx: { sinceLossMin: Number.isFinite(m.sinceLoss) ? Math.round(m.sinceLoss / MIN) : null, sessHours: m.sessHours, last24: m.last24, medDay: m.medDay, sessPnlX: m.sessPnlX },
    }));
  }

  /** Signals that fired on buys that already landed after `since` (the trade watcher; sizes are known). */
  function landed(trades, buys, since) {
    annotate(trades, buys);
    const out = [];
    for (const l of buys) if (l.ts > since && l.m) for (const s of SIGNALS) if (!s.blocked && s.test(l)) out.push({ id: s.id, label: s.label, note: s.note, ts: l.ts, token: l.token, usd: l.usd, sizeX: l.m.sizeX });
    return out;
  }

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

  /**
   * Your own record per signal, from your closed buys (exited before `now`): how many lost, the dollar total,
   * the median return vs your other closed buys, and the strict "cost you" rule that was tested out of sample
   * (>= 5 closed hits, median return >= 10 points below your other buys, net loss; research/src/personal_oos.js).
   * Chase also gets the record for the price band `rel` falls in (1.1-1.5x, 1.5-2x, >2x) and `calm`: at least 10
   * closed buys and no add-on threshold T in {1.0, 1.1, 1.25, 1.5, 2.0} whose buys cost you
   * (research/src/calm_chase.js). `trades` = normalized history, `rp` = core.replay(trades, ...).
   */
  const BANDS = [[1.1, 1.5, '1.1–1.5×'], [1.5, 2, '1.5–2×'], [2, Infinity, 'over 2×']];
  const CALM_TS = [1.0, 1.1, 1.25, 1.5, 2.0];
  const sumPnl = (a) => a.reduce((s, l) => s + l.pnl, 0);
  const costs = (hit, rest) => hit.length >= MIN_N && rest.length > 0 && median(hit.map((l) => l.r)) <= median(rest.map((l) => l.r)) - 0.10 && sumPnl(hit) < 0;
  function record(all, done, test) {
    const hit = done.filter(test), rest = done.filter((l) => !test(l));
    return { n: all.filter(test).length, closed: hit.length, lost: hit.filter((l) => l.pnl < 0).length, usd: sumPnl(hit),
      medR: hit.length >= MIN_N ? median(hit.map((l) => l.r)) : NaN, restMedR: median(rest.map((l) => l.r)), costYou: costs(hit, rest) };
  }
  function profile(trades, rp, now = Date.now(), rel = NaN) {
    annotate(trades, rp.buys);
    const done = rp.buys.filter((l) => l.exitTs !== null && l.exitTs < now && Number.isFinite(l.r));
    const out = {};
    for (const s of SIGNALS) out[s.id] = record(rp.buys, done, s.test);
    const bi = BANDS.findIndex(([lo, hi]) => rel > lo && rel <= hi);
    if (bi >= 0) {
      const inBand = done.filter((l) => l.flagged && l.rel > BANDS[bi][0] && l.rel <= BANDS[bi][1]);
      out.chase.band = { label: BANDS[bi][2], closed: inBand.length, lost: inBand.filter((l) => l.pnl < 0).length, usd: sumPnl(inBand) };
    } else out.chase.band = null;
    const above = (T) => (l) => l.addon && l.rel > T;
    out.chase.calm = done.length >= 10 && !CALM_TS.some((T) => costs(done.filter(above(T)), done.filter((l) => !above(T)(l))));
    return out;
  }

  const api = { wilson, median, annotate, SIGNALS, KNOBS, setThresholds, threshold: k, MIN_N, mirror, GUARD_DEFAULTS, modesOf, guards, pending, landed, profile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SophrMind = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
