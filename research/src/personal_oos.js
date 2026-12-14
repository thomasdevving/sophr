// Does "this habit cost YOU money" (found in your own past) predict that blocking it pays later?
// Per wallet with >= 10 scored lots: first 60% of scored lots by time = your history, last 40% = later.
// A signal is "costly for you" in the history when it has >= 5 scored hits and
//   loose:  median r of hits < median r of your other buys
//   strict: that gap is >= 10 points AND the hits lost money in total
// Later part: block that signal and score with the main metric (beat = R > U and DD_R < DD_U).
// usage (cwd = tilt-research): node src/personal_oos.js <tilt>/extension <dir> [<dir> ...]
const fs = require('fs');
const path = require('path');
const { pastAt } = require('./pit.js');
const args = process.argv.slice(2);
const habitsOut = args.includes('--habits') ? args.splice(args.indexOf('--habits'), 2)[1] : null;
const SETNAME = { w: 'dev', w2: 'holdout', w3: 'fresh' };
const personal = {};
const ext = path.resolve(args.shift());
const core = require(path.join(ext, 'src/core.js'));
const Mind = require(path.join(ext, 'src/mind.js'));
const { median, wilson, SIGNALS } = Mind;

const dd = (lots, w) => { let c = 0, pk = 0, m = 0; for (const l of lots) { c += l.pnl * w(l); pk = Math.max(pk, c); m = Math.max(m, pk - c); } return m; };
function beatOf(lots, hit) {
  if (!lots.some(hit)) return null;
  const A = lots.reduce((s, l) => s + l.pnl, 0), C = lots.reduce((s, l) => s + l.usd, 0);
  const Cp = lots.reduce((s, l) => s + (hit(l) ? 0 : l.usd), 0), k = C > 0 ? Cp / C : 1;
  const R = lots.reduce((s, l) => s + (hit(l) ? 0 : l.pnl), 0);
  return R > k * A && dd(lots, (l) => (hit(l) ? 0 : 1)) < k * dd(lots, () => 1);
}
const T = () => ({ n: 0, k: 0 });
const add = (t, b) => { if (b === null) return; t.n++; t.k += b; };

for (const dir of args) {
  const acc = Object.fromEntries(SIGNALS.map((s) => [s.id, { loose: T(), strict: T(), notLoose: T(), everyone: T(), found: 0, foundStrict: 0 }]));
  let wallets = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f))); } catch (e) { continue; }
    if (j.capped || !j.pnl || !j.pnl.length) continue;
    const tr = core.normalizeTrades(j.trades, j.pnl);
    const rp = core.replay(tr, core.tokenExits(tr, j.pnl), { mode: 'block' });
    Mind.annotate(tr, rp.buys);
    const lots = rp.scored.slice().sort((a, b) => a.ts - b.ts);
    if (lots.length < 10) continue;
    const cut = Math.floor(lots.length * 0.6), later = lots.slice(cut);
    // the history as it stood when the later part began (no exits or prices from after that): see pit.js
    const past = pastAt(core, Mind, tr, lots, later[0].ts);
    if (later.length < 5) continue;
    wallets++;
    for (const s of SIGNALS) {
      const a = acc[s.id], hits = past.filter(s.test), rest = past.filter((l) => !s.test(l));
      const b = beatOf(later, s.test);
      add(a.everyone, b);
      const gap = hits.length >= 5 && rest.length ? median(hits.map((l) => l.r)) - median(rest.map((l) => l.r)) : NaN;
      const loose = gap < 0, strict = gap <= -0.10 && hits.reduce((x, l) => x + l.pnl, 0) < 0;
      if (loose) { a.found++; add(a.loose, b); } else add(a.notLoose, b);
      if (strict) { a.foundStrict++; add(a.strict, b); }
    }
  }
  const pc = (t) => { if (!t.n) return '—'.padStart(18); const w = wilson(t.k, t.n); return `${Math.round(100 * t.k / t.n)}% (${Math.round(100 * w.lo)}–${Math.round(100 * w.hi)}) n=${t.n}`.padStart(18); };
  console.log(`\n=== ${path.basename(dir)}: ${wallets} wallets with >= 10 scored lots`);
  console.log('signal'.padEnd(16), 'everyone'.padStart(18), 'cost you (loose)'.padStart(18), 'not flagged'.padStart(18), 'cost you (strict)'.padStart(18));
  for (const s of SIGNALS) { const a = acc[s.id]; console.log(s.id.padEnd(16), pc(a.everyone), pc(a.loose), pc(a.notLoose), pc(a.strict)); }
  for (const s of SIGNALS) {
    const t = acc[s.id].strict, w = wilson(t.k, t.n), name = SETNAME[path.basename(dir)] || path.basename(dir);
    (personal[s.id] = personal[s.id] || {})[name] = { beat: +(t.k / t.n || 0).toFixed(4), lo: +(w.lo || 0).toFixed(4), hi: +(w.hi || 0).toFixed(4), n: t.n };
  }
}
// add the strict "cost you" result to the extension's habits.js as `personal`
if (habitsOut) {
  const src = fs.readFileSync(habitsOut, 'utf8'), g = {};
  new Function('globalThis', src)(g);
  g.SOPHR_HABITS.personal = personal;
  g.SOPHR_HABITS.personalRule = 'history = first 60% of a wallet\'s scored buys; flagged when >= 5 hits, their median return >= 10 points below the rest, and a net loss; then blocked in the last 40%';
  fs.writeFileSync(habitsOut, src.split('\n')[0] + '\nglobalThis.SOPHR_HABITS = ' + JSON.stringify(g.SOPHR_HABITS, null, 1) + ';\n');
  console.log('wrote personal results to', habitsOut);
}
