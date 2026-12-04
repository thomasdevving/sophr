// Parity check: JS core vs the Python research pipeline on local research data (data/ is gitignored).
// usage: node extension/test/parity.js data/tilt/parity_expected.json
const fs = require('fs');
const core = require('../src/core.js');
const exp = JSON.parse(fs.readFileSync(process.argv[2]));
let bad = 0;
for (const e of exp) {
  const j = JSON.parse(fs.readFileSync(e.file));
  const tr = core.normalizeTrades(j.trades, j.pnl);
  const ex = core.tokenExits(tr, j.pnl);
  const rp = core.replay(tr, ex, { mode: 'block' });
  const s = rp.scored;
  const A = s.reduce((a, l) => a + l.pnl, 0), R = s.reduce((a, l) => a + (l.flagged ? 0 : l.pnl), 0);
  const got = { lots: s.length, flagged: s.filter((l) => l.flagged).length, A, R };
  const ok = got.lots === e.lots && got.flagged === e.flagged && Math.abs(A - e.A) <= 1e-6 * Math.max(1, Math.abs(e.A)) + 0.01 && Math.abs(R - e.R) <= 1e-6 * Math.max(1, Math.abs(e.R)) + 0.01;
  if (!ok) { bad++; console.log('MISMATCH', e.wid, JSON.stringify(e), JSON.stringify(got)); }
}
console.log(`${exp.length - bad}/${exp.length} wallets match`);
process.exit(bad ? 1 : 0);
