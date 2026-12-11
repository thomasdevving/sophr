"""Score the frozen rule on more wallets it never saw, with the same metrics as validate.py.

The rule (pyramid · block, adding more than 10% above the first entry) was frozen on the dev set and passed on the
holdout (w2). w3 and w4 are two later draws of 2,000 wallets each from the same pool list, disjoint from w and w2 and
from each other. They were never used to pick or tune the rule. Nothing here changes the rule or the metrics.

usage: python src/validate_more.py  -> results/validation_more.csv
"""
import sys, os, json
import pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from recipes import STATES, SPLIT, evaluate
from search import load

D = 'data/tilt'
REC, IV = 'pyramid', 'block'


def main():
    # the sets must not share a wallet
    seen = {}
    for s in ('w', 'w2', 'w3', 'w4'):
        keys = set(json.load(open(f'{D}/addrmap_{s}.json')))
        for o, k in seen.items():
            assert not (keys & k), f'{s} shares wallets with {o}'
        seen[s] = keys
    sets = {s: load(s) for s in ('w2', 'w3', 'w4')}
    sets['w3+w4'] = pd.concat([sets['w3'], sets['w4']])
    sets['w2+w3+w4'] = pd.concat([sets['w2'], sets['w3'], sets['w4']])
    rows = []
    for name, L in sets.items():
        for per, X in (('full', L), ('train', L[L.ts < SPLIT]), ('test', L[L.ts >= SPLIT])):
            if per != 'full' and name not in ('w2+w3+w4',): continue
            X = X.reset_index(drop=True); m = STATES[REC](X).fillna(False)
            rows.append(dict(recipe=f'{REC}|{IV}', set=name, period=per, outcome='r', **evaluate(X, m, IV)))
            if per == 'full':
                Xv = X.assign(r=X.r_v)
                rows.append(dict(recipe=f'{REC}|{IV}', set=name, period=per, outcome='r_v', **evaluate(Xv, m, IV)))
    R = pd.DataFrame(rows); R.to_csv('results/validation_more.csv', index=False)
    pd.set_option('display.width', 300)
    cols = ['set', 'period', 'outcome', 'wallets', 'coverage', 'beat', 'beat_usd', 'beat_dd', 'delta_mean', 'delta_lo',
            'delta_hi', 'delta_med', 'ms_beat', 'ms_delta_lo']
    print(R[[c for c in cols if c in R]].round(3).to_string())


if __name__ == '__main__':
    main()
