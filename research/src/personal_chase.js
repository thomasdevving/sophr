// Personal chase threshold (see results/personal_chase_prereg.md).
// usage (cwd = tilt-research): node src/personal_chase.js <tilt>/extension <dir> [<dir> ...]
const fs = require('fs');
const path = require('path');
const { pastAt } = require('./pit.js');
const args = process.argv.slice(2);
const ext = path.resolve(args.shift());
const core = require(path.join(ext, 'src/core.js'));
const { median, wilson } = require(path.join(ext, 'src/mind.js'));
const TS = [1.0, 1.1, 1.25, 1.5, 2.0];
const hitAt = (T) => (l) => l.addon && l.rel > T;

const dd = (lots, w) => { let c = 0, pk = 0, m = 0; for (const l of lots) { c += l.pnl * w(l); pk = Math.max(pk, c); m = Math.max(m, pk - c); } return m; };
function score(lots, hit) {
  if (!lots.some(hit)) return null;
  const A = lots.reduce((s, l) => s + l.pnl, 0), C = lots.reduce((s, l) => s + l.usd, 0);
  const Cp = lots.reduce((s, l) => s + (hit(l) ? 0 : l.usd), 0), k = C > 0 ? Cp / C : 1;
  const R = lots.reduce((s, l) => s + (hit(l) ? 0 : l.pnl), 0);
  return { beat: R > k * A && dd(lots, (l) => (hit(l) ? 0 : 1)) < k * dd(lots, () => 1), R };
}
/** lowest T whose history hits are clearly costly, or null */
function personalT(past) {
  for (const T of TS) {
    const h = past.filter(hitAt(T)), rest = past.filter((l) => !hitAt(T)(l));
    if (h.length < 5 || !rest.length) continue;
    if (median(h.map((l) => l.r)) <= median(rest.map((l) => l.r)) - 0.10 && h.reduce((s, l) => s + l.pnl, 0) < 0) return T;
  }
  return null;
}

for (const dir of args) {
  const per = { n: 0, k: 0 }, glob = { n: 0, k: 0 }, h2h = { win: 0, lose: 0 }, chosen = {}, noT = { n: 0, k: 0 };
  let wallets = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f))); } catch (e) { continue; }
    if (j.capped || !j.pnl || !j.pnl.length) continue;
    const tr = core.normalizeTrades(j.trades, j.pnl);
    const rp = core.replay(tr, core.tokenExits(tr, j.pnl), { mode: 'block' });
    const lots = rp.scored.slice().sort((a, b) => a.ts - b.ts);
    if (lots.length < 10) continue;
    const cut = Math.floor(lots.length * 0.6), later = lots.slice(cut);
    // the history as it stood when the later part began (no exits or prices from after that): see pit.js
    const past = pastAt(core, null, tr, lots, later[0].ts);
    if (later.length < 5) continue;
    wallets++;
    const T = personalT(past);
    const g = score(later, hitAt(1.1));
    if (T === null) { if (g) { noT.n++; noT.k += g.beat; } continue; }
    chosen[T] = (chosen[T] || 0) + 1;
    const p = score(later, hitAt(T));
    if (p) { per.n++; per.k += p.beat; }
    if (g) { glob.n++; glob.k += g.beat; }
    const Rp = p ? p.R : later.reduce((s, l) => s + l.pnl, 0), Rg = g ? g.R : later.reduce((s, l) => s + l.pnl, 0);
    if (Rp > Rg + 1e-9) h2h.win++; else if (Rg > Rp + 1e-9) h2h.lose++;
  }
  const pc = (t) => { const w = wilson(t.k, t.n); return `${Math.round(100 * t.k / t.n)}% (${Math.round(100 * w.lo)}–${Math.round(100 * w.hi)}) n=${t.n}`; };
  const hw = wilson(h2h.win, h2h.win + h2h.lose);
  console.log(`\n=== ${path.basename(dir)}: ${wallets} wallets with >= 10 scored buys`);
  console.log('personal threshold chosen:', JSON.stringify(chosen), '| none:', wallets - Object.values(chosen).reduce((a, b) => a + b, 0));
  console.log('personal rule      ', pc(per));
  console.log('global 1.1, same   ', pc(glob));
  console.log(`head to head: personal keeps more PnL in ${Math.round(100 * hw.p)}% (${Math.round(100 * hw.lo)}–${Math.round(100 * hw.hi)}) of ${h2h.win + h2h.lose} wallets (ties excluded)`);
  console.log('no personal T, global 1.1:', pc(noT));
}
