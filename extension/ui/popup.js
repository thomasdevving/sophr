(async () => {
  const $ = (id) => document.getElementById(id);
  const s = await chrome.runtime.sendMessage({ type: 'STATE' });
  const ready = s.wallet && s.hasKey;
  $('status').textContent = ready ? 'Guarding' : 'Setup needed';
  $('status').className = 'status ' + (ready ? 'on' : 'off');
  $('wallet').textContent = s.wallet ? s.wallet.slice(0, 6) + '…' + s.wallet.slice(-6) : (s.hasKey ? 'Connect a wallet on any Solana dApp, or add it in Settings.' : 'Add your Coingecko API key in Settings.');
  if (s.alerts.length) {
    $('alerts').innerHTML = '';
    for (const a of s.alerts) {
      const li = document.createElement('li');
      const when = new Date(a.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const what = a.decision === 'cancel' ? 'cancelled' : a.decision === 'proceed' ? 'overrode' : 'bought';
      li.innerHTML = `<span class="dot ${a.level === 'red' ? 'red' : ''}"></span><span></span><span class="r"></span>`;
      li.children[1].textContent = `${a.symbol || '?'} · ${what} · ${when}`;
      li.children[2].textContent = '+' + Math.round((a.rel - 1) * 100) + '%';
      $('alerts').appendChild(li);
    }
  }
  if (s.overrides.n) {
    $('ovBlock').hidden = false;
    const o = s.overrides;
    $('ov').textContent = o.closed ? `${o.n} overrides · ${o.lost} of ${o.closed} closed ones lost (${o.pnl < 0 ? '−' : '+'}$${Math.abs(o.pnl).toFixed(2)})` : `${o.n} overrides · none closed yet`;
  }
  const st = s.stats;
  $('fact').textContent = `In a holdout of ${st.walletsEvaluated} wallets, buys that add to a winner returned a median ${Math.round(st.pyramidMedianR * 100)}% vs ${Math.round(st.otherMedianR * 100)}% for other buys.`;
  $('replay').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('ui/replay.html') });
  $('settings').onclick = () => chrome.runtime.openOptionsPage();
})();
