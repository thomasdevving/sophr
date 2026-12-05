// Mental-game patterns on Solana wallets: behaviour change against the wallet's OWN baseline,
// measured point-in-time (only what happened before each buy), with the extension's core for outcomes.
// usage (cwd = tilt-research): node mental.js <tilt>/extension <dir> [<dir> ...] [--json out.json]
// Each <dir> is data/tilt/w, data/tilt/w2 or data/tilt/w3. Sets are reported separately.
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const jsonOut = args.includes('--json') ? args.splice(args.indexOf('--json'), 2)[1] : null;
const ext = path.resolve(args.shift());
const core = require(path.join(ext, 'src/core.js'));
const P = require(path.join(ext, 'src/mind.js'));
const created = fs.existsSync('data/tilt/pools_created.json') ? JSON.parse(fs.readFileSync('data/tilt/pools_created.json')) : {};
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

/** One pass over a wallet's trades: context for every buy. */
function features(trades, buys) {
  const units = new Map(), cost = new Map(), known = new Set(), dirty = new Set();
  const lastSell = new Map();
  const sizes = [], gaps = [], poolAges = [], hourCount = new Array(24).fill(0), dayCount = new Map();
  let nTrades = 0, lastTradeTs = -Infinity, sessStart = 0, sessPnl = 0;
  let lossStreak = 0, winStreak = 0, lastLoss = null, lastBuyTs = null, bi = 0;
  for (const t of trades) {
    if (t.ts - lastTradeTs > 30 * MIN) { sessStart = t.ts; sessPnl = 0; }
    lastTradeTs = t.ts;
    const tok = t.token;
    if (t.kind === 'sell') {
      if (!known.has(tok)) { dirty.add(tok); } else {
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
      const medSize = sizes.length >= 10 ? median(sizes.slice(-50)) : NaN;
      const medGap = gaps.length >= 10 ? median(gaps.slice(-50)) : NaN;
      const medPoolAge = poolAges.length >= 10 ? median(poolAges.slice(-50)) : NaN;
      const c = created[t.pool], poolAge = c ? t.ts - Date.parse(c) : NaN;
      const ls = lastSell.get(tok);
      const prev3 = sizes.slice(-2).concat([t.usd]);
      const days = [...dayCount.values()];
      const last24 = buys.slice(0, bi - 1).filter((b) => b.ts > t.ts - DAY).length;
      const hourShare = nTrades >= 100 ? hourCount[new Date(t.ts).getUTCHours()] / nTrades : NaN;
      l.m = {
        sizeX: t.usd / medSize, gapX: lastBuyTs === null ? NaN : (t.ts - lastBuyTs) / medGap,
        sinceLoss: lastLoss ? t.ts - lastLoss.ts : Infinity, lossRel: lastLoss ? lastLoss.usd / medSize : 0, lossTok: lastLoss ? lastLoss.token : null,
        lossStreak, winStreak, rising: prev3.length === 3 && prev3[0] < prev3[1] && prev3[1] < prev3[2],
        sessPnlX: sessPnl / medSize, sessHours: (t.ts - sessStart) / HOUR,
        poolAge, medPoolAge, last24, medDay: days.length >= 5 ? median(days) : NaN, hourShare,
        sameTokSell: ls ? { since: t.ts - ls.ts, loss: ls.pnl < 0, above: t.px / ls.px } : null,
      };
      if (!known.has(tok) && !dirty.has(tok)) known.add(tok);
      units.set(tok, (units.get(tok) || 0) + t.units); cost.set(tok, (cost.get(tok) || 0) + t.usd);
      if (lastBuyTs !== null) gaps.push(t.ts - lastBuyTs);
      lastBuyTs = t.ts; sizes.push(t.usd); if (Number.isFinite(poolAge)) poolAges.push(poolAge);
      const dk = Math.floor(t.ts / DAY); dayCount.set(dk, (dayCount.get(dk) || 0) + 1);
    }
    hourCount[new Date(t.ts).getUTCHours()]++; nTrades++;
  }
}

const M = (f) => (l) => !!l.m && f(l.m, l);
const PAT = [
  { id: 'chase', group: 'control', label: 'Adding to a winner (shipped rule)', test: (l) => l.flagged },
  { id: 'revengeNaive', group: 'loss', label: 'Any buy ≤30 min after a losing sell (old test)', test: M((m) => m.sinceLoss <= 30 * MIN) },
  { id: 'revengeSize', group: 'loss', label: 'Revenge: sizing up ≥1.5× within 30 min of a real loss', test: M((m) => m.sinceLoss <= 30 * MIN && m.lossRel >= 0.5 && m.sizeX >= 1.5) },
  { id: 'revengeFast', group: 'loss', label: 'Revenge: new token ≤3 min after a real loss', test: M((m, l) => m.sinceLoss <= 3 * MIN && m.lossRel >= 0.5 && m.lossTok !== l.token) },
  { id: 'speedUp', group: 'loss', label: 'Speeding up after a loss (gap <⅓ of usual)', test: M((m) => m.sinceLoss <= 30 * MIN && m.gapX <= 0.33) },
  { id: 'getEven', group: 'loss', label: 'Getting even: re-buying a token you just lost on (≤60 min)', test: M((m) => m.sameTokSell && m.sameTokSell.loss && m.sameTokSell.since <= HOUR) },
  { id: 'whipsaw', group: 'loss', label: 'Panic out, FOMO back: sold at a loss, rebuy higher ≤30 min', test: M((m) => m.sameTokSell && m.sameTokSell.loss && m.sameTokSell.since <= 30 * MIN && m.sameTokSell.above > 1) },
  { id: 'martingale', group: 'loss', label: 'Martingale: rising size over 3 buys on a losing streak', test: M((m) => m.lossStreak >= 2 && m.rising && m.sizeX >= 1.5) },
  { id: 'degenShift', group: 'loss', label: 'Riskier after a loss: pool <1 h old, usual >6 h', test: M((m) => m.sinceLoss <= HOUR && m.poolAge < HOUR && m.medPoolAge > 6 * HOUR) },
  { id: 'tiltSession', group: 'session', label: 'Session underwater by more than a usual buy', test: M((m) => m.sessPnlX <= -1) },
  { id: 'tiltSessionDeep', group: 'session', label: 'Session underwater by 3× a usual buy', test: M((m) => m.sessPnlX <= -3) },
  { id: 'longSession', group: 'session', label: 'Buying 3 h+ into a session', test: M((m) => m.sessHours >= 3) },
  { id: 'overtradeDay', group: 'session', label: 'Overtrading: 24 h buys ≥3× your usual day', test: M((m) => m.last24 >= 3 * m.medDay) },
  { id: 'offHours', group: 'session', label: 'Off-rhythm: an hour you rarely trade (<2%)', test: M((m) => m.hourShare < 0.02) },
  { id: 'houseMoney', group: 'win', label: 'House money: up in session, size ≥2×', test: M((m) => m.sessPnlX >= 1 && m.sizeX >= 2) },
  { id: 'hotHand', group: 'win', label: 'Hot hand: 3+ wins in a row, size ≥2×', test: M((m) => m.winStreak >= 3 && m.sizeX >= 2) },
];
const tiltSignals = ['revengeSize', 'revengeFast', 'speedUp', 'getEven', 'martingale', 'degenShift', 'tiltSessionDeep', 'overtradeDay', 'offHours'];
PAT.push({ id: 'tiltScore2', group: 'combo', label: '2+ mental-game signals at once', test: (l) => tiltSignals.filter((id) => PAT.find((p) => p.id === id).test(l)).length >= 2 });

const dd = (lots, w) => { let c = 0, pk = 0, m = 0; for (const l of lots) { c += l.pnl * w(l); pk = Math.max(pk, c); m = Math.max(m, pk - c); } return m; };
function beatOf(lots, hit) {
  const A = lots.reduce((s, l) => s + l.pnl, 0), C = lots.reduce((s, l) => s + l.usd, 0);
  const Cp = lots.reduce((s, l) => s + (hit(l) ? 0 : l.usd), 0), k = C > 0 ? Cp / C : 1;
  const R = lots.reduce((s, l) => s + (hit(l) ? 0 : l.pnl), 0);
  return { both: R > k * A && dd(lots, (l) => (hit(l) ? 0 : 1)) < k * dd(lots, () => 1), usd: R > k * A };
}

function run(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const acc = Object.fromEntries(PAT.map((p) => [p.id, { touched: 0, both: 0, usd: 0, lots: 0, hits: 0, hitR: [], restR: [], paired: 0, worse: 0, diffs: [], incT: 0, inc: 0 }]));
  const behav = { n: 0, bigger: 0, faster: 0, sizeRatio: [], gapRatio: [] };
  const inter = Object.fromEntries(PAT.filter((p) => p.group !== 'control').map((p) => [p.id, { paired: 0, worse: 0, diffs: [], withR: [], withoutR: [] }]));
  let wallets = 0;
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f)));
    if (j.capped || !j.pnl || !j.pnl.length) continue;
    const tr = core.normalizeTrades(j.trades, j.pnl);
    const ex = core.tokenExits(tr, j.pnl);
    const rp = core.replay(tr, ex, { mode: 'block' });
    features(tr, rp.buys);
    const lots = rp.scored.slice().sort((a, b) => a.ts - b.ts);
    if (lots.length < 5) continue;
    wallets++;
    // does behaviour change after a real loss? (wallet's own post-loss buys vs its other buys)
    const post = rp.buys.filter((l) => l.m && l.m.sinceLoss <= 30 * MIN && l.m.lossRel >= 0.5 && Number.isFinite(l.m.sizeX));
    const other = rp.buys.filter((l) => l.m && !(l.m.sinceLoss <= 30 * MIN) && Number.isFinite(l.m.sizeX));
    if (post.length >= 5 && other.length >= 5) {
      behav.n++;
      const sr = median(post.map((l) => l.m.sizeX)) / median(other.map((l) => l.m.sizeX));
      const gr = median(post.map((l) => l.m.gapX)) / median(other.map((l) => l.m.gapX));
      behav.sizeRatio.push(sr); behav.gapRatio.push(gr);
      if (sr > 1) behav.bigger++; if (gr < 1) behav.faster++;
    }
    // interaction: among chase buys, are the ones made in this state worse?
    const ch = lots.filter((l) => l.flagged);
    for (const p of PAT) {
      if (p.group === 'control') continue;
      const it = inter[p.id], w = ch.filter(p.test), wo = ch.filter((l) => !p.test(l));
      for (const l of w) it.withR.push(l.r); for (const l of wo) it.withoutR.push(l.r);
      if (w.length >= 2 && wo.length >= 2) { it.paired++; const d = median(w.map((l) => l.r)) - median(wo.map((l) => l.r)); it.diffs.push(d); if (d < 0) it.worse++; }
    }
    for (const p of PAT) {
      const a = acc[p.id], hit = lots.filter(p.test), rest = lots.filter((l) => !p.test(l));
      a.lots += lots.length; a.hits += hit.length;
      for (const l of hit) a.hitR.push(l.r); for (const l of rest) a.restR.push(l.r);
      if (hit.length >= 3 && rest.length >= 3) { a.paired++; const d = median(hit.map((l) => l.r)) - median(rest.map((l) => l.r)); a.diffs.push(d); if (d < 0) a.worse++; }
      if (!hit.length) continue;
      a.touched++; const b = beatOf(lots, p.test); a.both += b.both; a.usd += b.usd;
      // on top of the shipped rule: chase buys already blocked, does blocking this too beat trading smaller?
      const after = lots.filter((l) => !l.flagged);
      if (p.id !== 'chase' && after.length >= 5 && after.some(p.test)) { a.incT++; a.inc += beatOf(after, p.test).both; }
    }
  }
  return { dir, wallets, acc, behav, inter };
}

const pc = (x) => (Number.isFinite(x) ? (x * 100).toFixed(0) + '%' : '—');
const sets = args.map(run);
const out = [];
for (const s of sets) {
  const b = s.behav;
  console.log(`\n=== ${s.dir}: ${s.wallets} wallets (>=5 scored lots)`);
  console.log(`behaviour after a real loss (wallets with >=5 such buys: ${b.n}): bigger buys in ${pc(b.bigger / b.n)} (median size ratio ${median(b.sizeRatio).toFixed(2)}×), faster in ${pc(b.faster / b.n)} (median gap ratio ${median(b.gapRatio).toFixed(2)}×)`);
  console.log('pattern'.padEnd(16), 'wallets hit', 'lots', ' medR hit/rest', '  paired worse', ' beat (95% CI)   beat$  on top of chase');
  for (const p of PAT) {
    const a = s.acc[p.id], w = P.wilson(a.both, a.touched), pw = P.wilson(a.worse, a.paired);
    const row = { set: path.basename(s.dir), id: p.id, group: p.group, label: p.label, wallets: s.wallets, touched: a.touched, coverage: a.touched / s.wallets, lotShare: a.hits / a.lots,
      hitMedianR: median(a.hitR), restMedianR: median(a.restR), paired: a.paired, worseShare: a.worse / a.paired, worseLo: pw.lo, worseHi: pw.hi, medianDiff: median(a.diffs),
      beat: a.both / a.touched, beatLo: w.lo, beatHi: w.hi, beatUsd: a.usd / a.touched, incBeat: a.inc / a.incT, incN: a.incT };
    out.push(row);
    console.log(p.id.padEnd(16), pc(row.coverage).padStart(5), String(a.touched).padStart(4), pc(row.lotShare).padStart(5), `${pc(row.hitMedianR)}/${pc(row.restMedianR)}`.padStart(12),
      `${pc(row.worseShare)} of ${a.paired}`.padStart(12), `${pc(row.beat)} (${pc(w.lo)}–${pc(w.hi)})`.padStart(16), pc(row.beatUsd).padStart(6), `${pc(row.incBeat)} of ${a.incT}`.padStart(14));
  }
}
for (const s of sets) {
  console.log(`\n--- ${s.dir}: chase buys made IN the state vs chase buys outside it ---`);
  for (const id in s.inter) {
    const it = s.inter[id], w = P.wilson(it.worse, it.paired);
    out.push({ set: path.basename(s.dir), id, kind: 'interaction', withMedR: median(it.withR), withoutMedR: median(it.withoutR), nWith: it.withR.length, paired: it.paired, worseShare: it.worse / it.paired, worseLo: w.lo, worseHi: w.hi, medianDiff: median(it.diffs) });
    console.log(id.padEnd(16), `chase lots in state ${String(it.withR.length).padStart(5)}`, `medR ${pc(median(it.withR))} vs ${pc(median(it.withoutR))}`.padEnd(20), `worse in ${pc(it.worse / it.paired)} of ${it.paired} wallets (${pc(w.lo)}–${pc(w.hi)})`, `median gap ${pc(median(it.diffs))}`);
  }
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
