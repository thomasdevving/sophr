# Tilt

**Stop chasing your own winners.** Tilt is a Solana trading guard. It warns you before you add to a memecoin you already hold at a price far above your first entry. That is the one "tilt" habit that cost traders money out-of-sample in our study.

Built for Superteam Earn × Coingecko "Long Tail: Trading". All data comes from the Coingecko on-chain API.

## The finding
We tested 10 pre-registered tilt states, 7 interventions, a pooled union and a small decision tree on a dev set. We then validated on 612 independent holdout wallets against the honest baseline: **"just trade smaller" with the same capital**.
- Averaging down, oversized trades, losing streaks, revenge trades, burst trading and pump-chasing **do not** beat that baseline.
- **Adding to a position more than 10% above your first entry does.**
  - Those buys return a median −53%, against −6% for the same traders' other buys.
  - Blocking them beats "just trade smaller" on both PnL and drawdown in **67%** of wallets, by +2.9 points on deployed capital (95% CI +2.4…+3.3).
  - The result survives removing the top 1% of moonshots.
- **Placebo checks fail as they should.** Neutral add-ons, averaging down and random buys at the same rate all do no better than the baseline.
- **The effect grows with distance from entry:** −29% at 1.1–1.5×, −50% at 1.5–2×, −83% above 2×.

The full protocol, all recipes tested, three documented deviations and the caveats are in [RESULTS.md](RESULTS.md). The original brief is in [BRIEF.md](BRIEF.md).

## The extension
See [extension/README.md](extension/README.md).
1. Load `extension/` unpacked in Chrome and add a Coingecko key.
2. On wallet-signed dApps (Jupiter and others), a card appears before the wallet popup.
3. On Axiom (embedded wallet, no popup), a watcher notifies you seconds after a pyramid buy lands.
4. **Replay** plays back a wallet's 90 days and shows what Tilt would have caught.

## Repo
```
src/          research pipeline (Python): fetch, build lots, search, validate, robustness, report
results/      aggregate CSVs (no wallet addresses)
extension/    Chrome MV3 extension; src/core.js is the JS port of the research logic (625/625 parity)
RESULTS.md    pre-registration, deviations, every tested recipe, verdict, caveats, product spec
```
Never committed: API keys (`.env`), raw wallet data (`data/`).
