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

### Frozen recipes (dev-train selection, rule from section 1)
1. `pyramid|block`: do not add to a position that is already up more than 10% from your first entry. On dev-train: 83% coverage, 69% of touched wallets beat uniform on both dollars and drawdown, Δ +3.1 pts (CI +1.5 to +4.6).
2. `pump24|block`: do not buy a token that is up more than 200% in the last 24 hours. On dev-train: Δ +0.9 pts (CI 0.0 to +1.9), beat rate 53%.
3. `union(pyramid+pump24)|cap75`: trim either state to 75% size. On dev-train: Δ +0.3 pts (CI −0.0 to +0.6), beat rate 62%.

The depth-2 tree (add-on above 2.24× the first price in a pool with under $1.5M of 24-hour volume) scored well, but its coverage was 47%, below the 50% eligibility rule, so it is not frozen.
