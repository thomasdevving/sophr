# Chase default for wallets whose history shows no costly chasing: pre-registration

Written 2026-12-05, before fetching or looking at the wallet set it is tested on (w4, new wallets drawn from
wallets_seen.json minus w, w2, w3, seed 11).

## Where it comes from
In `personal_chase.md` (exploratory, not pre-registered) wallets with no personal chase threshold got only 44% (holdout)
and 46% (fresh) from blocking chase in the later part. Both sets have been seen, so this needs a new set.

## Groups (decided from the history only)
Per wallet with >= 10 scored buys: first 60% of scored buys by time = history, last 40% = later.
- costly: some T in {1.0, 1.1, 1.25, 1.5, 2.0} whose add-ons above T in the history have >= 5 scored buys, a median return
  >= 10 points below the wallet's other buys, and a net loss (the personal_chase.js rule).
- calm: no such T.
Secondary split of calm: calm-seen (>= 5 scored add-ons above 1.0 in the history) and calm-thin (fewer).

## Scored in the later part
Block chase (add-ons above 1.1, the shipped rule); beat = R > U and DD_R < DD_U, among touched wallets, Wilson 95%.

## Bar
Tilt changes the chase default from Block to Notice for calm wallets only if, on w4, the calm group's beat is below 50%
and the upper end of its 95% interval is below 60%. The costly group is reported as a check (expected >= 60%).
If the bar is missed, the default stays Block for everyone. Subgroups are reported but decide nothing.
