# Collect active Solana trader wallets from recent trades in trending + new pools.
import sys,json,collections,os
sys.path.insert(0,os.path.dirname(__file__)); from cg import get
os.makedirs('data/tilt',exist_ok=True)
pools=[]
for ep in ['/onchain/networks/solana/trending_pools','/onchain/networks/solana/pools']:
    for page in range(1,11):
        r=get(ep,page=page)
        if r.ok: pools+=[p['attributes']['address'] for p in r.json()['data']]
pools=list(dict.fromkeys(pools)); cnt=collections.Counter()
for a in pools:
    r=get(f'/onchain/networks/solana/pools/{a}/trades')
    if r.ok:
        for t in r.json()['data']: cnt[t['attributes']['tx_from_address']]+=1
json.dump(cnt,open('data/tilt/wallets_seen.json','w')); print('pools',len(pools),'wallets',len(cnt))
