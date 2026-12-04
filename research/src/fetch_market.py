"""Fetch market context for every outcome lot of one wallet folder: pool creation time and 5-minute OHLCV
around each buy (24h before to 65 min after), priced in the traded token.

usage: python src/fetch_market.py <dir>   -> data/tilt/pools_created.json, data/tilt/ohlcv/<pool>__<token>.json
Resumable: cached files are skipped.
"""
import sys, os, json, pandas as pd
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
from cg import get

D = 'data/tilt'; OH = f'{D}/ohlcv'; os.makedirs(OH, exist_ok=True)
PRE, POST, LIMIT = 24 * 3600, 65 * 60, 1000


def pools_created(pools):
    fn = f'{D}/pools_created.json'
    cr = json.load(open(fn)) if os.path.exists(fn) else {}
    todo = [p for p in pools if p not in cr]
    chunks = [todo[i:i + 30] for i in range(0, len(todo), 30)]
    def one(ch):
        r = get('/onchain/networks/solana/pools/multi/' + ','.join(ch))
        out = {p: None for p in ch}
        if r is not None and r.ok:
            for x in r.json()['data']: out[x['attributes']['address']] = x['attributes'].get('pool_created_at')
        return out
    with ThreadPoolExecutor(6) as ex:
        for o in ex.map(one, chunks): cr.update(o)
    json.dump(cr, open(fn, 'w'))
    return cr


def merged_windows(times):
    w = []
    for t in sorted(times):
        s, e = t - PRE, t + POST
        if w and s <= w[-1][1]: w[-1][1] = max(w[-1][1], e)
        else: w.append([s, e])
    return w


def one_pool(args):
    pool, token, times = args
    fn = f'{OH}/{pool}__{token}.json'
    if os.path.exists(fn): return 0
    candles = {}; calls = 0
    for s, e in merged_windows(times):
        before = int(e)
        for _ in range(6):
            r = get(f'/onchain/networks/solana/pools/{pool}/ohlcv/minute', aggregate=5, before_timestamp=before,
                    limit=LIMIT, currency='usd', token=token)
            calls += 1
            if r is None: return calls          # network failure: leave uncached, retry on next run
            if not r.ok: break
            lst = r.json()['data']['attributes']['ohlcv_list']
            for c in lst: candles[c[0]] = c
            if len(lst) < LIMIT: break
            oldest = min(c[0] for c in lst)
            if oldest <= s: break
            before = oldest
    json.dump(sorted(candles.values()), open(fn, 'w'))
    return calls


def main(sub):
    B = pd.read_pickle(f'{D}/buys_{sub}.pkl'); L = B[B.r.notna()]
    cr = pools_created(L.pool.unique().tolist())
    print('pools with created_at', sum(v is not None for v in cr.values()), '/', len(cr), flush=True)
    L = L.assign(t=(L.ts - pd.Timestamp(0, tz='UTC')) // pd.Timedelta('1s'))
    jobs = [(p, tok, g.t.tolist()) for (p, tok), g in L.groupby(['pool', 'token'])]
    print('pool/token pairs', len(jobs), flush=True)
    n = 0
    with ThreadPoolExecutor(6) as ex:
        for i, c in enumerate(ex.map(one_pool, jobs)):
            n += c
            if i % 500 == 0: print(i, 'pairs', n, 'calls', flush=True)
    print('finished', n, 'calls', flush=True)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'w')
