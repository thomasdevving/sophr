/* Sophr landing page. Every figure comes from the extension's own files:
 * app/ui/stats.js (holdout results) and app/ui/demo-data.js replayed through app/src/core.js. */
(() => {
  'use strict';
  const C = window.SophrCore, S = window.SOPHR_STATS, DEMO = window.TILT_DEMO;
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const pct = (r, sign = true) => (r > 0 && sign ? '+' : r < 0 ? '−' : '') + Math.abs(r * 100).toFixed(0) + '%';
  const usd = (x, sign = false) => {
    const a = Math.abs(x), d = a < 100 ? 2 : 0;
    return (x < 0 ? '−' : sign && x > 0 ? '+' : '') + '$' + a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const set = (id, text) => { const e = $(id); if (e) e.textContent = text; };

  // ---------- research figures
  const beat = pct(S.beat, false), n = String(S.walletsEvaluated);
  set('beatHero', beat); set('nHero', n); set('tcBeat', beat); set('tcN', n); set('nEv', n);
  set('tcDose', pct(S.dose[S.dose.length - 1].r));
  set('cmpAv', pct(S.pyramidMedianR)); set('cmpBv', pct(S.otherMedianR));
  set('popA', pct(S.pyramidMedianR)); set('popB', pct(S.otherMedianR));
  set('kBeat', beat);
  set('kDD', `$${Math.round(S.ddActual)} → $${Math.round(S.ddTilt)}`);
  set('kDelta', '+' + (S.delta * 100).toFixed(1) + ' pts');
  set('kCI', `95% CI ${(S.deltaLo * 100).toFixed(1)}–${(S.deltaHi * 100).toFixed(1)}`);
  const scale = Math.max(Math.abs(S.pyramidMedianR), Math.abs(S.otherMedianR)) * 1.1;
  const bars = [[$('cmpA'), S.pyramidMedianR], [$('cmpB'), S.otherMedianR]];
  document.querySelectorAll('.popBar i').forEach((i, k) => i.style.setProperty('--v', Math.abs(k ? S.otherMedianR : S.pyramidMedianR) / scale));
  requestAnimationFrame(() => requestAnimationFrame(() => bars.forEach(([i, r]) => { i.style.setProperty('--v', Math.abs(r) / scale); i.style.transform = `scaleX(${Math.abs(r) / scale})`; })));

  const checks = $('checks');
  S.checks.forEach((c, i) => {
    const li = document.createElement('li');
    if (i === 0) li.className = 'top';
    li.style.setProperty('--i', i);
    li.innerHTML = `<span></span><b></b><span class="b"><i style="--v:${c.beat}"></i></span>`;
    li.children[0].textContent = c.label; li.children[1].textContent = pct(c.beat, false);
    checks.appendChild(li);
  });

  // ---------- replays
  const runs = {};
  for (const k of ['win', 'miss']) {
    const d = DEMO[k];
    const res = C.replay(d.trades, new Map(Object.entries(d.exits)), { mode: 'block' });
    runs[k] = { curve: res.curve, flagged: res.scored.filter((l) => l.flagged).length, res, trades: d.trades };
  }

  // ---------- replay showcase: three tabs, auto-advancing while in view
  (function replayShow() {
    const steps = [...document.querySelectorAll('.rpStep')], shots = [...document.querySelectorAll('.rpStage img')];
    if (!steps.length) return;
    const names = { replay: 'Sophr · Replay', game: 'Sophr · Your game', evidence: 'Sophr · Evidence' };
    let i = 0, timer = null, visible = false, held = false;
    const DUR = 6500;
    const show = (k) => {
      i = k; const id = steps[k].dataset.shot;
      steps.forEach((b, j) => { b.classList.toggle('on', j === k); b.setAttribute('aria-selected', String(j === k)); b.classList.remove('run'); });
      shots.forEach((im) => im.classList.toggle('on', im.dataset.shot === id));
      set('rpUrl', names[id]);
      schedule();
    };
    const schedule = () => {
      clearTimeout(timer);
      if (reduce || !visible || held) return;
      const b = steps[i]; void b.offsetWidth; b.classList.add('run');
      timer = setTimeout(() => show((i + 1) % steps.length), DUR);
    };
    steps.forEach((b, k) => {
      b.addEventListener('click', () => { held = true; show(k); });
      b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = (k + (e.key === 'ArrowRight' ? 1 : steps.length - 1)) % steps.length; steps[n].focus(); held = true; show(n); } });
    });
    new IntersectionObserver((es) => { visible = es[0].isIntersecting; visible ? schedule() : clearTimeout(timer); }, { threshold: 0.35 }).observe(document.querySelector('.rpShow'));
  })();

  // ---------- your game
  (function game() {
    const HB = window.SOPHR_HABITS, M = window.SophrMind;
    if (!HB || !M) return;
    const h = HB.sets.holdout, f = HB.sets.fresh;
    set('gHold', pct(h.afterLossFaster, false)); set('gHoldN', String(h.afterLossWallets));
    set('gFresh', pct(f.afterLossFaster, false)); set('gFreshN', String(f.afterLossWallets));
    const a = M.mirror(runs.win.trades, runs.win.res).after;
    if (Number.isFinite(a.pace)) {
      set('gPace', a.pace.toFixed(1) + '×');
      set('gSize', a.size >= 1.05 ? `and ${a.size.toFixed(1)}× bigger` : a.size <= 0.95 ? `but ${(1 / a.size).toFixed(1)}× smaller` : 'at its usual size');
      $('gPaceBar').style.setProperty('--w', Math.min(1, 1 / a.pace).toFixed(3));
    } else $('gPaceBar').closest('.gDemo').hidden = true;
    const list = $('gSig');
    M.SIGNALS.forEach((sg, i) => {
      const r = HB.signals[sg.id]; if (!r || !r.holdout) return;
      const li = document.createElement('li');
      li.className = sg.group + (sg.blocked ? ' stop' : '');
      li.style.setProperty('--i', i);
      const fr = r.fresh ? r.fresh.beat : null;
      li.innerHTML = `<span class="gl"><i class="gdot"></i><span></span></span><b class="num"></b><span class="tag ${sg.blocked ? 'red' : 'uni'}">${sg.blocked ? 'Stops' : 'Shows'}</span>
        <span class="gbar"><i style="--v:${r.holdout.beat}"></i>${fr != null ? `<s style="--v:${fr}"></s>` : ''}</span>`;
      li.querySelector('.gl span').textContent = sg.label;
      li.querySelector('b').textContent = pct(r.holdout.beat, false) + (fr != null ? ` · ${pct(fr, false)}` : '');
      list.appendChild(li);
    });
  })();

  // mini chart in the hero
  (function mini() {
    const c = runs.win.curve, last = c[c.length - 1], svg = $('mini'), W = 260, H = 90;
    set('miniTilt', usd(last.tilt, true)); set('miniWas', usd(last.actual, true));
    set('miniLabel', `Holdout wallet · ${day(c[0].ts)} – ${day(last.ts)}`);
    let lo = Infinity, hi = -Infinity;
    for (const p of c) { lo = Math.min(lo, p.tilt, p.actual); hi = Math.max(hi, p.tilt, p.actual); }
    const t0 = c[0].ts, t1 = last.ts;
    const x = (t) => (W * (t - t0)) / (t1 - t0), y = (v) => 8 + (H - 16) * (1 - (v - lo) / (hi - lo || 1));
    const line = (k) => c.reduce((s, p, i) => s + (i ? `L${x(p.ts).toFixed(1)},${y(p[k]).toFixed(1)}` : `M0,${y(p[k]).toFixed(1)}`), '');
    const defs = el('defs', {}, svg), g = el('linearGradient', { id: 'mg', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#3ee08f', 'stop-opacity': '.35' }, g); el('stop', { offset: 1, 'stop-color': '#3ee08f', 'stop-opacity': '0' }, g);
    el('path', { d: line('actual'), fill: 'none', stroke: 'rgba(160,180,170,.45)', 'stroke-width': 1.4, 'stroke-dasharray': '3 4', 'vector-effect': 'non-scaling-stroke' }, svg);
    el('path', { d: line('tilt') + `L${W},${H + 4}L0,${H + 4}Z`, fill: 'url(#mg)' }, svg);
    el('path', { d: line('tilt'), fill: 'none', stroke: '#3ee08f', 'stroke-width': 2, 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }, svg);
    const dot = $('miniDot'); dot.style.left = '100%'; dot.style.top = (100 * y(last.tilt) / H).toFixed(1) + '%';
  })();

  // big evidence chart
  let drawn = false;
  function drawEvidence(key, animate) {
    const c = runs[key].curve, last = c[c.length - 1], svg = $('evChart'), ax = $('evAxis'), W = 800, H = 300, pb = 10;
    svg.textContent = ''; ax.textContent = '';
    let lo = 0, hi = 0;
    for (const p of c) { lo = Math.min(lo, p.actual, p.uniform, p.tilt); hi = Math.max(hi, p.actual, p.uniform, p.tilt); }
    const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    const t0 = c[0].ts, t1 = last.ts;
    const x = (t) => (W * (t - t0)) / (t1 - t0), y = (v) => 8 + (H - 8 - pb) * (1 - (v - lo) / (hi - lo));
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4, yy = y(v);
      el('line', { x1: 0, x2: W, y1: yy, y2: yy, stroke: 'rgba(255,255,255,.06)', 'vector-effect': 'non-scaling-stroke' }, svg);
      if (i > 0) { const s = document.createElement('span'); s.textContent = usd(v); s.style.top = ((100 * yy) / H).toFixed(2) + '%'; ax.appendChild(s); }
    }
    el('line', { x1: 0, x2: W, y1: y(0), y2: y(0), stroke: 'rgba(255,255,255,.22)', 'vector-effect': 'non-scaling-stroke' }, svg);
    const step = (k) => c.reduce((s, p, i) => s + (i ? `H${x(p.ts).toFixed(1)}V${y(p[k]).toFixed(1)}` : `M0,${y(p[k]).toFixed(1)}`), '');
    const defs = el('defs', {}, svg), cp = el('clipPath', { id: 'evClip' }, defs);
    const g = el('linearGradient', { id: 'eg', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#3ee08f', 'stop-opacity': '.2' }, g); el('stop', { offset: 1, 'stop-color': '#3ee08f', 'stop-opacity': '0' }, g);
    const rect = el('rect', { x: 0, y: -10, width: animate && !reduce ? 0 : W, height: H + 20 }, cp);
    const lines = el('g', { 'clip-path': 'url(#evClip)' }, svg);
    el('path', { d: step('tilt') + `V${H}H0Z`, fill: 'url(#eg)' }, lines);
    el('path', { class: 'ln', d: step('actual'), stroke: '#8b9790', 'stroke-width': 1.6 }, lines);
    el('path', { class: 'ln', d: step('uniform'), stroke: '#a9b5ff', 'stroke-width': 1.6, 'stroke-dasharray': '5 5' }, lines);
    el('path', { class: 'ln', d: step('tilt'), stroke: '#3ee08f', 'stroke-width': 2.4 }, lines);
    set('evLabel', `Anonymized holdout wallet · median ${key} · ${day(t0)} – ${day(t1)}`);
    set('evAct', usd(last.actual, true)); set('evUni', usd(last.uniform, true)); set('evTil', usd(last.tilt, true));
    if (animate && !reduce) {
      const start = performance.now(), dur = 1800;
      const tick = (now) => { const k = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - k, 3); rect.setAttribute('width', (W * e).toFixed(1)); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  }
  drawEvidence('win', false);
  document.querySelectorAll('#evSrc button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#evSrc button').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    drawEvidence(b.dataset.src, true);
  }));

  // ---------- the interactive card
  const why = $('tcWhy'), btns = $('tcBtns'), done = $('tcDone'), reason = $('tcReason'), confirm = $('tcConfirm');
  $('tcAnyway').onclick = () => { why.classList.add('on'); $('tcAnyway').disabled = true; reason.focus({ preventScroll: true }); };
  reason.oninput = () => { confirm.disabled = reason.value.trim().length < 3; };
  const finish = (title, sub) => { btns.hidden = true; why.classList.remove('on'); done.hidden = false; done.querySelector('b').textContent = title; done.querySelector('span').textContent = sub; };
  $('tcCancel').onclick = () => finish('Buy cancelled', 'Nothing was signed. Your wallet never opened.');
  confirm.onclick = () => finish('Logged, wallet opens', 'Your reason is saved. Sophr scores it when the lot closes.');
  $('tcReset').onclick = () => { done.hidden = true; btns.hidden = false; $('tcAnyway').disabled = false; reason.value = ''; confirm.disabled = true; };

  // ---------- blur-in on scroll
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in'); io.unobserve(e.target);
      if (e.target.contains($('evChart')) && !drawn) { drawn = true; drawEvidence(document.querySelector('#evSrc [aria-pressed="true"]').dataset.src, true); }
    }
  }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
  document.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n));
  document.querySelectorAll('.step, .panel, .installCard').forEach((n) => { if (!n.hasAttribute('data-reveal')) io.observe(n); });

  // ---------- hero: headline blurs out, glass blocks drift as you scroll
  const nav = $('nav'), heroText = $('heroText'), floats = [...document.querySelectorAll('.float')];
  const wide = matchMedia('(min-width: 901px)');
  let ticking = false;
  function onScroll() {
    ticking = false;
    const sy = window.scrollY, vh = window.innerHeight;
    nav.classList.toggle('solid', sy > 24);
    if (reduce) return;
    const p = Math.min(1, Math.max(0, sy / (vh * 0.55)));
    heroText.style.filter = p ? `blur(${(p * 14).toFixed(2)}px)` : '';
    heroText.style.opacity = (1 - p * 0.85).toFixed(3);
    heroText.style.transform = `translateY(${(-p * 50).toFixed(1)}px) scale(${(1 - p * 0.04).toFixed(4)})`;
    if (wide.matches) for (const f of floats) f.style.translate = `0 ${(-sy * parseFloat(f.dataset.depth)).toFixed(1)}px`;
    else for (const f of floats) f.style.translate = '';
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();
  // ---------- download: the zip starts, and the install steps open right away
  const dlg = $('installDlg');
  if (dlg && dlg.showModal) {
    document.querySelectorAll('a[href$="sophr-extension.zip"]').forEach((a) => {
      if (!dlg.contains(a)) a.addEventListener('click', () => { if (!dlg.open) dlg.showModal(); });
    });
    dlg.addEventListener('click', (e) => {
      const r = dlg.getBoundingClientRect();
      const outside = e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
      if (outside || e.target.closest('[data-close]')) dlg.close();
    });
  }
  document.querySelectorAll('.copy[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); } catch (e) { return; }
    b.textContent = 'Copied'; b.classList.add('done');
    setTimeout(() => { b.textContent = 'Copy'; b.classList.remove('done'); }, 1600);
  }));
})();
