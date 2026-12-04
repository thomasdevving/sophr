(async () => {
  const $ = (id) => document.getElementById(id);
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const s = await chrome.storage.local.get(['cgKey', 'wallet', 'autoWallet', 'watch', 'axiomGuard']);
  const keySet = (on) => { $('keyState').textContent = on ? 'Saved' : 'Not set'; $('keyState').className = 'chip ' + (on ? 'ok' : 'ghost'); if (on) $('key').placeholder = 'Saved (hidden). Paste a new key to replace it.'; };
  keySet(!!s.cgKey);
  $('wallet').value = s.wallet || '';
  $('autoWallet').checked = s.autoWallet !== false;
  $('watch').checked = s.watch !== false;
  $('axiomGuard').checked = s.axiomGuard !== false;
  const msg = (id, text, cls = '') => { $(id).textContent = text; $(id).className = 'msg ' + cls; };
  $('saveKey').onclick = async () => {
    const k = $('key').value.trim();
    if (!k) return msg('keyMsg', 'Paste a key first.', 'err');
    await chrome.storage.local.set({ cgKey: k }); $('key').value = ''; keySet(true);
    msg('keyMsg', 'Saved.', 'ok');
  };
  $('testKey').onclick = async () => {
    msg('keyMsg', 'Testing…');
    const r = await chrome.runtime.sendMessage({ type: 'TEST_KEY' });
    r && r.ok ? msg('keyMsg', 'Key works.', 'ok') : msg('keyMsg', (r && r.error) || 'Failed.', 'err');
  };
  $('saveWallet').onclick = async () => {
    const w = $('wallet').value.trim();
    if (w && !B58.test(w)) return msg('walletMsg', 'That does not look like a Solana address.', 'err');
    await chrome.storage.local.set({ wallet: w || null, watchSince: Date.now() });
    msg('walletMsg', w ? 'Saved. The watcher starts from now.' : 'Cleared.', 'ok');
  };
  for (const id of ['autoWallet', 'watch', 'axiomGuard']) $(id).onchange = () => chrome.storage.local.set({ [id]: $(id).checked });
})();
