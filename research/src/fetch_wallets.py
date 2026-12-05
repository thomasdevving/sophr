import sys,json,random,os,time
sys.path.insert(0,os.path.dirname(__file__))
from cg import get
D='data/tilt'
OUT=sys.argv[1] if len(sys.argv)>1 else 'w'; N=int(sys.argv[2]) if len(sys.argv)>2 else 450; SEED=int(sys.argv[3]) if len(sys.argv)>3 else 7
cnt=json.load(open(f'{D}/wallets_seen.json'))
done=set()
for d in ('w','w2','w3','w4'):
    if os.path.isdir(f'{D}/{d}') and d!=OUT: done|={f[:-5] for f in os.listdir(f'{D}/{d}')}
random.seed(SEED); ws=random.sample([w for w in cnt if w not in done],min(N,len(cnt)-len(done)))
WIN=[('2026-09-05','2026-10-05'),('2026-10-05','2026-11-04'),('2026-11-04','2026-12-04')]
os.makedirs(f'{D}/{OUT}',exist_ok=True)
def one(w):
    fn=f'{D}/{OUT}/{w}.json'
    if os.path.exists(fn): return
    trades=[]; capped=False
    for f,t in WIN:
        cur=None
        for page in range(8):
            k={'from':f,'to':t,'per_page':300}
            if cur: k['cursor']=cur
            r=get(f'/onchain/networks/solana/wallets/{w}/trades',**k)
            if not r.ok: break
            j=r.json(); trades+=[x['attributes'] for x in j['data']]
            cur=j.get('meta',{}).get('next_cursor')
            if not cur: break
        else: capped=True
        if capped: break
    pnl=[]
    if not capped and 20<=len(trades):
        for page in range(1,6):
            r=get(f'/onchain/wallets/{w}/pnl',networks='solana',per_page=300,page=page)
            if not r.ok: break
            ts=r.json()['data']['attributes']['token_stats']; pnl+=ts
            if len(ts)<300: break
    json.dump({'trades':trades,'capped':capped,'pnl':pnl},open(fn,'w'))
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(6) as ex:
    for i,_ in enumerate(ex.map(one,ws)):
        if i%25==0: print(i,'done',flush=True)
print('finished',flush=True)
