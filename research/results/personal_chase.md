# Personal chase threshold: results

Pre-registered in `personal_chase_prereg.md` before any run. Script: `src/personal_chase.js`, raw output: `personal_chase.txt`.
Beat = R > U and DD_R < DD_U on the later 40% of each wallet's scored buys, 95% Wilson intervals.

| | dev (208 wallets) | holdout (615) | fresh (875) |
|---|---|---|---|
| personal threshold | 77% (68–84), n=103 | 69% (64–74), n=297 | 66% (61–70), n=408 |
| global 1.1, same wallets | 70% (61–78), n=105 | 68% (62–73), n=290 | 69% (64–73), n=394 |
| head to head, personal keeps more PnL | 69% of 75 | 65% (58–71) of 209 | 66% (60–71) of 293 |
| wallets with no personal threshold, global 1.1 | 46% (34–58), n=61 | 44% (37–51), n=179 | 46% (40–52), n=287 |

Thresholds picked from the history: holdout 1.0: 212, 1.1: 55, 1.25: 18, 1.5: 9, 2.0: 10 (none: 311);
fresh 1.0: 284, 1.1: 77, 1.25: 31, 1.5: 16, 2.0: 15 (none: 452).

## Verdict
Fails the bar. On fresh wallets the personal threshold is 3 points below the global rule on the same wallets (66% vs 69%),
more than the 2 points allowed. Tilt keeps 1.1 for everyone.

What ships instead is what was already tested in `personal_oos.md`: your own history labels chasing as "cost you"
(>= 5 closed add-ons, median return >= 10 points below your other buys, net loss), and for wallets like that blocking it
afterwards helped 78% (holdout) / 76% (fresh). The extension shows your own add-on record, the record for the band the
current buy is in, and that label on the card, in settings and in Your game. In the extension the record uses closed buys
only (exits it can see in your 90 days of trades), so it can differ a little from the research numbers.

## Not pre-registered (exploratory, not used)
Wallets whose history has no costly chase got only 44–46% from blocking chase later. That would argue for a notice instead of
a block for them, but it was not part of the pre-registration, so the default stays block and the user decides.
