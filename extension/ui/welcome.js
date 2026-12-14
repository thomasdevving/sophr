/* Welcome tour: one step at a time, each with a small thing to try. Nothing here touches the real settings;
   the habit switches are a demo, and the last step hands over to the settings page. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const steps = [...document.querySelectorAll('.step')];
  const N = steps.length;
  let cur = 0;

  // dots
  const dots = steps.map((_, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'tab'); b.setAttribute('aria-label', `Step ${i + 1} of ${N}`);
    b.onclick = () => go(i); $('dots').appendChild(b); return b;
  });

  const enter = { 2: resetConnect, 3: resetSwap };
  function go(i) {
    i = Math.max(0, Math.min(N - 1, i));
    steps.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.toggle('past', k < i); s.setAttribute('aria-hidden', k === i ? 'false' : 'true'); s.inert = k !== i; });
    dots.forEach((d, k) => d.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    cur = i;
    $('count').textContent = `${i + 1} / ${N}`;
    $('back').disabled = i === 0;
    $('next').textContent = i === N - 1 ? 'Open settings' : 'Next';
    $('skip').hidden = i === N - 1;
    if (enter[i]) enter[i]();
    if (i === 4 && window.SophrTabs) requestAnimationFrame(window.SophrTabs.refresh);
  }
  const next = () => (cur === N - 1 ? (location.href = 'options.html') : go(cur + 1));
  $('next').onclick = next;
  $('back').onclick = () => go(cur - 1);
  document.querySelectorAll('[data-go="next"]').forEach((b) => (b.onclick = next));
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft') go(cur - 1);
  });

  // 1. pin
  $('pin').onclick = () => {
    const on = $('pin').getAttribute('aria-pressed') !== 'true';
    $('pin').setAttribute('aria-pressed', String(on));
    $('pin').closest('.chrome').classList.toggle('isPinned', on);
    $('pinMsg').textContent = on ? 'Pinned. Sophr now sits next to the address bar.' : '';
  };

  // 2. connect
  let tm = [];
  const later = (f, ms) => tm.push(setTimeout(f, ms));
  function resetConnect() {
    tm.forEach(clearTimeout); tm = [];
    document.querySelectorAll('.crow').forEach((r) => r.classList.remove('on'));
    $('readBar').style.width = '0'; $('tradesN').textContent = '0 trades';
    $('connect').disabled = false; $('connect').textContent = 'Connect';
    $('connStatus').closest('.conn').classList.remove('ready'); $('connTxt').textContent = 'Setup needed';
  }
  $('connect').onclick = () => {
    const rows = document.querySelectorAll('.crow');
    $('connect').disabled = true; $('connect').textContent = 'Connected';
    rows[0].classList.add('on');
    later(() => { rows[1].classList.add('on'); $('readBar').style.width = '100%'; countUp($('tradesN'), 214, 1500, ' trades'); }, 350);
    later(() => { rows[2].classList.add('on'); $('connStatus').closest('.conn').classList.add('ready'); $('connTxt').textContent = 'Guarding'; }, 2000);
  };
  function countUp(el, to, ms, suf) {
    const t0 = performance.now();
    const tick = (t) => { const p = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))) + suf; if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  // 3. swap and card
  function resetSwap() {
    $('card').hidden = true; $('result').hidden = true; $('why').hidden = true;
    $('reason').value = ''; $('confirm').disabled = true;
    $('swapP').classList.remove('dim'); $('swap').disabled = false;
  }
  $('swap').onclick = () => { $('swap').disabled = true; $('swapP').classList.add('dim'); $('card').hidden = false; $('cancel').focus(); };
  const finish = (txt) => { $('card').hidden = true; $('resultTxt').textContent = txt; $('result').hidden = false; };
  $('cancel').onclick = () => finish('Cancelled. Your wallet never opened, and the log will show what BONKE did next.');
  $('anyway').onclick = () => { $('why').hidden = false; $('reason').focus(); };
  $('reason').oninput = () => { $('confirm').disabled = $('reason').value.trim().length < 3; };
  $('confirm').onclick = () => finish('Your call. Your wallet opens as normal, and the log keeps your reason next to how it went.');
  $('again').onclick = resetSwap;

  // 4. habits (demo only, from the same list the settings use)
  const M = window.SophrMind;
  const LABEL = { off: 'Off', notify: 'Notice', block: 'Block' };
  const COLOR = { off: 'rgba(255,255,255,.18)', notify: 'var(--amber)', block: 'var(--red)' };
  const SAY = {
    off: (l) => `${l}: off. Sophr stays quiet about this one.`,
    notify: (l) => `${l}: a note appears while the buy goes through.`,
    block: (l) => `${l}: a card shows before your wallet opens.`,
  };
  if (M) {
    const pick = ['chase', 'revengeFast', 'getEven', 'tiltSessionDeep', 'overtradeDay'];
    for (const id of pick) {
      const s = M.SIGNALS.find((x) => x.id === id); if (!s) continue;
      const li = document.createElement('li'); li.className = 'hab';
      const dot = document.createElement('i');
      const txt = document.createElement('div');
      txt.innerHTML = '<b></b><small></small>';
      txt.querySelector('b').textContent = s.label;
      txt.querySelector('small').textContent = s.tmpl.replace('{v}', M.threshold(id));
      const seg = document.createElement('div'); seg.className = 'seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', s.label);
      const set = (m) => { seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === m))); dot.style.background = COLOR[m]; };
      for (const m of M.modesOf(s)) {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.m = m; b.textContent = LABEL[m];
        b.onclick = () => { set(m); $('modeMsg').textContent = SAY[m](s.label); };
        seg.appendChild(b);
      }
      set(M.GUARD_DEFAULTS[id]);
      li.append(dot, txt, seg); $('habs').appendChild(li);
    }
  }

  go(0);
})();
