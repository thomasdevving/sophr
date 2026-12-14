// Chase default for wallets whose history shows no costly chasing (see results/calm_chase_prereg.md).
// usage (cwd = tilt-research): node src/calm_chase.js <tilt>/extension <dir> [<dir> ...]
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
function beat(lots, hit) {
  if (!lots.some(hit)) return null;
  const A = lots.reduce((s, l) => s + l.pnl, 0), C = lots.reduce((s, l) => s + l.usd, 0);
  const Cp = lots.reduce((s, l) => s + (hit(l) ? 0 : l.usd), 0), k = C > 0 ? Cp / C : 1;
  const R = lots.reduce((s, l) => s + (hit(l) ? 0 : l.pnl), 0);
  return R > k * A && dd(lots, (l) => (hit(l) ? 0 : 1)) < k * dd(lots, () => 1);
}
/** costly: some T whose history hits have >= 5 scored, median >= 10 points below the rest, and a net loss */
function costly(past) {
  return TS.some((T) => {
    const h = past.filter(hitAt(T)), rest = past.filter((l) => !hitAt(T)(l));
    return h.length >= 5 && rest.length && median(h.map((l) => l.r)) <= median(rest.map((l) => l.r)) - 0.10 && h.reduce((s, l) => s + l.pnl, 0) < 0;
  });
}

for (const dir of args) {
  const G = { costly: { n: 0, k: 0 }, calm: { n: 0, k: 0 }, calmSeen: { n: 0, k: 0 }, calmThin: { n: 0, k: 0 } };
  const add = (t, b) => { if (b === null) return; t.n++; t.k += b; };
  let wallets = 0, nCalm = 0;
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
    const b = beat(later, hitAt(1.1));
    if (costly(past)) { add(G.costly, b); continue; }
    nCalm++;
    add(G.calm, b);
    add(past.filter(hitAt(1.0)).length >= 5 ? G.calmSeen : G.calmThin, b);
  }
  const pc = (t) => { if (!t.n) return '—'; const w = wilson(t.k, t.n); return `${Math.round(100 * t.k / t.n)}% (${Math.round(100 * w.lo)}–${Math.round(100 * w.hi)}) n=${t.n}`; };
  console.log(`\n=== ${path.basename(dir)}: ${wallets} wallets with >= 10 scored buys, ${nCalm} calm`);
  for (const [k, t] of Object.entries(G)) console.log(k.padEnd(10), pc(t), `k=${t.k}`);
  const c = G.calm, w = wilson(c.k, c.n);
  console.log(`bar (calm beat < 50% and upper < 60%): ${c.n && c.k / c.n < 0.5 && w.hi < 0.6 ? 'MET' : 'NOT MET'}`);
}
