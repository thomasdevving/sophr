// Point in time: a wallet's history as it stood at time T, for the "your own history" tests.
// The full replay scores every lot with exits up to the end of the data and marks what is left at today's price, so
// using its lots as "history" leaks the later part into the earlier one. Here the history is replayed from the trades
// before T only: exits after T do not count, and what was still held at T is marked at that token's last trade price
// before T. Tokens are limited to those the full replay scores (its data-quality filter).
function pastAt(core, Mind, trades, scored, T) {
  const tr = trades.filter((t) => t.ts < T);
  const rp = core.replay(tr, null, { eligibleOnly: false, mode: 'block' });
  if (Mind) Mind.annotate(tr, rp.buys);
  const toks = new Set(scored.map((l) => l.token));
  return rp.buys.filter((l) => toks.has(l.token)).sort((a, b) => a.ts - b.ts);
}
module.exports = { pastAt };
