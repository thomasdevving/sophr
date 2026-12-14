(async () => {
  const $ = (id) => document.getElementById(id);
  // embedded: shown as Sophr's floating panel on a web page (see content.js) rather than as Chrome's popup
  const embed = new URLSearchParams(location.search).has('embed') && window.parent !== window;
  const done = () => (embed ? parent.postMessage({ sophrPanel: 'close' }, '*') : window.close());
  if (embed) {
    document.documentElement.classList.add('embed');
    const tell = () => parent.postMessage({ sophrPanel: 'size', h: document.documentElement.scrollHeight }, '*');
    new ResizeObserver(tell).observe(document.body); tell();
    addEventListener('keydown', (e) => { if (e.key === 'Escape') done(); });
  }
  // the window this popup belongs to, looked up now: the side panel has to open straight from the click
  const win = chrome.sidePanel && chrome.windows ? chrome.windows.getCurrent().catch(() => null) : Promise.resolve(null);
  let winId = null; win.then((w) => { winId = w && w.id; });
  const s = await chrome.runtime.sendMessage({ type: 'STATE' });
  const ready = !!s.wallet;
  $('statusTxt').textContent = ready ? 'Guarding' : 'Setup needed';
  $('status').className = 'tag ' + (ready ? 'ok' : 'off');
  if (s.wallet) { $('wallet').textContent = s.wallet.slice(0, 6) + '…' + s.wallet.slice(-6); $('wallet').className = 'addr'; }
  else { $('wallet').textContent = 'Connect a wallet on any Solana dApp, or add it in Settings.'; $('wallet').className = 'hint'; }
  // what Sophr knows about this wallet: how many trades it read, and how fresh they are
  if (s.wallet) {
    const k = $('known'); k.hidden = false;
    if (!s.hist) k.textContent = 'Reading your last 90 days of trades…';
    else {
      const min = Math.max(0, Math.round((Date.now() - s.hist.updated) / 60000));
      const ago = min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
      k.textContent = `${s.hist.trades} trades read from the last 90 days · updated ${ago}`;
    }
  }

  if (s.alerts.length) {
    $('alerts').innerHTML = '';
    for (const a of s.alerts) {
      const li = document.createElement('li');
      const when = new Date(a.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const what = a.decision === 'cancel' ? 'Cancelled' : a.decision === 'proceed' ? 'Overrode' : 'Bought';
      const red = a.level === 'red';
      li.innerHTML = `<span class="dot ${red ? 'red' : ''}"></span><span class="what"><span class="sym"></span><span class="meta"></span></span><span class="r num ${red ? 'red' : ''}"></span>`;
      const sig = a.signal && a.signal !== 'chase';
      li.querySelector('.sym').textContent = sig ? (a.label || 'Your rule') : (a.symbol || '?');
      li.querySelector('.meta').textContent = `${what} · ${when}`;
      li.querySelector('.r').textContent = sig ? '' : '+' + Math.round((a.rel - 1) * 100) + '%';
      $('alerts').appendChild(li);
    }
  }
  if (s.overrides.n) {
    const o = s.overrides;
    $('ov').textContent = o.closed ? `Overrides: ${o.lost}/${o.closed} lost` : `${o.n} overrides, none closed`;
  }

  const st = s.stats, p = st.pyramidMedianR, q = st.otherMedianR, m = Math.max(Math.abs(p), Math.abs(q)) || 1;
  $('factN').textContent = st.walletsEvaluated;
  $('valP').textContent = (p < 0 ? '−' : '+') + Math.abs(Math.round(p * 100)) + '%';
  $('valO').textContent = (q < 0 ? '−' : '+') + Math.abs(Math.round(q * 100)) + '%';
  requestAnimationFrame(() => { $('barP').style.transform = `scaleX(${(Math.abs(p) / m).toFixed(4)})`;
  $('barO').style.transform = `scaleX(${(Math.abs(q) / m).toFixed(4)})`; });

  $('replay').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('ui/replay.html') }); done(); };
  // the log and settings open in Chrome's side panel, next to the page you are on; where there is none, in a tab.
  // setOptions and open go out in the same click, so the click still counts as the user's gesture for open().
  const inTab = (page) => { (page === 'ui/options.html' ? chrome.runtime.openOptionsPage() : chrome.tabs.create({ url: chrome.runtime.getURL(page) })); done(); };
  const openPanel = (page) => {
    if (!chrome.sidePanel || winId == null) return inTab(page);
    chrome.sidePanel.setOptions({ path: page, enabled: true }).catch(() => {});
    chrome.sidePanel.open({ windowId: winId }).then(done, () => inTab(page));
  };
  $('log').onclick = () => openPanel('ui/log.html');
  $('settings').onclick = $('settings2').onclick = () => openPanel('ui/options.html');
  if (chrome.sidePanel) { $('settings').title = $('settings2').title = $('log').title = 'Opens next to the page'; }
})();
