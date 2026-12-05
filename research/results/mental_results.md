# Mental-game patterns: results

Expectations were frozen in `mental_prereg.md` before the holdout and fresh runs (code hash 8fca4d39d54e2112, unchanged).
Sets: dev = data/tilt/w (217 wallets), holdout = data/tilt/w2 (639), fresh = first 626 fetched of a new random sample w3 (277 evaluated). Same period (5 Sep – 4 Dec 2026), same sourcing.

## Blocking the pattern: beat "trade smaller" on PnL and drawdown (bar: 60%)

| pattern | dev | holdout | fresh | on top of chase (holdout) | buys in pattern worse than the wallet's other buys (holdout) |
|---|---|---|---|---|---|
| Adding to a winner (shipped rule) | 69% | 67% (63%–71%) | 65% (59%–71%) | — | 83% of 480 |
| Any buy ≤30 min after a losing sell (old test) | 33% | 32% (29%–36%) | 39% (33%–45%) | 33% | 38% of 512 |
| Revenge: sizing up ≥1.5× within 30 min of a real loss | 39% | 38% (33%–43%) | 41% (34%–48%) | 36% | 43% of 249 |
| Revenge: new token ≤3 min after a real loss | 47% | 42% (36%–48%) | 43% (35%–51%) | 38% | 52% of 193 |
| Speeding up after a loss (gap <⅓ of usual) | 32% | 34% (30%–39%) | 40% (34%–47%) | 34% | 42% of 429 |
| Getting even: re-buying a token you just lost on (≤60 min) | 27% | 29% (25%–33%) | 35% (29%–41%) | 32% | 32% of 407 |
| Panic out, FOMO back: sold at a loss, rebuy higher ≤30 min | 28% | 30% (26%–34%) | 32% (26%–39%) | 32% | 35% of 351 |
| Martingale: rising size over 3 buys on a losing streak | 40% | 40% (35%–45%) | 42% (35%–49%) | 38% | 46% of 248 |
| Riskier after a loss: pool <1 h old, usual >6 h | 40% | 46% (40%–52%) | 53% (45%–61%) | 47% | 62% of 204 |
| Session underwater by more than a usual buy | 41% | 43% (39%–48%) | 41% (35%–48%) | 38% | 45% of 387 |
| Session underwater by 3× a usual buy | 51% | 51% (46%–56%) | 49% (42%–57%) | 40% | 50% of 283 |
| Buying 3 h+ into a session | 56% | 55% (49%–62%) | 53% (43%–63%) | 39% | 58% of 202 |
| Overtrading: 24 h buys ≥3× your usual day | 39% | 43% (38%–48%) | 41% (34%–48%) | 39% | 58% of 342 |
| Off-rhythm: an hour you rarely trade (<2%) | 40% | 40% (35%–45%) | 43% (35%–50%) | 37% | 47% of 320 |
| House money: up in session, size ≥2× | 41% | 47% (42%–53%) | 46% (38%–54%) | 34% | 57% of 247 |
| Hot hand: 3+ wins in a row, size ≥2× | 39% | 44% (39%–49%) | 38% (32%–46%) | 37% | 55% of 277 |
| 2+ mental-game signals at once | 38% | 38% (34%–42%) | 42% (36%–49%) | 40% | 44% of 454 |

## Chase buys made in the state vs the same wallet's other chase buys (share of wallets where worse)

| state | dev | holdout | fresh |
|---|---|---|---|
| revengeNaive | 37% | 36% (31%–41%) | 39% (32%–47%) |
| revengeSize | 43% | 41% (33%–50%) | 62% (47%–74%) |
| revengeFast | 39% | 55% (45%–65%) | 61% (45%–75%) |
| speedUp | 38% | 37% (32%–43%) | 39% (31%–48%) |
| getEven | 30% | 33% (27%–40%) | 42% (32%–53%) |
| whipsaw | 29% | 35% (28%–42%) | 46% (35%–57%) |
| martingale | 50% | 41% (32%–50%) | 54% (39%–68%) |
| degenShift | 53% | 51% (41%–60%) | 53% (39%–66%) |
| tiltSession | 46% | 40% (35%–47%) | 46% (37%–55%) |
| tiltSessionDeep | 54% | 50% (43%–58%) | 49% (38%–60%) |
| longSession | 46% | 52% (44%–60%) | 64% (51%–75%) |
| overtradeDay | 61% | 63% (56%–69%) | 54% (44%–63%) |
| offHours | 44% | 42% (36%–50%) | 35% (25%–46%) |
| houseMoney | 58% | 56% (48%–64%) | 49% (37%–61%) |
| hotHand | 47% | 59% (50%–66%) | 45% (34%–57%) |
| tiltScore2 | 43% | 44% (39%–50%) | 43% (35%–51%) |

## Verdict on the frozen expectations
1. Behaviour changes after a real loss: faster buying in 84% / 80% / 77% of wallets (median gap 0.66× / 0.64× / 0.63×). Confirmed.
2. No mental-game pattern reaches 60% when blocked. Confirmed (best: degenShift 53% fresh, longSession 55% holdout).
3. None reaches 60% on top of the chase rule. Confirmed (max 53%).
4. Chase while overtrading is worse: 61% dev, 63% holdout, **54% fresh (44–63%)**. Not confirmed on fresh wallets.
5. Chase rule still holds: 69% / 67% / **65% on fresh wallets (59–71%)**. Confirmed.

Caveats: same calendar period for all sets; the fresh set was partial when analysed; 17 patterns × 3 views were looked at, so single borderline numbers are expected by chance.
