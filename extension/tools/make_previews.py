"""Build test/options-preview.html and test/replay-preview.html from the real extension pages, with a
chrome.storage stub, so they can be opened from a plain web server (and screenshotted for the site).
replay-preview takes ?src=win|miss, ?at=0..1000 (scrub position) and ?view=replay|mind|evidence.
usage: python3 extension/tools/make_previews.py"""
import os, re
EXT = os.path.join(os.path.dirname(__file__), '..')
STUB = ('<script>(()=>{'
        # PROFILE: the demo "median miss" wallet's records (Mind.profile) and HB.personal holdout results
        'const PROFILE={profile:{chase:{n:25,closed:21,lost:12,usd:-205.97,costYou:true},revengeSize:{n:5,closed:2,lost:2,usd:-156.04,costYou:false},'
        'revengeFast:{n:10,closed:6,lost:6,usd:-211.98,costYou:true},getEven:{n:10,closed:6,lost:3,usd:5.29,costYou:false},martingale:{n:5,closed:2,lost:2,usd:-161.25,costYou:false},'
        'tiltSessionDeep:{n:6,closed:2,lost:1,usd:-48.61,costYou:false},longSession:{n:0,closed:0,lost:0,usd:0},overtradeDay:{n:0,closed:0,lost:0,usd:0},hotHand:{n:0,closed:0,lost:0,usd:0}},'
        'personal:{chase:{beat:0.7799,n:209},revengeFast:{beat:0.5,n:30}},trades:214,updated:Date.now()-180000};'
        'const st={wallet:"",guards:{}};window.chrome={runtime:{id:"preview",sendMessage:async(m)=>(m&&m.type&&m.type.startsWith("TEST")?{ok:true}:m&&m.type==="PROFILE"?PROFILE:m&&m.type==="LOG"&&window.LOG_FIXTURE?window.LOG_FIXTURE:{error:"preview"})},'
        'storage:{local:{get:async(k)=>{const o={};for(const x of [].concat(k))o[x]=st[x];return o;},set:async(o)=>Object.assign(st,o),remove:async(k)=>{delete st[k];}}}};})()</script>\n')
DRIVE = ('<script>addEventListener("load",()=>setTimeout(()=>{const q=new URLSearchParams(location.search),$=(s)=>document.querySelector(s);'
         'if(q.get("src"))$(`#source [data-src="${q.get("src")}"]`)?.click();'
         'if(q.get("at")){const s=$("#scrub");s.value=q.get("at");s.dispatchEvent(new Event("input"));}'
         'if(q.get("view"))$(`[data-view="${q.get("view")}"]`)?.click();},300));</script>\n')

# a made-up log for the preview only (shapes match buildLog in background.js); not real results
LOG_FIX = ('<script>(()=>{const H=3600000,n=Date.now(),L={chase:"Adding to a winner",revengeFast:"Jumping straight back in",getEven:"Trying to win it back",longSession:"Marathon session",overtradeDay:"Overtrading",tiltSessionDeep:"Trading deep in the red",revengeSize:"Sizing up after a loss",martingale:"Doubling down on a losing streak",hotHand:"Hot hand"};'
  'const rows=['
  '{ts:n-20*60000,kind:"card",symbol:"WIF",mint:"m1",rel:1.42,price:1,items:[{id:"chase",mode:"block",level:"amber"}],decision:"cancel",usual:48,cf:{rNow:-0.03}},'
  '{ts:n-5*H,kind:"notice",symbol:"POPCAT",items:[{id:"longSession",mode:"notify"}],decision:"notice",buy:{usd:52,r:-0.18,pnl:-9.36,open:true}},'
  '{ts:n-27*H,kind:"card",symbol:"BONKE",mint:"m2",rel:2.31,price:1,items:[{id:"chase",mode:"block",level:"red"},{id:"overtradeDay",mode:"notify"}],decision:"cancel",usual:48,cf:{r1h:-0.12,r24h:-0.41,rNow:-0.47,final:true}},'
  '{ts:n-31*H,kind:"card",symbol:"MOODENG",rel:1.27,price:1,items:[{id:"chase",mode:"block",level:"amber"}],decision:"proceed",reason:"Volume is exploding, this one is different",buy:{usd:120,r:-0.36,pnl:-43.2,open:false}},'
  '{ts:n-50*H,kind:"card",symbol:"GIGA",mint:"m3",price:1,items:[{id:"revengeFast",mode:"block"}],decision:"cancel",usual:48,cf:{r1h:0.08,r24h:0.22,rNow:0.15,final:true}},'
  '{ts:n-74*H,kind:"after",symbol:"PNUT",items:[{id:"revengeSize",mode:"notify"}],decision:"landed",buy:{usd:150,r:-0.22,pnl:-33,open:false}}];'
  # older filler rows so the pager shows (preview only)
  'const S=["JUP","RAY","ORCA","MEW","SC","FWOG"];for(let i=0;i<150;i++){const t=n-(80+i*9)*H,c=i%3===0;rows.push(c?{ts:t,kind:"card",symbol:S[i%6],mint:"x"+i,rel:1.2+(i%5)/10,price:1,items:[{id:"chase",mode:"block",level:"amber"}],decision:"cancel",usual:48,cf:{r1h:-0.02,r24h:(i%4-2)/10,final:true}}:{ts:t,kind:"notice",symbol:S[i%6],items:[{id:"overtradeDay",mode:"notify"}],decision:"notice",buy:{usd:40+i%30,r:(i%5-3)/10,pnl:(i%5-3)*4,open:false}});}'
  'window.LOG_FIXTURE={wallet:true,usual:48,installedAt:n-60*24*H,rows,labels:L,'
  'summary:{n:6,cards:4,notices:2,cancel:{n:3,known:2,down:1,up:1,medR24:-0.095,usd:-9.12},proceed:{n:1,found:1,lost:1,pnl:-43.2},notice:{n:2,found:2,lost:2,pnl:-42.36}},'
  'before:[{ts:n-40*24*H,symbol:"FWOG",usd:210,rel:1.85,r:-0.71,pnl:-149.1},{ts:n-22*24*H,symbol:"MEW",usd:95,rel:1.32,r:-0.58,pnl:-55.1},{ts:n-12*24*H,symbol:"SC",usd:60,rel:2.4,r:-0.62,pnl:-37.2}],'
  'profile:{chase:{closed:21,lost:12,usd:-205.97,costYou:true},revengeFast:{closed:6,lost:6,usd:-211.98,costYou:true},getEven:{closed:6,lost:3,usd:5.29},martingale:{closed:2,lost:2,usd:-161.25},tiltSessionDeep:{closed:2,lost:1,usd:-48.61},longSession:{closed:0}}};})()</script>\n')

def page(name, extra='', pre=''):
    s = open(os.path.join(EXT, 'ui', name)).read()
    s = re.sub(r'(src|href)="(?!\.\./|https?:|#|data:)([^"]+\.(?:js|css))"', lambda m: f'{m.group(1)}="../ui/{m.group(2)}"', s)
    i = s.index('<script')
    s = s[:i] + STUB + pre + s[i:]
    s = s.replace('</body>', extra + '</body>')
    out = os.path.join(EXT, 'test', name.replace('.html', '-preview.html'))
    open(out, 'w').write(f'<!-- generated from ui/{name} by tools/make_previews.py -->\n' + s)
    print('wrote', os.path.relpath(out))

page('options.html')
page('replay.html', DRIVE)
page('log.html', pre=LOG_FIX)

# the popup: its own stub (test/popup-stub.js) instead of the shared one, loaded right before popup.js
pp = open(os.path.join(EXT, 'ui', 'popup.html')).read()
pp = re.sub(r'(src|href)="(?!\.\./|https?:|#|data:)([^"]+\.(?:js|css))"', lambda m: f'{m.group(1)}="../ui/{m.group(2)}"', pp)
pp = pp.replace('<script src="../ui/popup.js"></script>', '<script src="../ui/stats.js"></script><script src="popup-stub.js"></script><script src="../ui/popup.js"></script>')
open(os.path.join(EXT, 'test', 'popup-preview.html'), 'w').write('<!-- generated from ui/popup.html by tools/make_previews.py -->\n' + pp)
print('wrote test/popup-preview.html')
