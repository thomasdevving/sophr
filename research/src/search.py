"""Pre-registered recipe search on dev wallets, train period only.

usage: python src/search.py   -> results/search_train.csv, results/frozen.json
"""
import sys, os, json, numpy as np, pandas as pd
from sklearn.tree import DecisionTreeClassifier, export_text
sys.path.insert(0, os.path.dirname(__file__))
from recipes import STATES, INTERVENTIONS, SPLIT, evaluate

D = 'data/tilt'; os.makedirs('results', exist_ok=True)
TREE_X = ['addon', 'addon_rel', 'size_ratio', 'mins_since_loss_other', 'loss24_rel', 'streak', 'burst',
          'hour', 'pump1h', 'pump24', 'vol24', 'age_h', 'n_prev_buys']


def load(sub):
    L = pd.read_pickle(f'{D}/lots_{sub}.pkl')
    return L.sort_values(['wid', 'ts']).reset_index(drop=True)


def tree_state(tr):
    X = tr[TREE_X].fillna(-1).values; y = (tr.r < -0.5).astype(int).values
    t = DecisionTreeClassifier(max_depth=2, min_samples_leaf=500, random_state=0).fit(X, y)
    base = y.mean(); leaves = t.apply(X)
    rate = pd.Series(y).groupby(leaves).mean()
    bad = [int(l) for l, v in rate.items() if v > base + 0.10]
    return t, bad, export_text(t, feature_names=TREE_X), base, rate.to_dict()


def tree_mask(t, bad, L):
    return pd.Series(np.isin(t.apply(L[TREE_X].fillna(-1).values), bad), index=L.index)


def main():
    L = load('w'); tr = L[L.ts < SPLIT].reset_index(drop=True)
    print('dev-train lots', len(tr), 'wallets', tr.wid.nunique(), flush=True)
    rows = []
    def run(name, mask):
        for iv in INTERVENTIONS:
            e = evaluate(tr, mask, iv); rows.append(dict(recipe=f'{name}|{iv}', state=name, iv=iv, hit_rate=mask.mean(), **e))
    for s, fn in STATES.items(): run(s, fn(tr).fillna(False))
    R = pd.DataFrame(rows)
    good = [s for s in STATES if (R[(R.state == s)].delta_lo > 0).any()]
    if good:
        u = np.zeros(len(tr), bool)
        for s in good: u |= STATES[s](tr).fillna(False).values
        run('union(' + '+'.join(good) + ')', pd.Series(u))
    t, bad, txt, base, rates = tree_state(tr)
    print(txt, 'base', round(base, 3), 'leaf rates', {k: round(v, 3) for k, v in rates.items()}, 'bad leaves', bad)
    if bad: run('tree', tree_mask(t, bad, tr))
    R = pd.DataFrame(rows)
    R.to_csv('results/search_train.csv', index=False)
    elig = R[R.coverage >= 0.5].sort_values('delta_lo', ascending=False)
    frozen, seen = [], set()
    for x in elig.itertuples():
        if x.state in seen: continue
        frozen.append(x.recipe); seen.add(x.state)
        if len(frozen) == 3: break
    json.dump(dict(frozen=frozen, union=good, tree=dict(bad_leaves=bad, text=txt)), open('results/frozen.json', 'w'), indent=1)
    import pickle; pickle.dump(t, open('results/tree.pkl', 'wb'))
    cols = ['recipe', 'hit_rate', 'coverage', 'beat', 'beat_usd', 'beat_dd', 'delta_mean', 'delta_lo', 'delta_hi',
            'usd_vs_uniform', 'ms_beat', 'ms_delta_lo']
    pd.set_option('display.width', 250)
    print(R.sort_values('delta_lo', ascending=False)[cols].head(25).round(3).to_string())
    print('FROZEN', frozen)


if __name__ == '__main__':
    main()
