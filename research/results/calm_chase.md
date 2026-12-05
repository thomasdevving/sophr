# Chase default for calm histories: results

Pre-registered in `calm_chase_prereg.md` and committed before the test set was fetched. Script: `src/calm_chase.js`,
raw output: `calm_chase.txt`. Test set w4: 2000 new wallets (seed 11), 878 with >= 10 scored buys.
Block chase (above 1.1x) in the later 40%, beat = R > U and DD_R < DD_U among touched wallets, Wilson 95%.

| group (from the first 60%) | wallets touched | beat |
|---|---|---|
| costly chase history | 423 | 60% (55–64) |
| calm history | 263 | 51% (45–57) |
| calm, with >= 5 add-ons seen (subgroup) | 215 | 49% (42–55) |
| calm, fewer add-ons (subgroup) | 48 | 63% (48–75) |

## Verdict
Bar not met. The calm group's beat is 51%, not below 50% (its upper bound, 57%, is below 60%). The default stays
Block for everyone. On the earlier sets the same group was at 44–46%, so the exploratory finding shrank on new wallets.

## What the extension does with it
Nothing changes by default. In settings, a wallet whose own history is calm (>= 10 closed buys, no add-on threshold
whose buys cost it) sees this result next to the chase control, so the user can pick Notice if they want.
Costly histories came out at 60% on w4 (78% holdout / 76% fresh in `personal_oos.md`, which used a stricter rule at 1.1 only).
