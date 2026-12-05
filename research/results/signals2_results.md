# Signals round 2: results

Pre-registration: `results/signals2_prereg.md` (written before any run). Script: `src/signals2.js`.

**Verdict: no new signal earns a block.** None reaches 60% on the holdout. Chasing a winner (the shipped rule) replicates: 67% on holdout and 67% on fresh wallets.
Exits: quick profit-taking was usually right, so Tilt never slows down sells.

## dev (217 wallets, 99% of scored lots with candles)

| signal | family | touched | lot share | median r hit / rest | beat (95% CI) | on top of chase |
|---|---|---|---|---|---|---|
| chase | control | 189 | 27% | -45% / -5% | 69% (62%–75%) | — of 0 |
| reBuyHigher | wallet | 182 | 13% | -11% / -11% | 62% (54%–68%) | 41% of 167 |
| avgDown | wallet | 162 | 7% | -25% / -10% | 46% (39%–54%) | 42% of 156 |
| bigBet | wallet | 146 | 13% | -6% / -12% | 40% (32%–48%) | 37% of 144 |
| spray | wallet | 100 | 19% | -28% / -8% | 37% (28%–47%) | 33% of 96 |
| snipe | pool | 152 | 11% | -10% / -11% | 30% (23%–37%) | 32% of 152 |
| knife | market | 134 | 5% | -10% / -11% | 45% (37%–53%) | 45% of 130 |
| nearTop | market | 99 | 2% | -14% / -11% | 43% (34%–53%) | 36% of 86 |
| fading | market | 117 | 6% | -6% / -11% | 35% (27%–44%) | 35% of 116 |
| thin | market | 121 | 7% | -5% / -12% | 26% (19%–35%) | 21% of 116 |

Exits: losers held longer than winners in 44% of 192 wallets (median ratio 0.91x).
Quick loss-sells (<= 15 min): holding 45 min longer would have paid in 45% of 159 wallets (median price after / sell 0.94x).
Quick profit-sells (<= 15 min): holding 45 min longer would have paid in 33% of 149 wallets (median 0.81x).

## holdout (639 wallets, 98% of scored lots with candles)

| signal | family | touched | lot share | median r hit / rest | beat (95% CI) | on top of chase |
|---|---|---|---|---|---|---|
| chase | control | 549 | 23% | -51% / -5% | 67% (63%–71%) | — of 0 |
| reBuyHigher | wallet | 511 | 13% | -15% / -10% | 57% (53%–61%) | 38% of 451 |
| avgDown | wallet | 457 | 7% | -20% / -10% | 46% (42%–51%) | 47% of 449 |
| bigBet | wallet | 467 | 13% | -8% / -11% | 34% (30%–39%) | 33% of 457 |
| spray | wallet | 268 | 20% | -25% / -8% | 36% (30%–42%) | 35% of 261 |
| snipe | pool | 419 | 16% | -13% / -10% | 30% (26%–35%) | 31% of 414 |
| knife | market | 424 | 8% | -6% / -11% | 40% (35%–44%) | 39% of 416 |
| nearTop | market | 248 | 2% | -15% / -10% | 47% (41%–53%) | 44% of 219 |
| fading | market | 357 | 6% | -6% / -11% | 42% (37%–47%) | 39% of 340 |
| thin | market | 385 | 11% | -4% / -12% | 33% (28%–38%) | 34% of 372 |

Exits: losers held longer than winners in 48% of 562 wallets (median ratio 0.94x).
Quick loss-sells (<= 15 min): holding 45 min longer would have paid in 42% of 439 wallets (median price after / sell 0.92x).
Quick profit-sells (<= 15 min): holding 45 min longer would have paid in 30% of 411 wallets (median 0.73x).

## fresh (917 wallets, 78% of scored lots with candles)

| signal | family | touched | lot share | median r hit / rest | beat (95% CI) | on top of chase |
|---|---|---|---|---|---|---|
| chase | control | 778 | 22% | -48% / -6% | 67% (64%–71%) | — of 0 |
| reBuyHigher | wallet | 769 | 12% | -13% / -11% | 55% (52%–59%) | 36% of 678 |
| avgDown | wallet | 670 | 7% | -27% / -11% | 44% (41%–48%) | 47% of 659 |
| bigBet | wallet | 691 | 13% | -9% / -12% | 37% (34%–41%) | 35% of 678 |
| spray | wallet | 439 | 19% | -21% / -10% | 39% (34%–43%) | 36% of 432 |
| snipe | pool | 607 | 9% | -13% / -12% | 28% (24%–32%) | 28% of 603 |
| knife | market | 624 | 9% | -10% / -12% | 42% (38%–46%) | 42% of 618 |
| nearTop | market | 370 | 1% | -17% / -12% | 44% (39%–49%) | 40% of 333 |
| fading | market | 529 | 5% | -7% / -12% | 38% (34%–42%) | 39% of 509 |
| thin | market | 576 | 12% | -6% / -13% | 34% (30%–38%) | 31% of 559 |

Exits: losers held longer than winners in 48% of 820 wallets (median ratio 0.98x).
Quick loss-sells (<= 15 min): holding 45 min longer would have paid in 47% of 650 wallets (median price after / sell 0.99x).
Quick profit-sells (<= 15 min): holding 45 min longer would have paid in 41% of 590 wallets (median 0.87x).

Note: market candles were fetched for the dev and holdout sets. The fresh set reuses the cached candles of pools it shares with them (78% of its scored lots), so its market rows are a partial check, as the pre-registration says.
