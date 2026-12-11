(async () => {
  const $ = (id) => document.getElementById(id);
  const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const M = window.SophrMind, HB = window.SOPHR_HABITS, G = window.SophrGuards;
  const s = await chrome.storage.local.get(['wallet', 'autoWallet', 'watch', 'thresholds']);
  let thresholds = M.setThresholds(s.thresholds);   // starts at the recommended values (what the research tested)
  const msg = (id, text, cls = '') => { $(id).textContent = text; $(id).className = 'msg ' + cls; };

  // ---------- what Sophr does, per signal. Each row: name and tags, then what the habit is and your record;
  // the research and the reasoning behind a suggestion sit behind "Why?"
  const pct = (x) => Math.round(x * 100) + '%';
  function hint(sig) {
    const r = HB && HB.signals[sig.id], b = r && r.holdout;
    const res = b ? `Blocking it helped ${pct(b.beat)} of ${b.touched} tested wallets` : '';
    if (sig.blocked) return `${res}. Blocked by default.`;
    const when = sig.presign ? '' : ' Sophr sees it after the buy lands, since it needs the buy\'s size, so it can only be a notice.';
    return `${res}, below the 60% bar, so a notice by default.${when}`;
  }
  // the threshold sits in the sentence as a small number field; it starts at the recommended value
  const val = (id, x) => `${x}${M.KNOBS[id].unit}`;
  function noteWithKnob(el, sig) {
    const K = M.KNOBS[sig.id], [a, b] = sig.tmpl.split('{v}');
    el.textContent = '';
    if (!K || b === undefined) { el.textContent = sig.note; return; }
    const inp = document.createElement('input');
    // a text field, so a decimal comma (1,5) works as well as a point, whatever the browser's language
    inp.type = 'text'; inp.inputMode = 'decimal'; inp.className = 'knob' + (a ? '' : ' lead'); inp.value = M.threshold(sig.id);
    inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('aria-label', `${sig.label}: threshold, recommended ${val(sig.id, K.def)}`);
    inp.style.width = (String(K.max).length + 2.6) + 'ch';
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') inp.blur();
      else if (e.key === 'Escape') { inp.value = M.threshold(sig.id); inp.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {   // arrows step like a number field
        e.preventDefault();
        const cur = parseFloat(inp.value.replace(',', '.')), n = (Number.isFinite(cur) ? cur : K.def) + (e.key === 'ArrowUp' ? K.step : -K.step);
        inp.value = Math.round(Math.min(K.max, Math.max(K.min, n)) * 100) / 100;
      }
    };
    inp.onchange = async () => {
      const t = inp.value.trim().replace(',', '.'), x = /^\d+(\.\d+)?$/.test(t) ? Math.round(+t * 100) / 100 : NaN;
      if (!(x >= K.min && x <= K.max)) { inp.value = M.threshold(sig.id); return msg('guardMsg', `${sig.label}: pick a value from ${val(sig.id, K.min)} to ${val(sig.id, K.max)}.`, 'err'); }
      await setKnob(sig, x);
    };
    el.append(a, inp, b);
    if (M.threshold(sig.id) !== K.def) {
      const r = document.createElement('button');
      r.type = 'button'; r.className = 'recBtn'; r.textContent = `Recommended: ${val(sig.id, K.def)}`;
      r.title = 'Back to the recommended value';
      r.onclick = () => setKnob(sig, K.def);
      el.append(' ', r);
    }
  }
  async function setKnob(sig, x) {
    const next = { ...thresholds, [sig.id]: x };
    thresholds = M.setThresholds(next);   // drops the value again when it equals the recommended one
    await chrome.storage.local.set({ thresholds });
    await renderGuards();
    msg('guardMsg', `${sig.label}: ${sig.note.charAt(0).toLowerCase() + sig.note.slice(1)}. Saved.`, 'ok');
  }
  const line = (cls, text) => { const p = document.createElement('p'); p.className = cls; p.textContent = text; return p; };
  async function renderGuards() {
    const g = await G.load(), list = $('guards');
    list.innerHTML = '';
    for (const sig of M.SIGNALS) {
      const li = document.createElement('li');
      li.className = 'guard ' + sig.group;
      li.dataset.sig = sig.id;
      li.innerHTML = '<i class="gdot"></i><div class="gtxt"><div class="gl1"><b></b><button type="button" class="whyBtn" aria-expanded="false">Why?</button></div><p class="gl2 muted gnote"></p><div class="gwhy" hidden></div></div>';
      li.querySelector('b').textContent = sig.label;
      noteWithKnob(li.querySelector('.gnote'), sig);
      const why = li.querySelector('.gwhy'), wb = li.querySelector('.whyBtn');
      why.id = 'why-' + sig.id; wb.setAttribute('aria-controls', why.id);
      wb.onclick = () => { const open = why.hidden; why.hidden = !open; wb.setAttribute('aria-expanded', String(open)); wb.textContent = open ? 'Hide' : 'Why?'; };
      why.appendChild(line('gh', hint(sig)));
      const K = M.KNOBS[sig.id];
      if (K && M.threshold(sig.id) !== K.def) why.appendChild(line('gh', `You set ${val(sig.id, M.threshold(sig.id))}; the research tested ${val(sig.id, K.def)}, so these numbers are for ${val(sig.id, K.def)}.`));
      li.appendChild(G.control(sig, g[sig.id], (m) => { msg('guardMsg', `${sig.label}: ${G.LABEL[m].toLowerCase()}. Saved.`, 'ok'); showProfile(); }));
      list.appendChild(li);
    }
    showProfile();
  }
  // your own record per signal, from the wallet's cached history (the background worker computes it)
  const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
  let todo = [], sugg = [], gen = 0;   // suggestions; gen drops answers from an older render
  async function showProfile() {
    const my = ++gen;
    $('useSugg').hidden = true; $('gsum').hidden = true; todo = []; sugg = [];
    let r = null;
    try { r = await chrome.runtime.sendMessage({ type: 'PROFILE' }); } catch (e) { /* no wallet or offline */ }
    if (my !== gen || !r || !r.profile) return;
    const g = await G.load();
    if (my !== gen) return;
    const costly = [];
    for (const sig of M.SIGNALS) {
      const li = document.querySelector(`.guard[data-sig="${sig.id}"]`);
      if (!li) continue;
      for (const x of li.querySelectorAll('.gme, .gtag, .gchip, .gwhy .mine')) x.remove();
      for (const b of li.querySelectorAll('.mode button.sug')) b.classList.remove('sug');
      const p = r.profile[sig.id], P = r.personal && r.personal[sig.id], why = li.querySelector('.gwhy');
      if (p) {
        const me = document.createElement('p');
        me.className = 'gme';
        me.textContent = p.closed ? `You: ${p.lost} of ${p.closed} lost, ${usd(p.usd)}` : 'You: no closed buys like this yet';
        li.querySelector('.gnote').after(me);
      }
      if (p && p.costYou) {
        costly.push(`${sig.label} (${usd(p.usd)})`);
        const tag = document.createElement('span'); tag.className = 'gtag'; tag.textContent = 'Cost you';
        li.querySelector('.whyBtn').before(tag);
        if (P) why.appendChild(line('mine', `For wallets with a history like this, blocking it afterwards helped ${pct(P.beat)} of ${P.n}${P.beat < 0.6 ? ', below the 60% bar' : ''}.`));
      }
      // calm chase history: tested as a reason to default to Notice and it missed the bar (research/results/calm_chase.md),
      // so the default stays Block; the result is shown so the user can decide
      if (sig.id === 'chase' && p && p.calm && !p.costYou && HB && HB.calm)
        why.appendChild(line('mine', `Chasing has not cost you so far. For wallets like that, blocking it afterwards helped ${pct(HB.calm.beat)} of ${HB.calm.n} new wallets. Notice is your call.`));
      const sg = G.suggest(sig, p, P);
      if (!sg) continue;
      sugg.push([sig, sg.mode]);
      why.appendChild(line('mine', `Suggested: ${G.LABEL[sg.mode]}, because ${sg.why}.`));
      if (g[sig.id] === sg.mode) continue;
      todo.push([sig, sg.mode]);
      const btn = li.querySelector(`.mode button[data-mode="${sg.mode}"]`);
      if (btn) btn.classList.add('sug');
      // a suggestion that differs from your setting shows as a chip; one click takes it
      const chip = document.createElement('button');
      chip.type = 'button'; chip.className = 'gchip'; chip.textContent = `Suggested: ${G.LABEL[sg.mode]}`;
      chip.title = `Set to ${G.LABEL[sg.mode]}`;
      chip.onclick = async () => { await G.save(sig.id, sg.mode); await renderGuards(); msg('guardMsg', `${sig.label}: ${G.LABEL[sg.mode].toLowerCase()}. Saved.`, 'ok'); };
      li.querySelector('.whyBtn').before(chip);
    }
    // "Cost you" is the tested rule (enough closed buys, clearly worse than your other buys, a net loss);
    // a habit can lose money without meeting it, and the summary says so instead of "nothing cost you"
    const lost = M.SIGNALS.filter((s) => { const p = r.profile[s.id]; return p && p.closed && p.usd < 0 && !p.costYou; }).map((s) => `${s.label} (${usd(r.profile[s.id].usd)})`);
    const base = Number.isFinite(r.trades) ? ` Based on ${r.trades} trades from the last 90 days.` : '';
    $('gsum').hidden = false;
    $('gsum').textContent = costly.length ? `Costing you money in the last 90 days: ${costly.join(', ')}.${base}`
      : lost.length ? `Lost money, but not clearly more than your other buys yet: ${lost.join(', ')}.${base}`
      : `None of your habits lost money in the last 90 days.${base}`;
    $('gsum').className = 'gsum' + (costly.length ? ' bad' : lost.length ? ' warn' : ' good');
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
  $('resetGuards').onclick = async () => {
    await G.reset(); thresholds = M.setThresholds({}); await chrome.storage.local.set({ thresholds });
    await renderGuards(); msg('guardMsg', 'Back to the recommended settings and values.', 'ok');
  };

  // ---------- wallet and platforms
  // a saved wallet is shown locked (grey, not editable) with Edit next to it; Edit opens it with Save and Cancel
  let savedWallet = s.wallet || '';
  function walletMode(editing) {
    const lock = !editing && !!savedWallet, inp = $('wallet');
    document.body.classList.toggle('hasWallet', lock);
    inp.readOnly = lock; inp.tabIndex = lock ? -1 : 0;
    inp.classList.toggle('locked', lock);
    $('saveWallet').hidden = lock; $('editWallet').hidden = !lock;
    $('cancelWallet').hidden = lock || !savedWallet;
  }
  $('wallet').value = savedWallet;
  walletMode(false);
  if (savedWallet) msg('walletMsg', s.watch === false ? 'Sophr checks your buys for this wallet.' : 'Sophr checks your buys for this wallet, and the watcher is on.', 'ok');
  $('editWallet').onclick = () => { walletMode(true); msg('walletMsg', ''); $('wallet').focus(); $('wallet').select(); };
  $('cancelWallet').onclick = () => { $('wallet').value = savedWallet; walletMode(false); msg('walletMsg', ''); };
  $('wallet').onkeydown = (e) => { if (e.key === 'Enter') $('saveWallet').click(); else if (e.key === 'Escape' && savedWallet) $('cancelWallet').click(); };
  // the wallet can also change from a dApp (Follow connected wallet): show that one
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !c.wallet || (c.wallet.newValue || '') === savedWallet || ($('wallet').readOnly === false && savedWallet)) return;
    savedWallet = c.wallet.newValue || ''; $('wallet').value = savedWallet; walletMode(false);
    if (savedWallet) { msg('walletMsg', 'Picked up from the wallet you connected.', 'ok'); renderGuards(); }
  });
  $('autoWallet').checked = s.autoWallet !== false;
  $('watch').checked = s.watch !== false;
  $('saveWallet').onclick = async () => {
    const w = $('wallet').value.trim();
    if (w && !B58.test(w)) return msg('walletMsg', 'That does not look like a Solana address.', 'err');
    savedWallet = w;
    await chrome.storage.local.set({ wallet: w || null, watchSince: Date.now() });
    walletMode(false);
    msg('walletMsg', w ? 'Saved. Sophr now checks your buys for this wallet; the watcher starts from now.' : 'Cleared. Connect a wallet on a dApp or paste one here.', 'ok');
    await renderGuards();   // history and suggestions for this wallet
  };
  for (const id of ['autoWallet', 'watch']) $(id).onchange = () => chrome.storage.local.set({ [id]: $(id).checked });
  $('introMore').onclick = () => {
    const open = $('introLong').classList.toggle('open');
    $('introMore').textContent = open ? 'Less' : 'More';
    $('introMore').setAttribute('aria-expanded', String(open));
  };
  const openTab = (path) => (chrome.tabs ? chrome.tabs.create({ url: chrome.runtime.getURL(path) }) : open(path));
  $('openLog').onclick = () => openTab('ui/log.html');
  $('openReplay').onclick = () => openTab('ui/replay.html');
  // in the side panel this page stays open while you trade: when the wallet's history is topped up, the
  // record per habit follows (not while a number is being typed)
  let later = 0;
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !savedWallet || !(c['hist:' + savedWallet] || c['histTo:' + savedWallet])) return;
    clearTimeout(later);
    later = setTimeout(() => { if (!(document.activeElement && document.activeElement.classList.contains('knob'))) showProfile(); }, 1500);
  });

})();
