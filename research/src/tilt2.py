import json,glob,os,numpy as np,pandas as pd
D='data/tilt'
P=pd.read_pickle(f'{D}/positions.pkl'); P=P[P.age_h.notna()].copy()
# close time per position = last sell of that token in the wallet
close={}
for fn in glob.glob(f'{D}/w/*.json'):
    w=os.path.basename(fn)[:-5]; t=json.load(open(fn))['trades']
    for x in t:
        if x['kind']=='sell':
            k=(w,x['from_token_address']); ts=pd.Timestamp(x['block_timestamp'])
            if k not in close or ts>close[k]: close[k]=ts
P['close']=[close.get((a,b)) for a,b in zip(P.w,P.token)]
P['big']=(P.first_usd>2*P.medbuy).astype(int)
# loss streak: the wallet's last 2 positions closed before this buy were both losses
P=P.sort_values(['w','ts']); P['streak']=0
for w,g in P.groupby('w'):
    c=g[g.close.notna()][['close','pnl']].sort_values('close')
    for idx,row in g.iterrows():
        prev=c[c.close<row.ts].tail(2)
        if len(prev)==2 and (prev.pnl<0).all(): P.at[idx,'streak']=1
P['tilt']=((P.revenge==1)|(P.streak==1)|(P.avg_down==1)|(P.big==1)).astype(int)
P.to_pickle(f'{D}/positions2.pkl')
def summ(m,name):
    a,b=P[m],P[~m]
    cap=P.ret.quantile(.99)
    # wallet-clustered bootstrap of difference in winsorized mean return
    ws=P.w.unique(); rng=np.random.default_rng(0); diffs=[]
    gp={w:g for w,g in P.assign(m=m.values).groupby('w')}
    for _ in range(300):
        s=pd.concat([gp[w] for w in rng.choice(ws,len(ws))])
        rc=s.ret.clip(upper=cap); diffs.append(rc[s.m].mean()-rc[~s.m].mean())
    lo,hi=np.percentile(diffs,[2.5,97.5])
    print(f'{name:10s} share {m.mean():.2f} wallets {P[m].w.nunique():3d} | loss {100*(a.pnl<0).mean():.0f}% vs {100*(b.pnl<0).mean():.0f}% | median ret {100*a.ret.median():.0f}% vs {100*b.ret.median():.0f}% | wins.mean {100*a.ret.clip(upper=cap).mean():.0f}% vs {100*b.ret.clip(upper=cap).mean():.0f}% (diff 95%CI {100*lo:.0f}..{100*hi:.0f})')
print('positions',len(P),'wallets',P.w.nunique())
for k in ['revenge','streak','avg_down','big','tilt']: summ(P[k]==1,k)
