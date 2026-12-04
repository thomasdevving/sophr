import os,sys,requests,time
def _key():
    k=os.environ.get('COINGECKO_API_KEY')
    if not k and os.path.exists('.env'):
        ks=[l.split('=',1)[1].strip() for l in open('.env') if l.startswith('COINGECKO_API_KEY=')]
        k=ks[0] if ks else None
    return k
B='https://pro-api.coingecko.com/api/v3'
S=requests.Session()
_k=_key()
if _k: S.headers['x-cg-pro-api-key']=_k
else: print('cg.py: no COINGECKO_API_KEY found; sending requests without key header (expecting a proxy/network secret to inject x-cg-pro-api-key)',file=sys.stderr)
def get(p,**k):
    r=None
    for i in range(6):
        try: r=S.get(B+p,params=k,timeout=40)
        except requests.RequestException: time.sleep(5*(i+1)); continue
        if r.status_code==429: time.sleep(10); continue
        return r
    return r
def check():
    r=get('/key')
    if r.status_code!=200: raise SystemExit(f'Coingecko auth/network check failed: HTTP {r.status_code}')
    return True
