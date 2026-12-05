# Personal chase threshold: pre-registration

Written 2026-12-05, before running anything below on any wallet set.

## Question
Tilt blocks add-ons above 1.1x the first entry for everyone. Can a wallet's own history pick a better threshold?

## Split
Per wallet with >= 10 scored buys: first 60% of scored buys by time = history, last 40% = later.

## Personal threshold (decided from the history only)
Candidates T in {1.0, 1.1, 1.25, 1.5, 2.0}; an add-on is hit when it buys more of a held token at price / first entry > T.
The personal threshold is the lowest T whose hits in the history have >= 5 scored buys, a median return >= 10 points
below the wallet's other buys, and a net loss. A wallet with no such T gets no personal threshold (the global 1.1 applies).

## Scored in the later part (main metric: beat = R > U and DD_R < DD_U, among touched wallets)
1. Personal rule: block add-ons above the personal T.
2. Global rule on the same wallets: block add-ons above 1.1.
3. Head to head on the same wallets: share where the personal rule keeps more PnL than the global rule (R_personal > R_global),
   ties excluded.

## Bar
The personal threshold ships only if, on the holdout AND the fresh set: the personal rule beats >= 60% of wallets,
is not more than 2 points below the global rule on the same wallets, and wins the head to head in >= 50%.
Otherwise Tilt keeps 1.1 for everyone and only uses the history to label chasing as costly for you (already tested:
blocking later helped 78% holdout / 76% fresh of such wallets).
Dev (w) results are reported but decide nothing.
