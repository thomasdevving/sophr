# Mental-game patterns: expectations frozen before holdout (w2) and fresh wallets (w3)

Written 2026-12-05T00:50Z, after looking only at the dev wallets (data/tilt/w, 217 evaluated).
Code: src/mental.js (sha256 prefix 8fca4d39d54e2112); pattern definitions in that file are frozen.

Metric: per wallet with >= 5 scored lots, block the pattern's buys; beat = PnL above same-capital "trade smaller"
AND lower drawdown, among touched wallets. Pass bar (same as the main study): beat >= 60%.

Expectations:
1. Behaviour change after a real loss (loss >= half a usual buy): most wallets buy faster (median gap ratio < 1 in > 50% of wallets).
2. No mental-game pattern reaches 60% beat when blocked on its own. Closest on dev: longSession 56%, tiltSessionDeep 51%.
3. On top of the shipped chase rule, no pattern reaches 60% (dev: all <= 44%).
4. Chase buys made while overtrading are worse than the same wallet's other chase buys in > 50% of wallets (dev 61%, CI 50-71%).
5. The control still holds: chase >= 60% beat.
