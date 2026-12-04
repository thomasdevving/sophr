import os,requests,time
def _key():
    k=os.environ.get('COINGECKO_API_KEY')
    if not k and os.path.exists('.env'):
        k=[l.split('=',1)[1].strip() for l in open('.env') if l.startswith('COINGECKO_API_KEY=')][0]
    if not k: raise SystemExit('Set COINGECKO_API_KEY (Analyst plan) in the environment or .env')
    return k
B='https://pro-api.coingecko.com/api/v3'
S=requests.Session(); S.headers['x-cg-pro-api-key']=_key()
def get(p,**k):
    for i in range(6):
        try: r=S.get(B+p,params=k,timeout=40)
        except requests.RequestException: time.sleep(5); continue
        if r.status_code==429: time.sleep(10); continue
        return r
    return r
