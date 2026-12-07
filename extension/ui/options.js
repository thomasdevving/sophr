(async () => {
  const $ = (id) => document.getElementById(id);
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const M = window.SophrMind, HB = window.SOPHR_HABITS, G = window.SophrGuards;
  const s = await chrome.storage.local.get(['cgKey', 'cgKeyError', 'wallet', 'autoWallet', 'watch', 'axiomGuard']);
  const msg = (id, text, cls = '') => { $(id).textContent = text; $(id).className = 'msg ' + cls; };

  // ---------- what Sophr does, per signal
  const pct = (x) => Math.round(x * 100) + '%';
  function hint(sig) {
    const r = HB && HB.signals[sig.id], b = r && r.holdout;
    const res = b ? `Blocking it helped ${pct(b.beat)} of ${b.touched} tested wallets` : '';
    if (sig.blocked) return `${res}. Blocked by default.`;
    const when = sig.presign ? '' : ' Seen after the buy lands, since Sophr needs its size.';
    return `${res}, below the 60% bar, so a notice by default.${when}`;
  }
  async function renderGuards() {
    const g = await G.load(), list = $('guards');
    list.innerHTML = '';
    for (const sig of M.SIGNALS) {
      const li = document.createElement('li');
      li.className = 'guard ' + sig.group;
      li.innerHTML = '<i class="gdot"></i><span class="gtxt"><b></b><span class="muted"></span><span class="faint gh"></span></span>';
      li.querySelector('b').textContent = sig.label;
      li.querySelector('.muted').textContent = sig.note;
      li.querySelector('.gh').textContent = hint(sig);
      li.appendChild(G.control(sig, g[sig.id], (m) => msg('guardMsg', `${sig.label}: ${G.LABEL[m].toLowerCase()}. Saved.`, 'ok')));
      li.dataset.sig = sig.id;
      list.appendChild(li);
    }
    showProfile();
  }
  // your own record per signal, from the wallet's cached history (the background worker computes it)
  const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
  let todo = [], sugg = [], gen = 0;   // suggestions; gen drops answers from an older render
  async function showProfile() {
    const my = ++gen;
    $('useSugg').hidden = true; todo = []; sugg = [];
    let r = null;
    try { r = await chrome.runtime.sendMessage({ type: 'PROFILE' }); } catch (e) { /* no wallet or offline */ }
    if (my !== gen || !r || !r.profile) return;
    for (const sig of M.SIGNALS) {
      const p = r.profile[sig.id], row = document.querySelector(`.guard[data-sig="${sig.id}"] .gtxt`);
      if (!p || !row) continue;
      const el = document.createElement('span');
      el.className = 'gmine';
      el.textContent = p.closed ? `Your history: ${p.lost} of ${p.closed} closed buys like this lost, ${usd(p.usd)} in total.` : 'Your history: no closed buys like this yet.';
      const P = r.personal && r.personal[sig.id];
      if (p.costYou) {
        const tag = document.createElement('i'); tag.textContent = 'Cost you'; el.prepend(tag, ' ');
        if (P) el.append(` For wallets with a history like this, blocking it afterwards helped ${pct(P.beat)} of ${P.n}${P.beat < 0.6 ? ', below the 60% bar' : ''}.`);
      }
      // calm chase history: tested as a reason to default to Notice and it missed the bar (research/results/calm_chase.md),
      // so the default stays Block; the result is shown so the user can decide
      if (sig.id === 'chase' && p.calm && !p.costYou && HB && HB.calm)
        el.append(` Chasing has not cost you so far. For wallets like that, blocking it afterwards helped ${pct(HB.calm.beat)} of ${HB.calm.n} new wallets. Notice is your call.`);
      row.appendChild(el);
    }
    const g = await G.load();
    for (const sig of M.SIGNALS) {
      const sg = G.suggest(sig, r.profile[sig.id], r.personal && r.personal[sig.id]), li = document.querySelector(`.guard[data-sig="${sig.id}"]`);
      if (!sg || !li) continue;
      const btn = li.querySelector(`.mode button[data-mode="${sg.mode}"]`);
      if (btn) btn.classList.add('sug');
      const el = document.createElement('span');
      el.className = 'gsug';
      el.innerHTML = '<b></b><span></span>';
      el.querySelector('b').textContent = `Suggested: ${G.LABEL[sg.mode]}`;
      el.querySelector('span').textContent = (g[sig.id] === sg.mode ? ' · already set. ' : ' · ') + sg.why[0].toUpperCase() + sg.why.slice(1) + '.';
      li.querySelector('.gtxt').appendChild(el);
      sugg.push([sig, sg.mode]);
      if (g[sig.id] !== sg.mode) todo.push([sig, sg.mode]);
    }
    $('useSugg').hidden = !todo.length;
    $('useSugg').textContent = `Use suggestions (${todo.length})`;
  }
  await renderGuards();
  $('useSugg').onclick = async () => {
    const g = await G.load();   // what is set now, after any change by hand
    const go = sugg.filter(([sig, m]) => g[sig.id] !== m), n = go.length;
    for (const [sig, m] of go) await G.save(sig.id, m);
    await renderGuards();
    msg('guardMsg', `Applied ${n} suggestion${n === 1 ? '' : 's'}. Change any of them whenever you like.`, 'ok');
  };
  $('resetGuards').onclick = async () => { await G.reset(); await renderGuards(); msg('guardMsg', 'Back to the defaults.', 'ok'); };

  // ---------- wallet and platforms
  $('wallet').value = s.wallet || '';
  $('autoWallet').checked = s.autoWallet !== false;
  $('watch').checked = s.watch !== false;
  $('axiomGuard').checked = s.axiomGuard !== false;
  $('saveWallet').onclick = async () => {
    const w = $('wallet').value.trim();
    if (w && !B58.test(w)) return msg('walletMsg', 'That does not look like a Solana address.', 'err');
    await chrome.storage.local.set({ wallet: w || null, watchSince: Date.now() });
    msg('walletMsg', w ? 'Saved. The watcher starts from now.' : 'Cleared.', 'ok');
    await renderGuards();   // history and suggestions for this wallet
  };
  for (const id of ['autoWallet', 'watch', 'axiomGuard']) $(id).onchange = () => chrome.storage.local.set({ [id]: $(id).checked });

  // ---------- optional own key
  const keySet = (on) => {
    $('keyState').textContent = on ? 'Own key' : 'Not needed';
    $('keyState').className = 'tag ok';
    $('key').placeholder = on ? 'Saved (hidden). Paste a new key to replace it.' : 'CG-…';
    $('clearKey').hidden = !on;
  };
  keySet(!!s.cgKey);
  if (s.cgKey && s.cgKeyError) { msg('keyMsg', s.cgKeyError, 'err'); $('keyState').textContent = 'Key refused'; $('keyState').className = 'tag red'; }
  $('saveKey').onclick = async () => {
    const k = $('key').value.trim();
    if (!k) return msg('keyMsg', 'Paste a key first.', 'err');
    await chrome.storage.local.set({ cgKey: k }); await chrome.storage.local.remove('cgKeyError'); $('key').value = ''; keySet(true);
    msg('keyMsg', 'Saved. Sophr now uses your key.', 'ok');
  };
  $('clearKey').onclick = async () => { await chrome.storage.local.remove(['cgKey', 'cgKeyError']); keySet(false); msg('keyMsg', 'Removed. Sophr uses its own server again.', 'ok'); };
  $('testKey').onclick = async () => {
    msg('keyMsg', 'Testing…');
    const own = !!(await chrome.storage.local.get('cgKey')).cgKey;
    const r = await chrome.runtime.sendMessage({ type: own ? 'TEST_KEY' : 'TEST_PROXY' });
    r && r.ok ? msg('keyMsg', own ? 'Your key works.' : 'The Sophr server works.', 'ok') : msg('keyMsg', (r && r.error) || 'Failed.', 'err');
  };
})();
