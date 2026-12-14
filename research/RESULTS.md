# Tilt: results

## 1. Pre-registration (committed before any state-by-outcome analysis on the v3 data)

This section was written and committed before any recipe was evaluated. The only things looked at beforehand were feature distributions and the overall lot-return distribution. Outcomes were never split by state. Anything below this section that departs from it is flagged as a deviation.

### Data and unit
- **Wallets.** Dev set `w` holds about 450 random wallets. The holdout `w2` holds about 1,500 wallets, disjoint from `w`. Both were sampled from trending and new Solana pools, and both cover 5 Sep to 4 Dec 2026.
- **Exclusions.** A wallet is excluded if the trade-page cap is hit, it has more than 100 trades per active day, it has fewer than 20 trades, or the PnL endpoint returns nothing.
- **Unit: one buy trade (a lot).** A lot gets an outcome only if the token's whole buy history lies inside the window. Concretely, the first in-window trade is a buy, and the window buy dollars are within 20% of the PnL endpoint's `total_buy_usd`.
- **Outcome.** `r = V/px - 1`, where `V = (total_buy_usd + realized + unrealized PnL) / total_buy_token_amount`. Lot PnL is `usd * r`. Unrealized PnL is marked on 4 Dec 2026.
- **Features.** All features are computed only from the wallet's own trades before the buy, plus market data from before the buy (`src/build_buys.py`, `src/market_features.py`).
- **Time split.** Train is buys before 2026-11-02 00:00 UTC. Test is buys on or after that time.

### States (thresholds fixed now)
| id | state | definition at buy time |
|---|---|---|
| avgdown | averaging down | add-on to an open position at a price below 0.9× the episode's first buy price |
| pyramid | chasing own winner | add-on at a price above 1.1× the first buy price |
| big | oversized | size above 2× the trailing median of the wallet's last 50 buys (at least 5 earlier buys needed) |
| streak | losing streak | the last 3 or more closed positions were losses |
| revenge | revenge trade | a loss-making sell of a *different* token in the previous 30 minutes |
| loss24 | bleeding day | realized losses over the last 24 hours exceed 5× the trailing median buy size |
| burst | burst trading | 20 or more trades in the previous 60 minutes |
| pump1h | chasing a pump (short) | the token is up more than 50% versus 1 hour before the buy |
| pump24 | chasing a pump (day) | the token is up more than 200% versus 24 hours before, or versus the pool launch if younger |
| young | fresh launch | the pool is less than 1 hour old at the buy |

### Interventions
- `block`: the lot is not executed, so its PnL becomes 0.
- `capmed`: the lot size is capped to the trailing median size.
- `cap25`, `cap50`, `cap75`: the lot is executed at 25%, 50% or 75% of its size.
- `cool15`, `cool60`: the lot is executed with the same dollars 15 or 60 minutes later, at the real price from 5-minute pool OHLCV. The new return is `V/px_N - 1`. If no candle exists, the price is unchanged.

### Search space (at most 84 recipes)
1. 10 single states × 7 interventions, giving 70 recipes.
2. The union of every state whose dev-train mean effect has a 95% CI above 0, crossed with the 7 interventions, giving 7 recipes.
3. A depth-2 decision tree fitted on dev-train lots. The target is `r < -0.5`, with `min_samples_leaf=500`, and the inputs are the raw features. Leaves whose predicted rate is more than 10 percentage points above the base rate form the state. Crossed with the 7 interventions, this gives 7 recipes.

### Metrics, per wallet and evaluation set (wallets with at least 5 outcome lots)
- Actual PnL is `A = Σ usd·r`. Recipe PnL is `R`. Capital is `C = Σ usd`, and the recipe deploys `C'`.
- The scale factor is `k = C'/C`. The **same-capital uniform baseline** is `U = k·A`, with drawdown `k·DD_A`. For cooldowns, `C' = C`, so `U = A`.
- Drawdown `DD` is the maximum peak-to-trough drop of cumulative PnL, with each lot's PnL booked at its buy time.
- **Beat:** `R > U` and `DD_R < DD_U` (strict), among *touched* wallets, meaning at least one intervention in the set.
- **Key effect:** `Δ = (R − U)/C`, in return points on deployed capital. It is reported as the mean across touched wallets after winsorizing at the 1st and 99th percentiles across wallets, with a wallet bootstrap 95% CI (2,000 resamples). The median is also reported.
- Total dollars versus actual and versus uniform; PnL/DD for the recipe versus actual (uniform has the same PnL/DD as actual).
- **Moonshot sensitivity:** drop the top 1% of lots by `r` in the evaluation set and recompute.
- Worst single-wallet cost: `min(R − A)` and `min(R − U)`.
- Coverage: the share of evaluated wallets that are touched, and interventions per touched wallet per active week.

### Selection and validation
- **Selection.** Rank recipes on dev-train by the lower bound of the Δ CI. A recipe needs dev-train coverage of at least 50%. Freeze the top 3 recipes with distinct states. No re-tuning after this point.
- **Validation.** (a) Dev wallets, test period. (b) Holdout wallets, full 90 days, with one row per wallet. This is the primary check. Holdout per-period numbers are also reported.
- **Acceptance (holdout, full window).** All four must hold:
  - the beat rate is at least 60% of touched wallets;
  - the Δ CI lower bound is above 0;
  - after the moonshot exclusion, both mean Δ and beat rate still pass;
  - coverage is at least 50%.
- If nothing passes, the report says so and gives the best honest framing.

### Deviation 1: outcome definition (decided on dev-train only, before any test or holdout data)
- **What I saw.** A debug run on dev-train showed that `r = V/px − 1` gives every lot of a position the same exit value `V`. `V` then includes sells that happened *before* a later add-on. As a result, an add-on is credited with exits it never took part in. The bias also inflates the tail: the 99th percentile of `r` was 20× and the mean was +282%.
- **New primary outcome (lot-level, pro-rata).**
  - Replay each token's in-window trades.
  - Every sell removes the same fraction from each open lot, at the sell price.
  - Units left at the end are marked at the current price implied by the PnL endpoint, `(total_buy_usd + pnl − total_sell_usd) / remaining units`.
- **Check.** Summed per token, both definitions agree: correlation 0.999, median absolute difference 0.
- **Reporting.** The old definition is kept as `r_v` and reported for the frozen recipes as a sensitivity check.
- **Effect on the pre-registration.** Everything else in section 1 is unchanged.

### Deviation 2: cooldown valuation (decided on dev-train only, before any test or holdout data)
- **Pre-registered rule and its flaw.** The pre-registered cooldown rule bought the same dollars N minutes later and kept the original lot's exits. The first train run gave impossible effects: mean Δ of +1,350% of deployed capital for `loss24|cool60`.
- **Cause.** 34% of lots are fully sold within 60 minutes. The delayed lot was credited with sells that happened *before it existed*. After a rug, that means buying at a post-crash price and "selling" at pre-crash prices.
- **Corrected rule.**
  - The part of the lot that was sold inside the cooldown window is treated as bought and sold at `px_N`: return 0, no capital at risk.
  - The rest gets the lot's later exits, with entry at `px_N`.
  - Bad ticks (`px_N` more than 20× away from the buy price) leave the lot unchanged.
- **Corrected result.** Every cooldown recipe is now *worse* than uniform downsizing, with CIs below 0.
- **Why neither version can be trusted.** Units still held after N minutes are disproportionately the trader's losers (they hold losers, sell winners fast). Under this rule, the cooldown inherits that selection.
- **Conclusion.** The two valuations disagree in sign. Cooldowns cannot be valued credibly from trade data with a fixed-exit assumption. **No cooldown claim is made.** Cooldown rows stay in `results/search_train.csv` for transparency.
- **Effect on selection.** Under the original valuation, all three frozen recipes would have been cooldowns. The frozen set below comes from the corrected run.

### Deviation 3: deterministic trade order (a bug fix, made after the first holdout run)
- **The bug.** Building the browser extension needed a JavaScript port of `build_buys.py`. The port matched the Python on only 32 of 60 holdout wallets. Trades in the same block (same second) were ordered by pandas' default, unstable sort, so a buy and a sell of the same token in one transaction could land in either order. That changes the episode and eligibility logic.
- **The fix.** Both implementations now sort by time, then buys before sells inside a block, then by the API's (reversed) list position. Zero-unit trades are dropped.
- **Parity.** After the fix, the JS core and the Python pipeline agree on every one of the 625 holdout wallets with outcome lots, on lot count, flagged count and both PnL totals (`extension/test/parity.js`).
- **Rerun.** The whole pipeline was rerun and the pre-registered selection rule was applied again, unchanged. The frozen set changed:
  - Before the fix it was `pyramid · block`, `pump24 · block`, `union(pyramid+pump24) · cap75`. On holdout the first passed, the second failed, and the third failed narrowly (59.8% beat).
  - After the fix it is `pyramid · block`, `tree · block`, `pump24 · block`. The depth-2 tree now reaches 59% dev-train coverage, against 47% before.
- **Caveat on the tree.** Its holdout validation was run *after* I had seen post-hoc dose-response numbers on the holdout (section 5). Its selection was mechanical, but treat its holdout pass as less clean than `pyramid · block`'s.

### Frozen recipes (final, dev-train selection, rule from section 1)

1. `pyramid · block`. On dev-train: coverage 83%, beat 70%, Δ +3.1 (+1.5…+4.7) pts.
2. `tree · block`. On dev-train: coverage 59%, beat 73%, Δ +3.3 (+0.4…+5.8) pts.
3. `pump24 · block`. On dev-train: coverage 92%, beat 54%, Δ +1.0 (+0.2…+1.9) pts.

Tree state (`tree`): a lot is flagged when it falls in leaf [5] below.
```
|--- addon_rel <= 1.65
|   |--- age_h <= 2.45
|   |   |--- class: 0
|   |--- age_h >  2.45
|   |   |--- class: 0
|--- addon_rel >  1.65
|   |--- vol24 <= 1547927.75
|   |   |--- class: 1
|   |--- vol24 >  1547927.75
|   |   |--- class: 0
```
In words: an add-on at more than **1.65× your first entry**, in a pool that traded **less than about $1.5M in the previous 24 hours**. In other words, chasing your own winner in a thin market.

## 2. Data actually used
- **Dev set (`w`).** 450 wallets: 297 used, 65 capped bots, 6 bots by trades per day, 82 with too few trades. 51,555 outcome lots from 213 wallets.
- **Holdout (`w2`).** 1,400 wallets (the brief asked for about 1,500): 900 used, 205 capped bots, 27 bots by trades per day, 268 with too few trades. 143,650 outcome lots from 625 wallets.
- **Market data.** 5-minute OHLCV, priced in the traded token, around every outcome lot. The median ratio of trade price to candle close at the buy is 1.000.
- **Cost.** About 61k Coingecko calls in total.
- **Evaluation rule.** A wallet is evaluated in a set if it has at least 5 outcome lots in that set.

## 3. Every tested recipe on dev-train
Each cell is mean Δ in points / beat rate (beats uniform on dollars *and* drawdown). The full metrics for all 84 recipes are in `results/search_train.csv`.

| state (dev-train coverage) | block | capmed | cap25 | cap50 | cap75 | cool15 | cool60 |
|---|---|---|---|---|---|---|---|
| avgdown (77%) | -0.3 / 46% | -0.2 / 40% | -0.2 / 47% | -0.1 / 48% | -0.1 / 48% | -0.1 / 33% | -0.4 / 34% |
| pyramid (83%) | +3.1 / 70% | +0.9 / 58% | +2.3 / 71% | +1.6 / 72% | +0.8 / 72% | -1.7 / 33% | -2.1 / 36% |
| big (86%) | -0.8 / 34% | -0.4 / 38% | -0.6 / 37% | -0.4 / 38% | -0.2 / 38% | -1.3 / 22% | -2.0 / 22% |
| streak (79%) | -0.3 / 35% | -0.4 / 34% | -0.2 / 35% | -0.2 / 36% | -0.1 / 36% | -2.0 / 21% | -3.2 / 22% |
| revenge (83%) | -1.3 / 31% | -0.4 / 28% | -1.0 / 31% | -0.6 / 31% | -0.3 / 31% | -1.5 / 17% | -2.3 / 18% |
| loss24 (66%) | +0.6 / 30% | -0.1 / 32% | +0.4 / 31% | +0.3 / 34% | +0.1 / 39% | -4.8 / 13% | -6.7 / 11% |
| burst (38%) | +1.3 / 41% | +0.3 / 37% | +1.0 / 41% | +0.7 / 41% | +0.3 / 44% | -0.5 / 22% | -0.4 / 22% |
| pump1h (89%) | +0.1 / 33% | -0.4 / 31% | +0.1 / 34% | +0.0 / 36% | +0.0 / 43% | -3.5 / 22% | -4.7 / 23% |
| pump24 (92%) | +1.0 / 54% | +0.1 / 45% | +0.8 / 55% | +0.5 / 55% | +0.3 / 58% | -3.3 / 20% | -4.4 / 23% |
| young (89%) | -3.1 / 33% | -1.2 / 28% | -2.3 / 33% | -1.5 / 33% | -0.8 / 36% | -3.4 / 30% | -4.1 / 27% |
| union(pyramid+pump24) (96%) | +1.2 / 59% | +0.4 / 45% | +0.9 / 59% | +0.6 / 61% | +0.3 / 62% | -3.0 / 21% | -4.3 / 24% |
| tree (59%) | +3.3 / 73% | +0.3 / 58% | +2.5 / 73% | +1.6 / 73% | +0.8 / 73% | -1.4 / 36% | -1.9 / 44% |

Cooldown columns use the corrected valuation and are not credible in either direction (Deviation 2).

## 4. Frozen recipes: validation
Δ is in return points on deployed capital, winsorized mean across touched wallets, with a wallet bootstrap 95% CI. Dollar columns are in USD. `r_v` is the original outcome definition, kept as a sensitivity check.

| recipe | set | wallets | coverage | beat (both) | beat $ | beat DD | Δ pts (95% CI) | $ vs uniform: total / median | worst wallet vs uniform | moonshot-excl. beat / Δ low | PnL/DD recipe vs actual |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `pyramid · block` | dev_train | 108 | 83% | **70%** | 82% | 72% | +3.1 (+1.5…+4.7) | -11,346 / +3.89 | -20,152 | 73% / +2.5 | -0.67 vs -0.82 |
| `pyramid · block` | dev_test | 202 | 84% | **68%** | 81% | 69% | +3.2 (+2.5…+4.0) | +6,967 / +2.52 | -30,083 | 68% / +2.3 | -0.82 vs -0.95 |
| `pyramid · block` | holdout_full | 612 | 86% | **67%** | 78% | 70% | +2.9 (+2.4…+3.3) | +103,821 / +3.87 | -3,090 | 67% / +2.0 | -0.81 vs -0.93 |
| `pyramid · block` | holdout_full (r_v) | 612 | 86% | **72%** | 84% | 73% | +4.6 (+4.1…+5.2) | +237,644 / +7.54 | -2,666 | 73% / +3.6 | -0.22 vs -0.57 |
| `pyramid · block` | holdout_train | 315 | 82% | **68%** | 82% | 72% | +2.8 (+2.2…+3.3) | +61,874 / +12.01 | -2,590 | 70% / +2.0 | -0.70 vs -0.86 |
| `pyramid · block` | holdout_test | 577 | 82% | **67%** | 78% | 68% | +3.2 (+2.7…+3.7) | +45,115 / +2.52 | -3,597 | 67% / +2.4 | -0.82 vs -0.94 |
| `tree · block` | dev_train | 108 | 59% | **73%** | 81% | 73% | +3.3 (+0.4…+5.8) | -28,649 / +3.34 | -36,902 | 73% / +2.6 | -0.74 vs -0.82 |
| `tree · block` | dev_test | 202 | 58% | **75%** | 85% | 75% | +3.7 (+2.8…+4.7) | -14,317 / +2.42 | -46,930 | 77% / +2.7 | -0.93 vs -0.96 |
| `tree · block` | holdout_full | 612 | 66% | **73%** | 84% | 74% | +2.5 (+2.1…+3.0) | +26,156 / +3.28 | -2,439 | 72% / +1.9 | -0.85 vs -0.94 |
| `tree · block` | holdout_full (r_v) | 612 | 66% | **71%** | 88% | 72% | +3.9 (+3.3…+4.5) | +66,371 / +5.79 | -1,682 | 72% / +2.9 | -0.22 vs -0.56 |
| `tree · block` | holdout_train | 315 | 58% | **67%** | 82% | 67% | +3.5 (+2.5…+4.5) | +17,145 / +3.43 | -1,348 | 66% / +2.2 | -0.78 vs -0.87 |
| `tree · block` | holdout_test | 577 | 60% | **78%** | 86% | 79% | +3.0 (+2.5…+3.5) | +10,392 / +2.29 | -1,362 | 79% / +2.2 | -0.90 vs -0.95 |
| `pump24 · block` | dev_train | 108 | 92% | **54%** | 63% | 57% | +1.0 (+0.2…+1.9) | +7,963 / +1.28 | -4,955 | 55% / +0.3 | -0.84 vs -0.82 |
| `pump24 · block` | dev_test | 202 | 91% | **52%** | 66% | 54% | +0.5 (-0.3…+1.1) | +42,659 / +1.07 | -1,577 | 54% / -0.4 | -0.86 vs -0.94 |
| `pump24 · block` | holdout_full | 612 | 92% | **50%** | 59% | 52% | -0.1 (-0.6…+0.3) | -15,786 / +1.00 | -26,537 | 50% / -0.3 | -0.90 vs -0.94 |
| `pump24 · block` | holdout_full (r_v) | 612 | 92% | **56%** | 70% | 58% | +1.6 (+0.9…+2.2) | +150,793 / +4.48 | -12,125 | 58% / +1.1 | -0.34 vs -0.59 |
| `pump24 · block` | holdout_train | 315 | 90% | **50%** | 61% | 54% | +1.1 (+0.6…+1.6) | -29,195 / +2.35 | -30,206 | 50% / +0.4 | -0.82 vs -0.87 |
| `pump24 · block` | holdout_test | 577 | 89% | **46%** | 56% | 49% | -0.1 (-0.7…+0.3) | +14,987 / +0.35 | -5,465 | 48% / -0.5 | -0.91 vs -0.94 |

### Verdict on the acceptance bar (holdout, full window)
| recipe | beat ≥ 60% | Δ CI > 0 | survives moonshot exclusion | coverage ≥ 50% | result |
|---|---|---|---|---|---|
| `pyramid · block` | 67% ✓ | +2.4…+3.3 ✓ | 67%, Δ low +2.0 ✓ | 86% ✓ | **PASS** |
| `tree · block` | 73% ✓ | +2.1…+3.0 ✓ | 72%, Δ low +1.9 ✓ | 66% ✓ | **PASS** |
| `pump24 · block` | 50% ✗ | -0.6…+0.3 ✗ | 50%, Δ low -0.3 ✗ | 92% ✓ | fail |

**Winner: `pyramid · block`.** Do not add to a position when the price is already more than 10% above your first entry in it.
- It passes on the independent holdout, and every split (dev-test, holdout-train, holdout-test) gives the same answer.
- On holdout it beats the same-capital uniform baseline on both dollars and drawdown in 67% of touched wallets.
- Compared with doing nothing, it improves PnL in 86% of touched wallets and drawdown in 89%.
- Median max drawdown falls from $123 to $62. Uniform downsizing to the same capital reaches $68.
- It keeps 84% of capital deployed.

**Also passes: `tree · block`.** This is the stricter state inside pyramiding: more than 1.65× your entry in a pool with under ~$1.5M of 24-hour volume.
- Coverage is lower (66%), but the beat rate is higher (73%).
- Δ is +2.5 (+2.1…+3.0).
- In the product it serves as the **red** alert level (see the caveat on the tree in Deviation 3).

`pump24 · block` (do not buy after a +200% day) fails: beat 50%.

## 5. Post-hoc robustness (not pre-registered; run after the holdout verdict)
The question is whether the effect is specific to pyramiding, or would show up for any add-on, any random 24% of lots, or any large move. The table below uses the holdout and the `block` intervention. Full results are in `results/robustness_holdout.csv`.

| check | lots hit | lot median r | coverage | beat | Δ pts (95% CI) | moonshot-excl. beat |
|---|---|---|---|---|---|---|
| pyramid >1.1x (frozen) | 24% | -53% | 86% | 67% | +2.9 (+2.4…+3.3) | 67% |
| placebo: add-on within 0.9-1.1x | 18% | -6% | 95% | 37% | -0.5 (-0.9…-0.1) | 37% |
| placebo: add-on below 0.9x (avgdown) | 17% | -15% | 76% | 44% | +0.0 (-0.3…+0.4) | 47% |
| placebo: first buys only | 40% | -3% | 100% | 16% | -2.0 (-2.4…-1.7) | 19% |
| dose: pyramid 1.1-1.5x | 10% | -29% | 81% | 50% | +0.4 (+0.0…+0.7) | 50% |
| dose: pyramid 1.5-2x | 5% | -50% | 66% | 60% | +0.5 (+0.3…+0.7) | 62% |
| dose: pyramid >2x | 9% | -83% | 63% | 76% | +3.0 (+2.5…+3.4) | 77% |
| placebo: random lots, same rate | 24% | -11% | 99% | 44% | +0.3 (-0.1…+0.6) | 46% |

Other (non-pyramid) lots: median r -6%.
- **Every placebo fails.** Neutral add-ons, averaging down, first buys and random lots at the same rate all do no better than uniform, and some do worse.
- **The effect rises with the dose.** The higher above your entry you add, the worse the lot does: median -29% between 1.1× and 1.5×, -50% between 1.5× and 2×, -83% above 2×.

## 5b. Two later draws (not pre-registered as a separate study; rule and metrics unchanged)
After the holdout verdict, two more random draws of 2,000 wallets were fetched from the same pool list with `src/fetch_wallets.py` (`w3` and `w4`). No wallet is in two of `w`, `w2`, `w3`, `w4` (checked in the script). Both cover the same 5 Sep – 4 Dec 2026 window. They were used earlier for other questions (`signals2_results.md`, `calm_chase.md`), never to pick or tune `pyramid · block`.

`src/validate_more.py` scores `pyramid · block` on them with `recipes.evaluate`, exactly as `validate.py` scores the holdout. Rerunning it on the holdout reproduces the row in section 4 (612 wallets, 67%, +2.9). Output: `results/validation_more.csv`.

| set | wallets | coverage | beat (both) | beat $ | beat DD | Δ pts (95% CI) | moonshot-excl. beat |
|---|---|---|---|---|---|---|---|
| holdout (`w2`) | 612 | 86% | **67%** | 78% | 70% | +2.9 (+2.4…+3.3) | 67% |
| second draw (`w3`) | 879 | 85% | **68%** | 76% | 70% | +2.7 (+2.4…+3.1) | 70% |
| third draw (`w4`) | 900 | 86% | **68%** | 76% | 70% | +2.8 (+2.5…+3.2) | 67% |
| all three | 2,391 | 86% | **68%** | 77% | 70% | +2.8 (+2.6…+3.0) | 68% |
| all three, before 2 Nov | 1,268 | 83% | 66% | 78% | 70% | +2.8 (+2.5…+3.1) | 68% |
| all three, from 2 Nov | 2,282 | 81% | 67% | 76% | 69% | +3.0 (+2.8…+3.3) | 68% |

The rule replicates in both later draws at the same size as on the holdout. Median max drawdown across all three goes from $153 to $107 with the block. The caveats in section 6 apply unchanged: these wallets come from the same kind of pools, so this is a replication on the same population, not on a different one.

## 6. Caveats
- **Dollar totals are dominated by a few large wallets.** For example, dev-train is −$11,346 versus uniform. The per-wallet beat rate and the normalized Δ are the robust metrics; quote totals only next to medians.
- **The typical wallet is small.** Median capital is $776 over 90 days, with a median gain of $17 versus doing nothing.
- **Exits are held fixed.** Each counterfactual keeps the trader's own exits. A blocked add-on is removed, but its pro-rata share of later sells is not redistributed. Traders may have behaved differently with a smaller position.
- **Unrealized PnL** is marked on 4 Dec 2026.
- **Drawdown** books each lot's PnL at its buy time. The extension's replay draws a realized-PnL path instead (booked at sells), so its drawdowns are not the same metric.
- **Selection bias in positions.** Only positions whose whole history lies in the 90-day window are scored.
- **Population.** Wallets were discovered through trending and new Solana pools, so this is a memecoin-active population. Semi-automated traders remain.
- **Cooldowns are unvalidated.** No claim about them is made (Deviation 2).

## 7. Product spec: Tilt
**What it detects.** At the moment a buy is about to be signed, Tilt checks whether it is an add-on to a token you still hold, and how far the price is above your first entry in this holding.
- **Amber:** the price is more than 1.1× your first entry. This is the pre-registered `pyramid` state.
- **Red:** the price is more than 1.65× your first entry, in a pool with under ~$1.5M of 24-hour volume. This is the `tree` state.

The inputs are the wallet's own trades (Coingecko `/onchain/networks/solana/wallets/{addr}/trades`), the token price (`/onchain/simple/networks/solana/token_price`) and the pool's 24-hour volume.

**What it does.**
- **Wallet-signed dApps** (Jupiter, Raydium and others that ask Phantom, Solflare or Backpack to sign): a full-screen card appears *before* the wallet's signing window. Cancel is the default. "Buy anyway" needs a typed reason and is logged.
- **Platforms with embedded wallets** (Axiom, which signs through Turnkey with no wallet popup): a watcher reads the wallet's trades and raises a system notification seconds after a pyramid buy lands. An experimental click guard on axiom.trade is also included.

**What the user sees.**
- "You're chasing your own winner: +140% since your first buy."
- The population number: add-ons above 2× your entry lose a median 83%.
- Their own record on earlier pyramid buys, and how their overrides turned out.

**Demo moment.**
1. Replay a real, anonymized holdout wallet.
2. Tilt lights up each pyramid buy as it happens.
3. The equity curve with Tilt pulls away from both the actual curve and "just trade smaller" at the same capital.
4. End on the holdout scoreboard. A second demo wallet shows a case where Tilt did *not* help.

**Numbers for the screen (holdout, 612 wallets evaluated).**
- 86% of active wallets pyramid.
- Pyramid lots have a median return of -53%, against -6% for the trader's other buys.
- Blocking them beats same-capital "just trade smaller" in 67% of wallets on both PnL and drawdown, by +2.9 points on deployed capital (95% CI +2.4…+3.3).
- The result holds with the top 1% of moonshots removed.

## 8. Reproduce
```bash
pip install -r requirements.txt
export COINGECKO_API_KEY=...          # Analyst plan, or put it in .env
python src/collect_wallets.py          # wallet discovery -> data/tilt/wallets_seen.json
python src/fetch_wallets.py w 450 7    # dev set
python src/fetch_wallets.py w2 1400 11 # holdout (disjoint)
python src/fetch_wallets.py w3 2000 11 # second draw, after the holdout verdict (disjoint from w, w2)
python src/fetch_wallets.py w4 2000 11 # third draw (disjoint from w, w2, w3)
for d in w w2 w3 w4; do python src/build_buys.py $d && python src/fetch_market.py $d && python src/market_features.py $d; done
python src/search.py                   # dev-train search -> results/search_train.csv, results/frozen.json
python src/validate.py                 # dev-test + holdout -> results/validation.csv, results/holdout_wallets_*.csv
python src/validate_more.py            # the rule on two later draws -> results/validation_more.csv
python src/robustness.py               # post-hoc checks -> results/robustness_holdout.csv
python src/report.py                   # regenerates this file from section "Deviation 3" on
python src/parity_expected.py          # the Python pipeline's per-wallet totals -> data/tilt/parity_expected.json
node extension/test/parity.js data/tilt/parity_expected.json   # JS extension core == Python pipeline
node src/personal_oos.js <sophr>/extension data/tilt/w2 data/tilt/w3   # "cost you" tests, results/personal_*.md
node src/personal_chase.js <sophr>/extension data/tilt/w data/tilt/w2 data/tilt/w3
node src/calm_chase.js <sophr>/extension data/tilt/w4
```
The wallet sample depends on when `collect_wallets.py` runs, because trending pools change. Exact numbers will therefore differ on a rerun; the protocol is fixed.
