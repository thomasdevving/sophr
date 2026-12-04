import pandas as pd,numpy as np
D='data/tilt'
P=pd.read_pickle(f'{D}/positions.pkl'); W=pd.read_pickle(f'{D}/wallets.pkl')
P=P[P.age_h.notna()].copy()
P['big']=(P.first_usd>2*P.medbuy).astype(int)
RULES={'age<1h':lambda d:d.age_h<1,'age<6h':lambda d:d.age_h<6,'age<24h':lambda d:d.age_h<24,'age>7d':lambda d:d.age_h>168,
       'size>2x':lambda d:d.big==1,'avg_down':lambda d:d.avg_down==1,'revenge':lambda d:d.revenge==1,'pumpswap':lambda d:d.dex=='pumpswap'}
npos=P.groupby('w').size()
print('== Sample ==')
print('wallets with positions',len(npos),'| positions per wallet: median',int(npos.median()),'p25',int(npos.quantile(.25)),'p75',int(npos.quantile(.75)))
pw=P.groupby('w').pnl.sum()
print('wallets net negative over window: %.0f%% | position loss rate %.0f%% | median position return %.0f%%'%(100*(pw<0).mean(),100*(P.pnl<0).mean(),100*P.ret.median()))
print('\n== Generic patterns (all wallets pooled) ==')
for k,f in RULES.items():
    m=f(P)
    print(f'{k:9s} share {m.mean():.2f} | loss rate {100*(P[m].pnl<0).mean():.0f}% vs {100*(P[~m].pnl<0).mean():.0f}% | mean ret {100*P[m].ret.mean():.0f}% vs {100*P[~m].ret.mean():.0f}% | sum pnl ${P[m].pnl.sum():,.0f}')
print('\n== Out-of-sample personal rule test ==')
res=[]; rng=np.random.default_rng(0)
for w,g in P.groupby('w'):
    if len(g)<20: continue
    g=g.sort_values('ts'); h=len(g)//2; A,Bh=g.iloc[:h],g.iloc[h:]
    best=None
    for k,f in RULES.items():
        m=f(A)
        if m.sum()<4: continue
        s=A[m].pnl.sum()
        if s<0 and (best is None or s<best[1]): best=(k,s)
    if not best: res.append(dict(w=w,rule=None)); continue
    k=best[0]; mB=RULES[k](Bh)
    # random rule of same match share as baseline
    share=RULES[k](A).mean(); rB=rng.random(len(Bh))<share
    res.append(dict(w=w,rule=k,inA=best[1],nB=int(mB.sum()),pnlB_matched=Bh[mB].pnl.sum(),lossB_m=(Bh[mB].pnl<0).mean() if mB.sum() else np.nan,
                    lossB_u=(Bh[~mB].pnl<0).mean() if (~mB).sum() else np.nan,retB_m=Bh[mB].ret.mean() if mB.sum() else np.nan,retB_u=Bh[~mB].ret.mean() if (~mB).sum() else np.nan,
                    pnlB_random=Bh[rB].pnl.sum(),pnlB_total=Bh.pnl.sum()))
R=pd.DataFrame(res); Rr=R[R.rule.notna()&(R.nB>0)]
print('wallets tested',len(R),'| found a losing pattern in 1st half',R.rule.notna().sum(),'| pattern occurs again in 2nd half',len(Rr))
print('rule chosen:',Rr.rule.value_counts().to_dict())
print('2nd half: matched trades net negative in %.0f%% of wallets'%(100*(Rr.pnlB_matched<0).mean()))
print('2nd half loss rate matched %.0f%% vs unmatched %.0f%% (wallet avg)'%(100*Rr.lossB_m.mean(),100*Rr.lossB_u.mean()))
print('2nd half mean return matched %.0f%% vs unmatched %.0f%% (wallet avg, median %.0f%% vs %.0f%%)'%(100*Rr.retB_m.mean(),100*Rr.retB_u.mean(),100*Rr.retB_m.median(),100*Rr.retB_u.median()))
print('$ that blocking would have saved (sum over wallets): personal rule $%.0f | random rule $%.0f'%(-Rr.pnlB_matched.sum(),-Rr.pnlB_random.sum()))
print('median per wallet saved: personal $%.0f | random $%.0f'%(-Rr.pnlB_matched.median(),-Rr.pnlB_random.median()))
R.to_pickle(f'{D}/oos.pkl')
