# Does "this habit cost you" predict the future?

Script: `src/personal_oos.js`. Per wallet with >= 10 scored buys: the first 60% (by time) is the history,
the last 40% is "later". A habit is flagged for a wallet when, in its history, it has >= 5 closed buys,
their median return is >= 10 points below the wallet's other buys, and they lost money in total (strict rule;
a loose rule without the 10 points and the net loss is reported too). Later, the habit is blocked and scored
with the main metric. Raw output: `personal_oos.txt`.

**Corrected 14 Dec 2026.** The first version of this script used each wallet's full-period replay as its history, so lots bought in the first 60% carried exits and end-of-data prices from the later part (look-ahead). The history is now replayed from the trades before the cut only, with open positions marked at the last trade price before the cut (`src/pit.js`). The tables below are from the corrected run; the earlier numbers are in git history.


| habit | holdout: flagged, block later helped | fresh: flagged, block later helped |
|---|---|---|
| chase | 74% (66–80), n=141 | 74% (67–79), n=186 |
| revengeSize | 50% (31–69), n=24 | 33% (20–48), n=40 |
| revengeFast | 42% (26–59), n=31 | 50% (35–65), n=38 |
| getEven | 25% (11–47), n=20 | 32% (19–49), n=34 |
| martingale | 29% (15–49), n=24 | 32% (16–53), n=22 |
| tiltSessionDeep | 65% (46–81), n=26 | 52% (39–65), n=52 |
| longSession | 67% (39–86), n=12 | 73% (52–87), n=22 |
| overtradeDay | 33% (21–48), n=45 | 44% (32–58), n=54 |
| hotHand | 38% (21–57), n=24 | 33% (17–55), n=21 |

**Reading.** For chasing a winner, a costly history still predicts that blocking it later helps (74% on both sets, against 59% for all wallets). For most mental-game habits it does not. Long sessions come out above 60% on both sets, but on 12 and 22 wallets, with lower bounds of 39% and 52%: not enough to act on. The extension tags "Cost you" for every habit from your own closed buys, and makes no claim on the card or in settings about what blocking will do for you.
