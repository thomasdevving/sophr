"""Post-hoc robustness checks for the winning recipe on the holdout (NOT pre-registered; labelled as such).
usage: python src/robustness.py -> results/robustness_holdout.csv"""
import sys, os, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from recipes import evaluate, wins
from search import load

H = load('w2')
checks = {
    'pyramid >1.1x (frozen)': (H.addon == 1) & (H.addon_rel > 1.1),
    'placebo: add-on within 0.9-1.1x': (H.addon == 1) & H.addon_rel.between(0.9, 1.1),
    'placebo: add-on below 0.9x (avgdown)': (H.addon == 1) & (H.addon_rel < 0.9),
    'placebo: first buys only': H.addon == 0,
    'dose: pyramid 1.1-1.5x': (H.addon == 1) & H.addon_rel.between(1.1, 1.5, inclusive='right'),
    'dose: pyramid 1.5-2x': (H.addon == 1) & H.addon_rel.between(1.5, 2, inclusive='right'),
    'dose: pyramid >2x': (H.addon == 1) & (H.addon_rel > 2),
}
rng = np.random.default_rng(1); base = (H.addon == 1) & (H.addon_rel > 1.1)
checks['placebo: random lots, same rate'] = pd.Series(rng.random(len(H)) < base.mean(), index=H.index)
rows = []
for name, m in checks.items():
    for iv in ['block', 'cap50']:
        e = evaluate(H, m.fillna(False), iv)
        lot = H[m.fillna(False)]
        rows.append(dict(check=name, iv=iv, hit_rate=m.mean(), lot_median_r=lot.r.median(),
                         lot_mean_r_w99=wins(lot.r.values, 0, 99).mean(), **e))
R = pd.DataFrame(rows); R.to_csv('results/robustness_holdout.csv', index=False)
pd.set_option('display.width', 300)
print(R[['check', 'iv', 'hit_rate', 'lot_median_r', 'lot_mean_r_w99', 'coverage', 'beat', 'delta_mean', 'delta_lo', 'delta_hi', 'ms_beat', 'usd_vs_uniform']].round(3).to_string())
rest = H[~base]; print('other lots: median r', round(rest.r.median(), 3), 'mean r (w99)', round(wins(rest.r.values, 0, 99).mean(), 3))
