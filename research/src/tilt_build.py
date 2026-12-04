# Build position table: one row per (wallet, token) first bought inside the 90-day window
import json,glob,os,sys,numpy as np,pandas as pd
sys.path.insert(0,os.path.dirname(__file__))
from cg import get
D='data/tilt'
SOL='So11111111111111111111111111111111111111112'
rows=[]; wstats=[]; sells=[]
for fn in glob.glob(f'{D}/w/*.json'):
    w=os.path.basename(fn)[:-5]; j=json.load(open(fn))
    t=pd.DataFrame(j['trades'])
    if j['capped'] or len(t)<20 or not j['pnl']: 
        wstats.append(dict(w=w,n=len(t),capped=j['capped'],used=False)); continue
    t['ts']=pd.to_datetime(t.block_timestamp)
    t['token']=np.where(t.kind=='buy',t.to_token_address,t.from_token_address)
    t['usd']=t.volume_in_usd.astype(float)
    t['px']=np.where(t.kind=='buy',t.price_to_in_usd,t.price_from_in_usd).astype(float)
    days=max((t.ts.max()-t.ts.min()).total_seconds()/86400,1)
    pn={p['address']:p for p in j['pnl']}
    stable={a for a,p in pn.items() if (p.get('symbol') or '').upper() in ('USDC','USDT','USD1','PYUSD','USDS')}
    t=t[(t.token!=SOL)&(~t.token.isin(stable))].sort_values('ts')
    medbuy=t[t.kind=='buy'].usd.median()
    wstats.append(dict(w=w,n=len(t),capped=False,used=True,tpd=len(t)/days))
    sells+= [dict(w=w,token=a,sts=b) for a,b in zip(t[t.kind=='sell'].token,t[t.kind=='sell'].ts)]
    for tok,g in t.groupby('token'):
        b=g[g.kind=='buy']
        if b.empty or g.iloc[0].kind!='buy' or tok not in pn: continue
        p=pn[tok]; tb=float(p['total_buy_usd'] or 0)
        wb=b.usd.sum()
        if wb<5 or tb<=0 or abs(tb-wb)/tb>0.2: continue   # position must live inside window
        pnl=float(p['realized_pnl_usd'] or 0)+float(p['unrealized_pnl_usd'] or 0)
        fb=b.iloc[0]
        rows.append(dict(w=w,token=tok,ts=fb.ts,pool=fb.pool_address,dex=fb.pool_dex,buy_usd=wb,first_usd=fb.usd,
            n_buys=len(b),avg_down=int(len(b)>1 and (b.px.iloc[1:]<fb.px*0.9).any()),pnl=pnl,ret=pnl/wb,medbuy=medbuy))
P=pd.DataFrame(rows); W=pd.DataFrame(wstats)
# pool age at first buy
pools=P.pool.unique().tolist(); created={}
for i in range(0,len(pools),30):
    r=get('/onchain/networks/solana/pools/multi/'+','.join(pools[i:i+30]))
    if r.ok:
        for x in r.json()['data']: created[x['attributes']['address']]=x['attributes'].get('pool_created_at')
P['pool_created']=pd.to_datetime(P.pool.map(created),utc=True)
P['age_h']=(P.ts-P.pool_created).dt.total_seconds()/3600
# revenge: first buy within 30 min after selling a different token that ended as a loss
P=P.sort_values(['w','ts'])
S=pd.DataFrame(sells)
lossy=set(zip(P[P.pnl<0].w,P[P.pnl<0].token))
S=S[[ (a,b) in lossy for a,b in zip(S.w,S.token)]]
P['revenge']=0
for w,g in P.groupby('w'):
    st=S[S.w==w]
    if st.empty: continue
    for idx,row in g.iterrows():
        d=(row.ts-st[st.token!=row.token].sts).dt.total_seconds()
        if ((d>0)&(d<1800)).any(): P.at[idx,'revenge']=1
P.to_pickle(f'{D}/positions.pkl'); W.to_pickle(f'{D}/wallets.pkl')
print('wallets total',len(W),'used',W.used.sum(),'capped(bots)',W.capped.sum(),'too few trades',(~W.used&~W.capped).sum())
print('positions',len(P),'| pool age known',P.age_h.notna().mean().round(3))
