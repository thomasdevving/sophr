/* Sophr evidence page. Every figure comes from the extension's own files: app/ui/stats.js (holdout results and the
 * later draws) and app/ui/demo-data.js replayed through app/src/core.js. */
(() => {
  'use strict';
  const C = window.SophrCore, S = window.SOPHR_STATS, DEMO = window.TILT_DEMO;
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const pct = (r) => Math.abs(r * 100).toFixed(0) + '%';
  const pts = (x) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1);
  const usd = (x, sign = false) => {
    const a = Math.abs(x), d = a < 100 ? 2 : 0;
    return (x < 0 ? '−' : sign && x > 0 ? '+' : '') + '$' + a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const set = (id, text) => { const e = $(id); if (e) e.textContent = text; };

  // ---------- headline figures: every wallet the frozen rule was scored on
  const M = S.more, P = M.pooled;
  const sgn = (r) => (r > 0 ? '+' : r < 0 ? '−' : '') + pct(r);
  set('nEv', P.wallets.toLocaleString('en-US'));
  set('kBeat', sgn(S.pyramidMedianR));
  set('kBeatO', `other buys ${sgn(S.otherMedianR)}`);
  set('kDD', `$${Math.round(P.ddActual)} → $${Math.round(P.ddTilt)}`);
  set('kDelta', pts(P.delta) + ' pts');
  set('kCI', `95% CI ${pts(P.deltaLo)} to ${pts(P.deltaHi)}`);
  set('mMore', (M.draws[1].wallets + M.draws[2].wallets).toLocaleString('en-US'));

  // ---------- the three draws, and all of them together
  const rows = [...M.draws, { label: 'All three', ...P }];
  const dmax = Math.max(...rows.map((d) => d.deltaHi));
  rows.forEach((d, i) => {
    const li = document.createElement('li');
    if (i === rows.length - 1) li.className = 'top';
    li.style.setProperty('--i', i);
    li.innerHTML = `<span class="dl"><span></span><em class="faint"></em></span><b></b><span class="b"><i style="--v:${(d.delta / dmax).toFixed(4)}"></i></span><span class="dd faint"></span>`;
    li.querySelector('.dl span').textContent = d.label;
    li.querySelector('.dl em').textContent = `${d.wallets.toLocaleString('en-US')} wallets`;
    li.querySelector('b').textContent = pts(d.delta);
    li.querySelector('.dd').textContent = `95% CI ${pts(d.deltaLo)} to ${pts(d.deltaHi)} · median drawdown $${Math.round(d.ddActual)} → $${Math.round(d.ddTilt)}`;
    $('draws').appendChild(li);
  });

  // ---------- placebo checks (holdout): median return of the buys each rule stops
  const cmax = Math.max(...S.checks.map((c) => Math.abs(c.r)));
  S.checks.forEach((c, i) => {
    const li = document.createElement('li');
    if (i === 0) li.className = 'top';
    li.style.setProperty('--i', i);
    li.innerHTML = `<span></span><b></b><span class="b"><i style="--v:${(Math.abs(c.r) / cmax).toFixed(4)}"></i></span>`;
    li.children[0].textContent = c.label; li.children[1].textContent = sgn(c.r);
    $('checks').appendChild(li);
  });

  // ---------- a real wallet, replayed
  const runs = {};
  for (const k of ['win', 'miss']) runs[k] = C.replay(DEMO[k].trades, new Map(Object.entries(DEMO[k].exits)), { mode: 'block' }).curve;
  function draw(key, animate) {
    const c = runs[key], last = c[c.length - 1], svg = $('evChart'), ax = $('evAxis'), W = 800, H = 300, pb = 10;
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
  draw('win', false);
  const src = [...document.querySelectorAll('#evSrc button')];
  src.forEach((b) => b.addEventListener('click', () => { src.forEach((o) => o.setAttribute('aria-pressed', String(o === b))); draw(b.dataset.src, true); }));

  // ---------- blur-in on scroll
  let drawn = false;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in'); io.unobserve(e.target);
      if (e.target.contains($('evChart')) && !drawn) { drawn = true; draw(document.querySelector('#evSrc [aria-pressed="true"]').dataset.src, true); }
    }
  }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
  document.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n));
  const nav = $('nav');
  const solid = () => nav.classList.toggle('solid', scrollY > 24);
  addEventListener('scroll', solid, { passive: true }); solid();
})();
