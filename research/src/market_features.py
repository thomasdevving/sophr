"""Add point-in-time market features and cooldown prices to the outcome lots of one wallet folder.

usage: python src/market_features.py <dir>  -> data/tilt/lots_<dir>.pkl
Candles are 5-minute bars [start, o, h, l, c, v] priced in the traded token (USD).
  pump1h / pump24 : buy price vs the last close at least 1h / 24h earlier (or the first open if the pool is younger)
  vol24           : pool USD volume in the 24h before the buy
  px15 / px60     : last close of a bar that starts after the buy and ends by buy+15 / buy+60 min (else buy price)
  age_h           : pool age in hours at the buy (pools/multi pool_created_at)
"""
import sys, os, json, bisect, numpy as np, pandas as pd

D = 'data/tilt'; OH = f'{D}/ohlcv'


def price_before(starts, cl, op, T):
    i = bisect.bisect_right(starts, T - 300) - 1      # bar fully closed by T
    if i >= 0: return cl[i]
    return op[0] if starts else np.nan                 # pool younger than T: launch price


def main(sub):
    B = pd.read_pickle(f'{D}/buys_{sub}.pkl'); L = B[B.r.notna()].copy()
    cr = json.load(open(f'{D}/pools_created.json'))
    L['age_h'] = (L.ts - pd.to_datetime(L.pool.map(cr), utc=True)).dt.total_seconds() / 3600
    L['t'] = (L.ts - pd.Timestamp(0, tz='UTC')) // pd.Timedelta('1s')
    out = {k: np.full(len(L), np.nan) for k in ('pump1h', 'pump24', 'vol24', 'px15', 'px60', 'px_bar')}
    pos = {ix: n for n, ix in enumerate(L.index)}
    for (pool, tok), g in L.groupby(['pool', 'token']):
        fn = f'{OH}/{pool}__{tok}.json'
        if not os.path.exists(fn): continue
        c = json.load(open(fn))
        if not c: continue
        starts = [x[0] for x in c]; op = [x[1] for x in c]; cl = [x[4] for x in c]; vol = np.cumsum([x[5] for x in c])
        for ix, t, px in zip(g.index, g.t, g.px):
            n = pos[ix]
            p1, p24 = price_before(starts, cl, op, t - 3600), price_before(starts, cl, op, t - 86400)
            out['pump1h'][n] = px / p1 - 1 if p1 and p1 > 0 else np.nan
            out['pump24'][n] = px / p24 - 1 if p24 and p24 > 0 else np.nan
            a, b = bisect.bisect_left(starts, t - 86400), bisect.bisect_left(starts, t - 300)
            out['vol24'][n] = (vol[b - 1] if b > 0 else 0) - (vol[a - 1] if a > 0 else 0)
            pb = price_before(starts, cl, op, t + 300)
            out['px_bar'][n] = pb
            for N in (15, 60):
                j = bisect.bisect_right(starts, t + N * 60 - 300) - 1
                out[f'px{N}'][n] = cl[j] if j >= 0 and starts[j] > t - 300 else px
    for k, v in out.items(): L[k] = v
    L.to_pickle(f'{D}/lots_{sub}.pkl')
    print('lots', len(L), 'with ohlcv', int(L.px60.notna().sum()), 'age known', round(L.age_h.notna().mean(), 3))
    ok = L.px_bar.notna()
    print('trade px / candle close at buy: median', round(float((L.px[ok] / L.px_bar[ok]).median()), 3))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'w')
