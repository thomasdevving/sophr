"""Validate the frozen recipes: dev-test and holdout (full window and per period).

usage: python src/validate.py   -> results/validation.csv, results/holdout_wallets_<recipe>.csv
"""
import sys, os, json, pickle, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from recipes import STATES, SPLIT, evaluate, per_wallet
from search import load, tree_mask

F = json.load(open('results/frozen.json'))


def mask_for(state, L):
    if state == 'tree': return tree_mask(pickle.load(open('results/tree.pkl', 'rb')), F['tree']['bad_leaves'], L)
    if state.startswith('union('):
        m = np.zeros(len(L), bool)
        for s in state[6:-1].split('+'): m |= STATES[s](L).fillna(False).values
        return pd.Series(m, index=L.index)
    return STATES[state](L).fillna(False)


def main():
    dev = load('w'); ho = load('w2')
    sets = {'dev_train': dev[dev.ts < SPLIT], 'dev_test': dev[dev.ts >= SPLIT],
            'holdout_full': ho, 'holdout_train': ho[ho.ts < SPLIT], 'holdout_test': ho[ho.ts >= SPLIT]}
    rows = []
    for rec in F['frozen']:
        state, iv = rec.split('|')
        for name, L in sets.items():
            L = L.reset_index(drop=True); m = mask_for(state, L)
            rows.append(dict(recipe=rec, set=name, outcome='r', **evaluate(L, m, iv)))
            if name == 'holdout_full':   # sensitivity: original V-based outcome
                Lv = L.assign(r=L.r_v)
                rows.append(dict(recipe=rec, set=name, outcome='r_v', **evaluate(Lv, m, iv)))
                W = per_wallet(L, m, iv)
                W['wid'] = range(len(W))   # anonymous index only
                W.round(4).to_csv(f"results/holdout_wallets_{rec.replace('|', '_').replace('+', '-')}.csv", index=False)
    R = pd.DataFrame(rows); R.to_csv('results/validation.csv', index=False)
    pd.set_option('display.width', 300)
    cols = ['recipe', 'set', 'outcome', 'wallets', 'coverage', 'beat', 'beat_usd', 'beat_dd', 'delta_mean', 'delta_lo',
            'delta_hi', 'usd_vs_uniform', 'med_usd_vs_uniform', 'worst_vs_uniform', 'ms_beat', 'ms_delta_lo', 'per_week']
    print(R[cols].round(3).to_string())


if __name__ == '__main__':
    main()
