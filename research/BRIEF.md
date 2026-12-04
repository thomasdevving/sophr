# Tilt: research brief

## Goal
Find, and measure out-of-sample, the best **recipe** for *Tilt*, a Solana trading guard for the Superteam Earn × Coingecko "Long Tail: Trading" track. The deadline is mid-December 2026.

A recipe has three parts:
- **Tilt states:** situations detectable at buy time with point-in-time data only.
- **An intervention:** block, size cap, or cooldown.
- **Evidence:** proof that it improves traders' outcomes beyond the trivial advice "just trade smaller".

The product promise is "Tilt notices when you're on tilt and protects you, without killing your upside." The track's judging lens is "are the numbers right, and is the risk handled?" Honest, reproducible numbers matter more than impressive ones.

## Data
All data comes from the Coingecko Pro API with an Analyst key in the `COINGECKO_API_KEY` env var. The key is never committed or printed.

| Endpoint | Use |
|---|---|
| `/onchain/networks/solana/wallets/{addr}/trades` | 30-day windows (`from`/`to`), cursor pagination, 300 per page. History reaches at least March 2026. |
| `/onchain/wallets/{addr}/pnl?networks=solana` | Per-token realized and unrealized PnL, buy and sell totals. |
| `/onchain/networks/solana/pools/multi/{addrs}` | `pool_created_at`, used for pool age at buy time. |
| `/onchain/networks/solana/pools/{addr}/ohlcv/minute` | Price path before and after a buy, for pump-chasing features and cooldown counterfactuals. |
| Trending and new pools, plus pool trades | Wallet discovery (`src/collect_wallets.py`). |

Rate limit is 500 calls per minute. The Analyst key expires on 31 Dec 2026, so keep total usage under about 200k calls.

## What was found so far
Sample: 450 random wallets, 90 days (5 Sep to 4 Dec 2026), 12,410 positions.
- 65 wallets were bots (capped by page limit), 80 had fewer than 20 trades.
- Median 10 positions per wallet.
- 67% of wallets were net negative. 61% of positions lost money.

**v1, personal "block your worst pattern" (failed).**
- The pattern was chosen per wallet on the first half of the window and tested on the second half (81 wallets).
- The blocked trades were net negative in 85% of wallets, against 75% for a random rule with the same block rate. Loss rate 71% against 67%.
- One wallet would have lost $120k of upside. The median saving was $47.
- Conclusion: personal patterns are mostly noise, and blocking kills moonshots.

**v2, universal states plus size cap (promising but weak).**
- Pooled, with a wallet-clustered bootstrap and returns winsorized at the 99th percentile:
  - Averaging down: −11% vs −5% (95% CI of the difference −11 to −3).
  - Oversized trades (more than 2× the wallet's median buy): −13% vs −4% (CI −17 to −3).
  - Losing streak: −10% vs −5% (CI −13 to 0).
  - Revenge trades (buy within 30 minutes of a losing sell): −9% vs −5% (CI −10 to +2).
- **Out-of-sample test.** Rules were fixed and checked on the first half (before 2 Nov), then applied to the second half (153 wallets). A size cap on averaging down and oversized trades:
  - improved 71% of wallets;
  - cut median max drawdown from −46 to −15;
  - left 40% of capital deployed.
- **Against the honest baseline** (uniform downsizing with the same capital):
  - median drawdown −15 vs −16, essentially equal;
  - the cap beats uniform in dollars in 58% of wallets.
- So most of the benefit is just trading smaller. That is the bar to beat.

**Known flaws in the v2 code (fix them):**
- `medbuy` uses the full-window median, which is look-ahead. Use a trailing median.
- The analysis unit is the position. It should be the buy decision.
- Averaging down is approximated by rescaling the position.
- `tilt_build.py` hard-codes the `w/` folder.

## Protocol (follow strictly)
1. **Data.**
   - Run `src/collect_wallets.py`.
   - Fetch a dev set of about 500 wallets into `data/tilt/w` and a holdout of about 1,500 wallets into `data/tilt/w2` with `src/fetch_wallets.py <dir> <n> <seed>`.
   - If useful for power, extend the window to 180 days.
   - Exclude bots: the page cap is hit, or more than 100 trades per day.
2. **Rebuild the dataset at the buy-decision level.**
   - Outcome per buy: lot return `r = V/px − 1`, where `V` is the position's exit value per unit, `(buy_usd + pnl) / units_bought`, with PnL from the PnL endpoint.
   - Features must be point-in-time only:
     - pool age;
     - first buy or add-on, and whether the add-on is above or below the first price;
     - size relative to the trailing median of the wallet's previous buys;
     - minutes since the last losing sell, and realized losses in the last 24h relative to typical size;
     - number of consecutive losing closes;
     - trades in the last hour (burst trading);
     - the token's return over the last 1h and 24h before the buy (pump chasing, from pool OHLCV);
     - FDV or liquidity at buy, where available;
     - hour of day.
3. **Recipe search: dev wallets, train period only.**
   - Use simple, explainable states such as thresholds and small trees.
   - Try these interventions:
     - block;
     - cap to the trailing median size;
     - cap to x% for x in 25, 50, 75;
     - cooldown of N minutes, valued with the real price N minutes later from minute OHLCV.
   - Keep the search small and pre-registered in `RESULTS.md` before looking at test data.
4. **Validation.** Best 1–3 recipes, frozen:
   - (a) dev wallets, test period;
   - (b) holdout wallets, both periods.
5. **Metrics.** Always report all of these:
   - Each against the **same-capital uniform downsizing** baseline:
     - total and median dollar change;
     - % of wallets improved;
     - max drawdown;
     - PnL divided by drawdown.
   - Results with and without the top 1% of winning lots, the moonshot sensitivity. Also report the worst single-wallet cost.
   - Coverage: % of wallets that ever hit a state, and interventions per wallet per week.
   - A wallet-clustered bootstrap CI for the key effect.
6. **Acceptance bar.** On holdout, a recipe "works" if all of these hold:
   - it beats same-capital uniform downsizing on drawdown and dollars in at least 60% of wallets;
   - the CI on the effect excludes 0;
   - the result survives the moonshot exclusion;
   - it covers at least 50% of active wallets.
   If nothing passes, say so plainly, and report the best honest framing. One example: "Tilt as a risk dial, cap on the X states, with visible trade-offs".

## Deliverables (commit and push to your branch)
- `RESULTS.md`:
  - the pre-registered search space;
  - every tested recipe in one table, train and holdout;
  - the winner or "no winner";
  - caveats;
  - one paragraph on the product spec. Cover which states the guard detects, which intervention it applies, what the user sees, the demo moment, and the numbers to show on screen.
- `results/*.csv`: the per-wallet holdout outcomes for the chosen recipe, which become the demo's evidence.
- Clean, runnable scripts in `src/`.
- No API keys and no raw wallet data committed (`data/` is gitignored).
- Do not name or publish individual wallet addresses in results. Report aggregates only.
