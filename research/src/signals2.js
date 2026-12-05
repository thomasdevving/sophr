// Signals round 2 (see results/signals2_prereg.md): new buy-time habits scored with the block metric,
// plus exit insight. Point-in-time: every feature uses only what was known at that trade.
// usage (cwd = tilt-research): node src/signals2.js <tilt>/extension <dir> [<dir> ...] [--json out.json]
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const jsonOut = args.includes('--json') ? args.splice(args.indexOf('--json'), 2)[1] : null;
const ext = path.resolve(args.shift());
const core = require(path.join(ext, 'src/core.js'));
const { wilson } = require(path.join(ext, 'src/mind.js'));
const created = JSON.parse(fs.readFileSync('data/tilt/pools_created.json'));
const OH = 'data/tilt/ohlcv';
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

// 5-minute candles [start s, o, h, l, c, v], cached per wallet
function candles(cache, pool, token) {
  const k = pool + '__' + token;
  if (!cache.has(k)) { const f = path.join(OH, k + '.json'); let c = null; try { c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null; } catch (e) { c = null; } cache.set(k, c && c.length ? c : null); }
  return cache.get(k);
}
const closedBy = (c, T) => { let lo = 0, hi = c.length - 1, i = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m][0] <= T - 300) { i = m; lo = m + 1; } else hi = m - 1; } return i; };

function market(c, ts, px) {
  if (!c) return null;
  const T = ts / 1000, first = c[0][0];
  const out = { knife: NaN, top: NaN, fade: NaN, vol24: NaN };
  if (first <= T - 3600) { const i = closedBy(c, T - 3600); if (i >= 0) out.knife = px / c[i][4]; }
  if (first <= T - 6 * 3600) {
    let hi = -Infinity, lo = Infinity;
    for (const b of c) { if (b[0] >= T - 6 * 3600 && b[0] <= T - 300) { hi = Math.max(hi, b[2]); lo = Math.min(lo, b[3]); } }
    if (hi > 0 && lo > 0) out.top = { hiX: px / hi, loX: px / lo };
  }
  if (first <= T - DAY / 1000 + 600) {
    let v24 = 0, v1 = 0;
    for (const b of c) { if (b[0] >= T - 86400 && b[0] <= T - 300) { v24 += b[5]; if (b[0] >= T - 3600) v1 += b[5]; } }
    out.vol24 = v24; out.fade = v24 > 0 ? v1 / (v24 / 24) : NaN;
  }
  return out;
}
// price ~45 min after T (last bar closed by T+45m), only if the candles reach that far
function priceAfter(c, Tms, mins) {
  if (!c) return NaN; const T = Tms / 1000 + mins * 60, i = closedBy(c, T);
  return i >= 0 && c[i][0] > Tms / 1000 - 300 && c[c.length - 1][0] >= T - 600 ? c[i][4] : NaN;
}

function features(trades, buys, cache) {
  const units = new Map(), cost = new Map(), opened = new Map(), lastSell = new Map(), sizes = [], recent = [];
  const sells = [];
  let bi = 0;
  for (const t of trades) {
    const tok = t.token;
    if (t.kind === 'sell') {
      const u = units.get(tok) || 0;
      if (u > 0) {
        const q = Math.min(t.units, u), basis = (cost.get(tok) || 0) * (q / u), pnl = q * t.px - basis;
        sells.push({ ts: t.ts, px: t.px, pnl, usd: q * t.px, held: t.ts - opened.get(tok), pool: t.pool, token: tok });
        units.set(tok, u - q); cost.set(tok, (cost.get(tok) || 0) - basis);
        if (u - q <= u * 1e-6) opened.delete(tok);
        lastSell.set(tok, { ts: t.ts, px: t.px, pnl });
      }
      continue;
    }
    const l = buys[bi++];
    l.pool = t.pool;
    const u = units.get(tok) || 0, avg = u > 0 ? (cost.get(tok) || 0) / u : NaN;
    const medSize = sizes.length >= 10 ? median(sizes.slice(-50)) : NaN;
    while (recent.length && recent[0].ts < t.ts - HOUR) recent.shift();
    const ls = lastSell.get(tok), c = created[t.pool];
    const mk = market(candles(cache, t.pool, tok), t.ts, t.px);
    l.f = {
      reBuyHigher: !!ls && ls.pnl > 0 && t.ts - ls.ts <= DAY && t.px > ls.px,
      avgDown: u > 0 && t.px < 0.7 * avg,
      bigBet: t.usd >= 3 * medSize,
      spray: new Set(recent.map((x) => x.token)).size >= 5,
      snipe: c ? t.ts - Date.parse(c) < 10 * MIN : false, poolKnown: !!c,
      mk,
    };
    recent.push({ ts: t.ts, token: tok });
    sizes.push(t.usd);
    if (!(u > 0)) opened.set(tok, t.ts);
    units.set(tok, u + t.units); cost.set(tok, (cost.get(tok) || 0) + t.usd);
  }
  return sells;
}

const F = (f) => (l) => !!l.f && f(l.f);
const K = (f) => (l) => !!(l.f && l.f.mk) && f(l.f.mk);
const SIG = [
  { id: 'chase', fam: 'control', test: (l) => l.flagged },
  { id: 'reBuyHigher', fam: 'wallet', test: F((f) => f.reBuyHigher) },
  { id: 'avgDown', fam: 'wallet', test: F((f) => f.avgDown) },
  { id: 'bigBet', fam: 'wallet', test: F((f) => f.bigBet) },
  { id: 'spray', fam: 'wallet', test: F((f) => f.spray) },
  { id: 'snipe', fam: 'pool', test: F((f) => f.snipe) },
  { id: 'knife', fam: 'market', test: K((m) => m.knife <= 0.7) },
  { id: 'nearTop', fam: 'market', test: K((m) => m.top && m.top.hiX >= 0.95 && m.top.loX >= 2) },
  { id: 'fading', fam: 'market', test: (l) => !!(l.f && l.f.mk) && l.f.mk.fade < 0.25 && created[l.pool] && l.ts - Date.parse(created[l.pool]) >= DAY },
  { id: 'thin', fam: 'market', test: K((m) => Number.isFinite(m.vol24) && m.vol24 < 20000) },
];

const dd = (lots, w) => { let c = 0, pk = 0, m = 0; for (const l of lots) { c += l.pnl * w(l); pk = Math.max(pk, c); m = Math.max(m, pk - c); } return m; };
function beatOf(lots, hit) {
  const A = lots.reduce((s, l) => s + l.pnl, 0), C = lots.reduce((s, l) => s + l.usd, 0);
  const Cp = lots.reduce((s, l) => s + (hit(l) ? 0 : l.usd), 0), k = C > 0 ? Cp / C : 1;
  const R = lots.reduce((s, l) => s + (hit(l) ? 0 : l.pnl), 0);
  return R > k * A && dd(lots, (l) => (hit(l) ? 0 : 1)) < k * dd(lots, () => 1);
}

function run(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const acc = Object.fromEntries(SIG.map((p) => [p.id, { touched: 0, beat: 0, lots: 0, hits: 0, hitR: [], restR: [], incT: 0, inc: 0 }]));
  const ex = { disp: [], qLoss: { n: 0, better: 0, ratio: [] }, qWin: { n: 0, better: 0, ratio: [] } };
  let wallets = 0, mkLots = 0, allLots = 0;
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f))); } catch (e) { continue; }
    if (j.capped || !j.pnl || !j.pnl.length) continue;
    const tr = core.normalizeTrades(j.trades, j.pnl);
    const rp = core.replay(tr, core.tokenExits(tr, j.pnl), { mode: 'block' });
    const cache = new Map();
    const sells = features(tr, rp.buys, cache);
    const lots = rp.scored.slice().sort((a, b) => a.ts - b.ts);
    if (lots.length < 5) continue;
    wallets++; allLots += lots.length; mkLots += lots.filter((l) => l.f && l.f.mk).length;
    for (const p of SIG) {
      const a = acc[p.id], hit = lots.filter(p.test);
      a.lots += lots.length; a.hits += hit.length;
      for (const l of lots) (p.test(l) ? a.hitR : a.restR).push(l.r);
      if (!hit.length) continue;
      a.touched++; a.beat += beatOf(lots, p.test);
      const after = lots.filter((l) => !l.flagged);
      if (p.id !== 'chase' && after.length >= 5 && after.some(p.test)) { a.incT++; a.inc += beatOf(after, p.test); }
    }
    // exits
    const win = sells.filter((s) => s.pnl > 0), lose = sells.filter((s) => s.pnl < 0);
    if (win.length >= 5 && lose.length >= 5) ex.disp.push(median(lose.map((s) => s.held)) / median(win.map((s) => s.held)));
    for (const [key, set] of [['qLoss', lose], ['qWin', win]]) {
      let now = 0, later = 0, n = 0;
      for (const s of set) {
        if (!(s.held <= 15 * MIN)) continue;
        const p45 = priceAfter(candles(cache, s.pool, s.token), s.ts, 45);
        if (!Number.isFinite(p45)) continue;
        n++; now += s.usd; later += s.usd * (p45 / s.px); ex[key].ratio.push(p45 / s.px);
      }
      if (n >= 3) { ex[key].n++; if (later > now) ex[key].better++; }
    }
  }
  return { dir, wallets, acc, ex, mkShare: mkLots / allLots };
}

const pc = (x) => (Number.isFinite(x) ? (x * 100).toFixed(0) + '%' : '—');
const out = [];
for (const dir of args) {
  const s = run(dir), set = path.basename(dir);
  console.log(`\n=== ${set}: ${s.wallets} wallets, ${pc(s.mkShare)} of scored lots have candles`);
  console.log('signal'.padEnd(12), 'touched', ' lots', '  medR hit/rest', '   beat (95% CI)', '  on top of chase');
  for (const p of SIG) {
    const a = s.acc[p.id], w = wilson(a.beat, a.touched), wi = wilson(a.inc, a.incT);
    const row = { set, id: p.id, fam: p.fam, wallets: s.wallets, touched: a.touched, lotShare: a.hits / a.lots, hitMedR: median(a.hitR), restMedR: median(a.restR), beat: a.beat / a.touched, lo: w.lo, hi: w.hi, incBeat: a.inc / a.incT, incN: a.incT, incLo: wi.lo };
    out.push(row);
    console.log(p.id.padEnd(12), String(a.touched).padStart(6), pc(row.lotShare).padStart(5), `${pc(row.hitMedR)}/${pc(row.restMedR)}`.padStart(14), `${pc(row.beat)} (${pc(w.lo)}–${pc(w.hi)})`.padStart(17), `${pc(row.incBeat)} of ${a.incT}`.padStart(16));
  }
  const d = s.ex.disp, ql = s.ex.qLoss, qw = s.ex.qWin;
  const exr = { set, kind: 'exits', dispWallets: d.length, dispOver1: d.filter((x) => x > 1).length / d.length, dispMedian: median(d),
    quickLossWallets: ql.n, quickLossHoldBetter: ql.better / ql.n, quickLossMedRatio: median(ql.ratio), quickWinWallets: qw.n, quickWinHoldBetter: qw.better / qw.n, quickWinMedRatio: median(qw.ratio) };
  out.push(exr);
  console.log(`exits: losers held longer than winners in ${pc(exr.dispOver1)} of ${d.length} wallets (median ratio ${exr.dispMedian.toFixed(2)}×)`);
  console.log(`  quick loss-sells (≤15 min): holding 45 min more would have paid in ${pc(exr.quickLossHoldBetter)} of ${ql.n} wallets, median price after/sell ${exr.quickLossMedRatio.toFixed(2)}×`);
  console.log(`  quick profit-sells (≤15 min): holding 45 min more would have paid in ${pc(exr.quickWinHoldBetter)} of ${qw.n} wallets, median price after/sell ${exr.quickWinMedRatio.toFixed(2)}×`);
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
