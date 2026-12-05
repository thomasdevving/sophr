"""Build test/options-preview.html and test/replay-preview.html from the real extension pages, with a
chrome.storage stub, so they can be opened from a plain web server (and screenshotted for the site).
replay-preview takes ?src=win|miss, ?at=0..1000 (scrub position) and ?view=replay|mind|evidence.
usage: python3 extension/tools/make_previews.py"""
import os, re
EXT = os.path.join(os.path.dirname(__file__), '..')
STUB = ('<script>(()=>{const st={wallet:"",guards:{}};window.chrome={runtime:{id:"preview",sendMessage:async(m)=>(m&&m.type&&m.type.startsWith("TEST")?{ok:true}:{error:"preview"})},'
        'storage:{local:{get:async(k)=>{const o={};for(const x of [].concat(k))o[x]=st[x];return o;},set:async(o)=>Object.assign(st,o),remove:async(k)=>{delete st[k];}}}};})()</script>\n')
DRIVE = ('<script>addEventListener("load",()=>setTimeout(()=>{const q=new URLSearchParams(location.search),$=(s)=>document.querySelector(s);'
         'if(q.get("src"))$(`#source [data-src="${q.get("src")}"]`)?.click();'
         'if(q.get("at")){const s=$("#scrub");s.value=q.get("at");s.dispatchEvent(new Event("input"));}'
         'if(q.get("view"))$(`[data-view="${q.get("view")}"]`)?.click();},300));</script>\n')

def page(name, extra=''):
    s = open(os.path.join(EXT, 'ui', name)).read()
    s = re.sub(r'(src|href)="(?!\.\./|https?:|#|data:)([^"]+\.(?:js|css))"', lambda m: f'{m.group(1)}="../ui/{m.group(2)}"', s)
    i = s.index('<script')
    s = s[:i] + STUB + s[i:]
    s = s.replace('</body>', extra + '</body>')
    out = os.path.join(EXT, 'test', name.replace('.html', '-preview.html'))
    open(out, 'w').write(f'<!-- generated from ui/{name} by tools/make_previews.py -->\n' + s)
    print('wrote', os.path.relpath(out))

page('options.html')
page('replay.html', DRIVE)
