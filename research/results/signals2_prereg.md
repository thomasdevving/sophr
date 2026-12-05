# Signals round 2: pre-registration

Written 2026-12-05, before any of these signals was run on any wallet set.

## Question
Beyond chasing a winner (shipped) and the mental-game signals (shown, not blocked), are there buy-time habits
where blocking the buy beats simply trading smaller? And what do exits look like (insight only)?

## Metric (unchanged from the main study)
Per wallet with >= 5 scored lots: block the hit lots, k = C'/C, U = k*A, drawdown with each lot's PnL booked at buy time.
beat = R > U and DD_R < DD_U, among wallets the signal touches. Wilson 95% interval.
Also reported: beat on top of the shipped rule (chase lots already removed).

## Buy-time hypotheses (thresholds fixed here)
| id | family | test at the moment of the buy |
|---|---|---|
| reBuyHigher | wallet | token last sold at a profit within 24 h, now bought back above that sell price |
| avgDown | wallet | adding to a held token at < 0.7x its average cost |
| bigBet | wallet | buy >= 3x the wallet's usual size (median of last 50, >= 10 prior buys) |
| spray | wallet | >= 5 distinct tokens bought in the previous 60 min |
| snipe | pool | pool younger than 10 min |
| knife | market | price down >= 30% vs the close 1 h before |
| nearTop | market | price >= 0.95x the 6 h high and >= 2x the 6 h low |
| fading | market | pool >= 24 h old, last-hour volume < 25% of its average hourly volume over the prior 24 h |
| thin | market | pool 24 h volume < $20k |

Market signals need OHLCV, which exists for the dev (w) and holdout (w2) sets only.
Wallet and pool signals also run on the fresh set (w3).

## Bar
A signal earns a block only if holdout beat >= 60% with the Wilson lower bound > 50%,
and, where the fresh set applies, fresh beat >= 60% too. Dev results are reported but decide nothing.

## Exit insight (descriptive, no block)
- Disposition: per wallet with >= 5 winning and >= 5 losing closes, median hold of losers / winners.
- Quick exits: sells within 15 min of opening the position. Counterfactual "hold 45 min longer"
  using the 5-minute candles; share of wallets whose quick loss-sells (and, separately, quick profit-sells)
  would have done better in USD.
