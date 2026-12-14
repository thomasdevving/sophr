"""Write data/tilt/parity_expected.json: per holdout wallet, what the Python pipeline gets (scored lots, lots flagged
above 1.1x, total PnL, PnL with those blocked), for extension/test/parity.js to compare with the JS core.
usage (cwd = tilt-research, after build_buys.py w2):  python src/parity_expected.py [set]   (default w2)"""
import sys, json
sys.path.insert(0, 'src')
from search import load
S = sys.argv[1] if len(sys.argv) > 1 else 'w2'
H = load(S)
inv = {v: k for k, v in json.load(open(f'data/tilt/addrmap_{S}.json')).items()}
out = []
for wid, g in H.groupby('wid'):
    pnl = g.usd * g.r
    flag = (g.addon == 1) & (g.addon_rel > 1.1)
    out.append(dict(wid=wid, file=f'data/tilt/{S}/{inv[wid]}.json', lots=int(len(g)), flagged=int(flag.sum()), A=float(pnl.sum()), R=float(pnl[~flag].sum())))
json.dump(out, open('data/tilt/parity_expected.json', 'w'))
print(len(out), 'wallets -> data/tilt/parity_expected.json')
