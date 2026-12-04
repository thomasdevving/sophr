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


## 2. Data actually used
- **Dev set (`w`).** 450 wallets: 297 used, 65 capped bots, 6 bots by trades per day, 82 with too few trades. 51,010 outcome lots from 212 wallets.
- **Holdout (`w2`).** 1,400 wallets (the brief asked for about 1,500): 900 used, 205 capped bots, 27 bots by trades per day, 268 with too few trades. 142,388 outcome lots from 625 wallets.
- **Market data.** 5-minute OHLCV was fetched for 35,200 pool/token pairs. As a check, the trade price matches the candle close at the buy, with a median ratio of 1.000.
- **Cost.** About 60k Coingecko calls in total.
- **Evaluation rule.** A wallet is evaluated in a set if it has at least 5 outcome lots in that set. That gives 108 wallets in dev-train, 201 in dev-test and 612 in holdout-full.

## 3. Every tested recipe on dev-train
Each cell is mean Δ in points / beat rate (beats uniform on dollars *and* drawdown). The full metrics for all 84 recipes are in `results/search_train.csv`.

| state | block | capmed | cap25 | cap50 | cap75 | cool15 | cool60 |
|---|---|---|---|---|---|---|---|
| avgdown (cov 77%) | -0.3 / 45% | -0.2 / 35% | -0.2 / 46% | -0.1 / 47% | -0.1 / 47% | -0.1 / 33% | -0.4 / 34% |
| pyramid (cov 83%) | +3.1 / 69% | +0.9 / 58% | +2.3 / 70% | +1.5 / 71% | +0.8 / 71% | -1.7 / 31% | -2.2 / 33% |
| big (cov 86%) | -0.7 / 33% | -0.4 / 38% | -0.5 / 35% | -0.4 / 37% | -0.2 / 38% | -1.3 / 22% | -1.9 / 20% |
| streak (cov 78%) | -0.3 / 38% | -0.3 / 36% | -0.2 / 38% | -0.1 / 39% | -0.1 / 39% | -1.9 / 25% | -3.1 / 21% |
| revenge (cov 84%) | -1.0 / 33% | -0.3 / 30% | -0.8 / 33% | -0.5 / 33% | -0.3 / 34% | -1.3 / 21% | -2.2 / 18% |
| loss24 (cov 66%) | +0.6 / 30% | -0.1 / 32% | +0.5 / 31% | +0.3 / 34% | +0.2 / 39% | -4.8 / 14% | -6.7 / 15% |
| burst (cov 38%) | +1.4 / 41% | +0.4 / 37% | +1.0 / 41% | +0.7 / 41% | +0.3 / 44% | -0.5 / 22% | -0.4 / 22% |
| pump1h (cov 89%) | +0.0 / 33% | -0.4 / 30% | +0.0 / 34% | +0.0 / 38% | +0.0 / 43% | -3.6 / 22% | -4.7 / 22% |
| pump24 (cov 92%) | +0.9 / 53% | +0.0 / 43% | +0.7 / 53% | +0.5 / 53% | +0.2 / 56% | -3.3 / 20% | -4.4 / 22% |
| young (cov 89%) | -3.1 / 32% | -1.2 / 26% | -2.3 / 32% | -1.5 / 33% | -0.8 / 34% | -3.5 / 30% | -4.1 / 27% |
| union(pyramid+pump24) (cov 96%) | +1.1 / 58% | +0.3 / 45% | +0.8 / 58% | +0.6 / 60% | +0.3 / 62% | -3.0 / 20% | -4.4 / 23% |
| tree (cov 47%) | +4.1 / 78% | +0.3 / 67% | +3.0 / 78% | +2.0 / 78% | +1.0 / 78% | -0.7 / 43% | -1.3 / 37% |

Cooldown columns use the corrected valuation and are not credible in either direction (Deviation 2).

## 4. Frozen recipes: validation
Δ is in return points on deployed capital, winsorized mean across touched wallets, with a wallet bootstrap 95% CI. Dollar columns are in USD. `r_v` is the original outcome definition, kept as a sensitivity check.

| recipe | set | wallets | coverage | beat (both) | beat $ | beat DD | Δ pts (95% CI) | $ vs uniform (total / median) | worst wallet vs uniform | moonshot-excl. beat / Δ lower | PnL/DD recipe vs actual |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `pyramid · block` | dev_train | 108 | 83% | **69%** | 82% | 70% | +3.1 (+1.5…+4.6) | -13,082 / +4.17 | -20,119 | 71% / +2.5 | -0.67 vs -0.82 |
| `pyramid · block` | dev_test | 201 | 85% | **68%** | 80% | 69% | +3.3 (+2.5…+4.0) | +371,340 / +2.49 | -30,089 | 69% / +2.4 | -0.82 vs -0.95 |
| `pyramid · block` | holdout_full | 612 | 86% | **68%** | 78% | 70% | +2.8 (+2.4…+3.3) | +101,682 / +3.86 | -3,108 | 68% / +2.0 | -0.82 vs -0.93 |
| `pyramid · block` | holdout_full (r_v) | 612 | 86% | **72%** | 83% | 74% | +4.6 (+4.1…+5.1) | +238,896 / +7.40 | -2,666 | 73% / +3.6 | -0.23 vs -0.57 |
| `pyramid · block` | holdout_train | 314 | 82% | **68%** | 81% | 72% | +2.7 (+2.1…+3.3) | +60,170 / +10.41 | -2,607 | 69% / +2.0 | -0.73 vs -0.86 |
| `pyramid · block` | holdout_test | 577 | 82% | **67%** | 78% | 69% | +3.2 (+2.7…+3.7) | +44,932 / +2.56 | -3,597 | 68% / +2.4 | -0.83 vs -0.93 |
| `pump24 · block` | dev_train | 108 | 92% | **53%** | 62% | 56% | +0.9 (+0.0…+1.9) | +7,284 / +1.22 | -5,195 | 55% / +0.2 | -0.84 vs -0.82 |
| `pump24 · block` | dev_test | 201 | 91% | **51%** | 64% | 52% | +0.3 (-0.5…+1.0) | +40,502 / +0.90 | -1,588 | 53% / -0.5 | -0.86 vs -0.94 |
| `pump24 · block` | holdout_full | 612 | 92% | **48%** | 57% | 51% | -0.2 (-0.6…+0.3) | -23,834 / +0.76 | -27,170 | 49% / -0.4 | -0.90 vs -0.94 |
| `pump24 · block` | holdout_full (r_v) | 612 | 92% | **56%** | 70% | 58% | +1.6 (+0.9…+2.2) | +150,893 / +4.50 | -12,125 | 58% / +1.1 | -0.34 vs -0.58 |
| `pump24 · block` | holdout_train | 314 | 90% | **49%** | 59% | 52% | +1.0 (+0.4…+1.5) | -35,257 / +1.54 | -30,788 | 49% / +0.3 | -0.82 vs -0.87 |
| `pump24 · block` | holdout_test | 577 | 89% | **46%** | 56% | 49% | -0.2 (-0.7…+0.3) | +13,287 / +0.30 | -5,465 | 48% / -0.6 | -0.92 vs -0.94 |
| `union(pyramid+pump24) · cap75` | dev_train | 108 | 96% | **62%** | 70% | 65% | +0.3 (-0.0…+0.6) | -2,191 / +0.40 | -3,892 | 63% / +0.2 | -0.83 vs -0.83 |
| `union(pyramid+pump24) · cap75` | dev_test | 201 | 96% | **58%** | 68% | 62% | +0.2 (+0.1…+0.4) | +3,396 / +0.27 | -6,335 | 58% / +0.1 | -0.94 vs -0.94 |
| `union(pyramid+pump24) · cap75` | holdout_full | 612 | 97% | **60%** | 65% | 66% | +0.2 (+0.1…+0.3) | +14,404 / +0.32 | -2,997 | 58% / +0.1 | -0.93 vs -0.93 |
| `union(pyramid+pump24) · cap75` | holdout_full (r_v) | 612 | 97% | **71%** | 78% | 76% | +0.9 (+0.7…+1.0) | +76,872 / +1.68 | -2,793 | 71% / +0.7 | -0.51 vs -0.55 |
| `union(pyramid+pump24) · cap75` | holdout_train | 314 | 95% | **60%** | 66% | 66% | +0.4 (+0.3…+0.5) | +4,252 / +0.97 | -3,337 | 57% / +0.2 | -0.85 vs -0.87 |
| `union(pyramid+pump24) · cap75` | holdout_test | 577 | 95% | **57%** | 65% | 62% | +0.2 (+0.1…+0.3) | +10,622 / +0.16 | -1,213 | 58% / +0.1 | -0.93 vs -0.93 |

### Verdict on the acceptance bar (holdout, full window)
| recipe | beat ≥ 60% | Δ CI > 0 | survives moonshot exclusion | coverage ≥ 50% | result |
|---|---|---|---|---|---|
| `pyramid · block` | 68% ✓ | +2.4…+3.3 ✓ | 68%, Δ low +2.0 ✓ | 86% ✓ | **PASS** |
| `pump24 · block` | 48% ✗ | −0.6…+0.3 ✗ | ✗ | 92% ✓ | fail |
| `union(pyramid+pump24) · cap75` | 59.8% ✗ (borderline) | +0.1…+0.3 ✓ | 58% ✗ | 97% ✓ | fail |

**Winner: `pyramid · block`.** Do not add to a position when the price is already more than 10% above your first entry in it.
- It passes on the independent holdout, and every split (dev-test, holdout-train, holdout-test) gives the same answer.
- On holdout it beats the same-capital uniform baseline on both dollars and drawdown in 68% of touched wallets.
- Compared with doing nothing, it improves PnL in 86% of touched wallets and drawdown in 90%.
- Median max drawdown falls from \$129 to \$66. Uniform downsizing to the same capital reaches \$69, so the recipe matches uniform on drawdown risk and beats it on PnL.
- It keeps 84% of capital deployed.

## 5. Post-hoc robustness (not pre-registered; run after the holdout verdict)
The question is whether the effect is specific to pyramiding, or would show up for any add-on, any random 24% of lots, or any large move. The table below uses the holdout and the `block` intervention. Full results are in `results/robustness_holdout.csv`.

| check (holdout, block) | lots hit | lot median r | coverage | beat | Δ pts (95% CI) | moonshot-excl. beat |
|---|---|---|---|---|---|---|
| pyramid >1.1x (frozen) | 24% | -53% | 86% | 68% | +2.8 (+2.4…+3.3) | 68% |
| placebo: add-on within 0.9-1.1x | 19% | -6% | 95% | 38% | -0.4 (-0.8…-0.1) | 37% |
| placebo: add-on below 0.9x (avgdown) | 18% | -15% | 76% | 43% | -0.0 (-0.3…+0.3) | 47% |
| placebo: first buys only | 39% | -4% | 100% | 18% | -2.0 (-2.3…-1.7) | 19% |
| dose: pyramid 1.1-1.5x | 10% | -29% | 81% | 51% | +0.4 (+0.0…+0.7) | 50% |
| dose: pyramid 1.5-2x | 5% | -50% | 66% | 60% | +0.5 (+0.2…+0.6) | 62% |
| dose: pyramid >2x | 9% | -83% | 63% | 76% | +2.9 (+2.5…+3.4) | 77% |
| placebo: random lots, same rate | 24% | -12% | 99% | 44% | +0.1 (-0.2…+0.4) | 46% |


Other (non-pyramid) lots: median r −6%.
- **Every placebo fails.** Neutral add-ons, averaging down, first buys and random lots at the same rate all do no better than uniform, and some do worse.
- **The effect rises with the dose.** The higher above your entry you add, the worse the lot does: median −29% between 1.1× and 1.5×, −50% between 1.5× and 2×, −83% above 2×.
- **It is not a bad-tick artifact.** Restricting to lots whose trade price is within 0.8–1.25× of the candle close gives 67% beat and Δ +2.8 (CI +2.4…+3.3).

## 6. Caveats
- **Dollar totals are dominated by a few large wallets.** Dev-train is negative versus uniform (−\$13k) while dev-test is +\$371k. The per-wallet beat rate and the normalized Δ are the robust metrics; quote totals only next to medians. The typical wallet is small: median capital \$764 over 90 days, and a median gain of \$17 versus doing nothing.
- **Exits are held fixed.** Each counterfactual keeps the trader's own exits. A blocked add-on is removed, but its pro-rata share of later sells is not redistributed. This is the standard lot-level counterfactual, but traders may have behaved differently with a smaller position.
- **Unrealized PnL** is marked on 4 Dec 2026.
- **Drawdown** books each lot's PnL at its buy time, not its exit time.
- **Selection bias in positions.** Only positions whose whole history lies in the 90-day window are scored, which leans towards shorter-lived positions.
- **Population.** Wallets were discovered through trending and new Solana pools, so this is a memecoin-active population. Bots were excluded by the page cap and by trades per day, but semi-automated traders remain.
- **Cooldowns are unvalidated.** No claim about them is made (Deviation 2).
- **Holdout size.** 1,400 wallets were fetched instead of about 1,500.

## 7. Product spec: Tilt
**What it detects.** At the moment a Solana wallet signs a buy, Tilt checks one thing: is this an add-on to a token you already hold, at a price more than 10% above your first entry? Above 2× it escalates to a red alert. The check needs only the wallet's own trade history (Coingecko `/onchain/.../wallets/{addr}/trades`) and the live pool price.

**What it does.** By default it blocks the add-on (a pre-sign guard in a wallet extension or a Jupiter-routed swap UI). The user can override, but must type a reason, and the override is logged. A softer mode caps the add-on at 50% size; on holdout that gives 69% beat and Δ +1.4 points.

**What the user sees.** A card with:
- "You're chasing your own winner: this token is +140% since your first buy.";
- your personal record on such add-ons (from your own history);
- the population number: "Add-ons above 2× your entry lose a median 83%."

**Demo moment.**
1. Paste a real (anonymized) holdout wallet and replay its last 90 days.
2. Tilt lights up the 32 pyramid buys (the median touched wallet).
3. Flip the switch: the equity curve with Tilt sits above the actual curve *and* above the "just trade smaller" curve at the same capital, with a lower drawdown.
4. End on the holdout scoreboard.

**Numbers for the screen (holdout: 900 wallets used, 612 evaluated).**
- 86% of active wallets pyramid; median 11 pyramid buys per week.
- Pyramid lots median −53% versus −6% for the trader's other buys.
- Tilt beats same-capital "just trade smaller" in 68% of wallets on both PnL and drawdown, +2.8 points on deployed capital (95% CI +2.4…+3.3).
- It still holds with the top 1% of moonshots removed.
- Worst single-wallet cost versus uniform is \$3.1k.

## 8. Reproduce
```bash
pip install -r requirements.txt
export COINGECKO_API_KEY=...          # Analyst plan, or put it in .env
python src/collect_wallets.py          # wallet discovery -> data/tilt/wallets_seen.json
python src/fetch_wallets.py w 450 7    # dev set
python src/fetch_wallets.py w2 1400 11 # holdout (disjoint)
for d in w w2; do python src/build_buys.py $d && python src/fetch_market.py $d && python src/market_features.py $d; done
python src/search.py                   # dev-train search -> results/search_train.csv, results/frozen.json
python src/validate.py                 # dev-test + holdout -> results/validation.csv, results/holdout_wallets_*.csv
python src/robustness.py               # post-hoc checks -> results/robustness_holdout.csv
```
The wallet sample depends on when `collect_wallets.py` runs, because trending pools change. Exact numbers will therefore differ on a rerun; the protocol is fixed.
