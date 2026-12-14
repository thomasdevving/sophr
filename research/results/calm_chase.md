# Chase default for calm histories: results

Pre-registered in `calm_chase_prereg.md` and committed before the test set was fetched. Script: `src/calm_chase.js`,
raw output: `calm_chase.txt`.

**Corrected 14 Dec 2026.** The first version of this script used each wallet's full-period replay as its history, so lots bought in the first 60% carried exits and end-of-data prices from the later part (look-ahead). The history is now replayed from the trades before the cut only, with open positions marked at the last trade price before the cut (`src/pit.js`). The tables below are from the corrected run; the earlier numbers are in git history.
 Test set w4: 2000 new wallets (seed 11), 878 with >= 10 scored buys.
Block chase (above 1.1x) in the later 40%, beat = R > U and DD_R < DD_U among touched wallets, Wilson 95%.

| group (from the first 60%) | wallets touched | beat |
|---|---|---|
| costly chase history | 293 | 63% (58–69) |
| calm history | 393 | 51% (46–56) |
| calm, with >= 5 add-ons seen (subgroup) | 345 | 50% (45–55) |
| calm, fewer add-ons (subgroup) | 48 | 63% (48–75) |

## Verdict
Bar not met, in the first run and in the corrected one: the calm group's beat is 51%, not below 50%. The default stays
Block for everyone.

## What the extension does with it
Nothing changes by default. In settings, a wallet whose own history shows no costly chasing is told so next to the chase
control, so the user can pick Notice if they want.
