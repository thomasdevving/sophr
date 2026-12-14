# Personal chase threshold: results

Pre-registered in `personal_chase_prereg.md` before any run. Script: `src/personal_chase.js`, raw output: `personal_chase.txt`.

**Corrected 14 Dec 2026.** The first version of this script used each wallet's full-period replay as its history, so lots bought in the first 60% carried exits and end-of-data prices from the later part (look-ahead). The history is now replayed from the trades before the cut only, with open positions marked at the last trade price before the cut (`src/pit.js`). The tables below are from the corrected run; the earlier numbers are in git history.

Beat = R > U and DD_R < DD_U on the later 40% of each wallet's scored buys, 95% Wilson intervals.

| | dev (208 wallets) | holdout (615) | fresh (875) |
|---|---|---|---|
| personal threshold | 78% (67–86), n=72 | 72% (65–78), n=203 | 70% (64–75), n=310 |
| global 1.1, same wallets | 68% (57–78), n=76 | 70% (64–76), n=203 | 71% (66–76), n=300 |
| head to head, personal keeps more PnL | 58% (46–70) of 62 | 56% (48–64) of 152 | 53% (46–59) of 235 |
| wallets with no personal threshold, global 1.1 | 56% (45–65), n=90 | 50% (44–56), n=266 | 49% (44–54), n=381 |

Thresholds picked from the history: holdout 1.0: 118, 1.1: 50, 1.25: 20, 1.5: 11, 2.0: 18 (none: 398);
fresh 1.0: 158, 1.1: 68, 1.25: 42, 1.5: 31, 2.0: 25 (none: 551).

## Verdict
The first run failed the bar (fresh: 66% vs 69%, 3 points below the global rule). That run had the look-ahead described
above. With the history taken at the cut, the personal threshold meets the written bar on both sets: 72% and 70%, at most
1 point below the global rule on the same wallets, and ahead in 56% and 53% of head-to-heads. Because the fix came after
the first result was seen, this is a lead for a new pre-registered test on new wallets, not a pass. Sophr keeps 1.1 for everyone.

The extension shows your own add-on record, the record for the band the current buy is in, and the "Cost you" label on
the card, in settings and in Your game, from closed buys only (exits it can see in your 90 days of trades).

## Not pre-registered (exploratory, not used)
Wallets whose history has no costly chase got only 44–46% from blocking chase later. That would argue for a notice instead of
a block for them, but it was not part of the pre-registration, so the default stays block and the user decides.
