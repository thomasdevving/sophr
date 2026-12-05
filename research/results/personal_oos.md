# Does "this habit cost you" predict the future?

Script: `src/personal_oos.js`. Per wallet with >= 10 scored buys: the first 60% (by time) is the history,
the last 40% is "later". A habit is flagged for a wallet when, in its history, it has >= 5 closed buys,
their median return is >= 10 points below the wallet's other buys, and they lost money in total (strict rule;
a loose rule without the 10 points and the net loss is reported too). Later, the habit is blocked and scored
with the main metric. Raw output: `personal_oos.txt`.

| habit | holdout: flagged, block later helped | fresh: flagged, block later helped |
|---|---|---|
| chase | 78% (72–83), n=209 | 76% (71–81), n=271 |
| revengeSize | 50% (33–67), n=28 | 37% (24–52), n=41 |
| revengeFast | 50% (33–67), n=30 | 49% (36–62), n=53 |
| getEven | 16% (7–32), n=32 | 34% (22–48), n=47 |
| martingale | 25% (11–47), n=20 | 44% (29–61), n=34 |
| tiltSessionDeep | 51% (36–67), n=37 | 43% (30–57), n=49 |
| longSession | 57% (37–74), n=23 | 58% (41–74), n=31 |
| overtradeDay | 35% (25–48), n=62 | 34% (24–44), n=83 |
| hotHand | 46% (29–65), n=26 | 36% (22–53), n=33 |

**Reading.** For chasing a winner, a costly history predicts that blocking it later helps (78% and 76%, against 59% for all wallets). For the mental-game habits it does not: a costly history still leaves blocking below 60%. Tilt therefore tags "Cost you" for every habit, but only says blocking is likely to help for chasing.
