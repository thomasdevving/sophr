// Renders site/film.html to PNG frames with headless Chrome over the DevTools protocol, one exact frame per seek.
// usage: node store/film.js <base-url> <out-dir> [fps=30] [width=1920] [--at=t1,t2,...] [--page=store/promo.html --h=1080]
// (--at writes only those stills; --page renders another page with the same __seek/__dur API, at width x h)
// Then: ffmpeg -framerate 30 -i <out-dir>/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 store/sophr-film.mp4
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith('--')), pos = args.filter((a) => !a.startsWith('--'));
const [base, out, fps = 30, W = 1920] = pos;
const at = (flags.find((f) => f.startsWith('--at=')) || '').slice(5).split(',').filter(Boolean).map(Number);
const flag = (k) => (flags.find((f) => f.startsWith(`--${k}=`)) || '').slice(k.length + 3);
const H = +flag('h') || Math.round(W * 9 / 16);
const PAGE = flag('page') ? `${flag('page')}?export` : `site/film.html?w=${W}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sophr-film-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', '--lang=en-US', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]); });
    setTimeout(() => reject(new Error('Chrome did not start')), 15000);
  });
  const port = new URL(wsUrl).port;
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0; const waiting = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result.value;
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: +W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/${PAGE}` });
  await sleep(1500);
  await evaluate('document.fonts.ready.then(() => true)');
  const dur = await evaluate('window.__dur');
  const times = at.length ? at : Array.from({ length: Math.round(dur * fps) }, (_, i) => i / fps);
  for (let i = 0; i < times.length; i++) {
    await evaluate(`window.__seek(${times[i]}); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: +W, height: H, scale: 1 } });
    const name = at.length ? `t${times[i].toFixed(2)}.png` : `f${String(i).padStart(4, '0')}.png`;
    fs.writeFileSync(path.join(out, name), Buffer.from(r.result.data, 'base64'));
    if (!at.length && i % 90 === 0) console.log(`${i}/${times.length}`);
  }
  ws.close();
  const gone = new Promise((r) => chrome.once('exit', r));
  chrome.kill(); await gone;
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* temp profile */ }
})().catch((e) => { console.error(e.message); process.exit(1); });
