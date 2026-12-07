// Screenshots store/frame.html shots with headless Chrome over the DevTools protocol, waiting in real time so the
// warning card (an async flow through the fake wallet) has opened. usage: node store/shoot.js <base-url> <out-dir>
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [base, out] = process.argv.slice(2);
// the first two are the real card and notice on a made-up trading screen (extension/test/trade-screen.html)
const SHOTS = [['1-stop', '/extension/test/trade-screen.html?w=miss&chase=block', 1280, 800], ['2-notice', '/extension/test/trade-screen.html?w=miss&chase=notify', 1280, 800],
  ['3-replay', 'replay', 1280, 800], ['4-your-game', 'game', 1280, 800], ['5-log', 'log', 1280, 800],
  ['promo-small', 'small', 440, 280], ['promo-marquee', 'marquee', 1400, 560]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sophr-shots-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', '--lang=en-US', '--accept-lang=en-US', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } });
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
  await send('Page.enable');
  for (const [name, shot, w, h] of SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    const direct = shot.startsWith('/');
    await send('Page.navigate', { url: direct ? base + shot : `${base}/store/frame.html?shot=${shot}` });
    if (direct) { await sleep(1500); await send('Runtime.evaluate', { expression: "document.getElementById('wsAddon').click()" }); }
    await sleep(direct ? 3000 : 2500);
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(r.result.data, 'base64'));
    console.log(path.join(out, name + '.png'));
  }
  ws.close();
  const gone = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await gone;
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* temp profile; the OS cleans it up */ }
})().catch((e) => { console.error(e.message); process.exit(1); });
