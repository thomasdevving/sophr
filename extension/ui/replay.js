/* Sophr replay: plays back 90 days of a wallet and shows where Sophr would have stepped in.
 * All numbers come from SophrCore.replay (the same logic as the research, verified 625/625 wallets).
 */
(() => {
  'use strict';
  const C = window.SophrCore, S = window.SOPHR_STATS, DEMO = window.TILT_DEMO || {};
  const $ = (id) => document.getElementById(id);
  const W = 800, H = 340, PAD = { l: 0, r: 0, t: 14, b: 22 };
  const DURATION = 24000; // ms for the full window at 1x
  const NS = 'http://www.w3.org/2000/svg';
  const inExtension = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;

  // on the website there is no extension to fetch a wallet with, so the third source is hidden
  if (!inExtension) for (const own of document.querySelectorAll('[data-src="own"]')) own.hidden = true;
  const st = { source: 'win', mode: 'block', speed: 1, t: 0, playing: false, data: null, res: null, flagged: [], shown: 0, raf: 0, last: 0 };

  // ---------- formatting
  const fmtUsd = (x, sign = false) => {
    if (!Number.isFinite(x)) return '—';
    const a = Math.abs(x), d = a < 100 ? 2 : 0;
    const s = '$' + a.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (x < 0 ? '−' : sign && x > 0 ? '+' : '') + s;
  };
  const fmtPct = (r, sign = true) => (r > 0 && sign ? '+' : r < 0 ? '−' : '') + Math.abs(r * 100).toFixed(0) + '%';
  const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

  // ---------- data loading
  function loadDemo(name) {
    const d = DEMO[name];
    if (!d) throw new Error('Demo data missing. Run extension/tools/export_demo.js');
    return { trades: d.trades, exits: new Map(Object.entries(d.exits)), label: name === 'win' ? 'Anonymized holdout wallet · median win' : 'Anonymized holdout wallet · median miss' };
  }

  async function loadOwn(addr) {
    const resp = await chrome.runtime.sendMessage({ type: 'REPLAY_FETCH', wallet: addr });
    if (!resp || resp.error) throw new Error(resp ? resp.error : 'No response from Sophr');
    const trades = C.normalizeTrades(resp.trades, resp.pnl);
    const exits = C.tokenExits(trades, resp.pnl);
    // show token symbols where the PnL endpoint has them
    const sym = new Map(resp.pnl.map((p) => [p.address, p.symbol]));
    for (const t of trades) t.label = sym.get(t.token) || t.token.slice(0, 4) + '…' + t.token.slice(-4);
    return { trades, exits, label: `${addr.slice(0, 4)}…${addr.slice(-4)}`, own: true };
  }

  // ---------- compute + draw
  function compute() {
    const { trades, exits } = st.data;
    st.res = C.replay(trades, exits, { mode: st.mode });
    st.flagged = st.res.scored.filter((l) => l.flagged).sort((a, b) => a.ts - b.ts);
    const c = st.res.curve;
    st.t0 = c[0].ts; st.t1 = c[c.length - 1].ts;
    // running drawdowns for live tiles
    const run = (key) => { let pk = 0, dd = 0; return c.map((p) => { pk = Math.max(pk, p[key]); dd = Math.max(dd, pk - p[key]); return dd; }); };
    st.dd = { actual: run('actual'), uniform: run('uniform'), tilt: run('tilt') };
    drawChart(); drawStrip(); resetFeed(); update(true);
    if (!$('v-mind').hidden) renderMind();
  }

  function xOf(ts) { return PAD.l + (W - PAD.l - PAD.r) * (st.t1 > st.t0 ? (ts - st.t0) / (st.t1 - st.t0) : 0); }

  function drawChart() {
    const svg = $('chart'); svg.textContent = '';
    const ax = $('axis'); ax.textContent = '';
    const label = (cls, text, left, top) => { const d = document.createElement('span'); d.className = cls; d.textContent = text; if (left !== null) d.style.left = left; if (top !== null) d.style.top = top; ax.appendChild(d); };
    const c = st.res.curve;
    let lo = 0, hi = 0;
    for (const p of c) { lo = Math.min(lo, p.actual, p.tilt, p.uniform); hi = Math.max(hi, p.actual, p.tilt, p.uniform); }
    const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    const y = (v) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
    st.y = y;
    const g = el('g', {}, svg);
    for (let i = 0; i <= 4; i++) {
      const v = lo + (hi - lo) * i / 4, yy = y(v);
      el('line', { class: 'gl', x1: 0, x2: W, y1: yy, y2: yy }, g);
      if (i > 0) label('yl', fmtUsd(v), null, (100 * yy / H).toFixed(2) + '%');
    }
    el('line', { class: 'zero', x1: 0, x2: W, y1: y(0), y2: y(0) }, svg);
    // month ticks
    const d = new Date(st.t0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
    for (; d.getTime() < st.t1; d.setUTCMonth(d.getUTCMonth() + 1)) {
      label('xl', d.toLocaleDateString('en-GB', { month: 'short' }), (100 * xOf(d.getTime()) / W).toFixed(2) + '%', null);
    }
    const defs = el('defs', {}, svg), cp = el('clipPath', { id: 'reveal' }, defs);
    const grad = el('linearGradient', { id: 'tiltFill', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: '0', 'stop-color': '#3ee08f', 'stop-opacity': '.16' }, grad);
    el('stop', { offset: '1', 'stop-color': '#3ee08f', 'stop-opacity': '0' }, grad);
    st.clip = el('rect', { x: 0, y: 0, width: 0, height: H }, cp);
    const step = (key) => {
      let dstr = `M${xOf(c[0].ts).toFixed(1)},${y(c[0][key]).toFixed(1)}`;
      for (let i = 1; i < c.length; i++) dstr += `H${xOf(c[i].ts).toFixed(1)}V${y(c[i][key]).toFixed(1)}`;
      return dstr;
    };
    const lines = el('g', { 'clip-path': 'url(#reveal)' }, svg);
    el('path', { class: 'area', d: step('tilt') + `V${H - PAD.b}H${xOf(c[0].ts).toFixed(1)}Z` }, lines);
    el('path', { class: 'p-actual', d: step('actual') }, lines);
    el('path', { class: 'p-uniform', d: step('uniform') }, lines);
    el('path', { class: 'p-tilt', d: step('tilt') }, lines);
    st.head = el('line', { class: 'playhead', x1: 0, x2: 0, y1: PAD.t, y2: H - PAD.b }, svg);
    $('subtitle').textContent = `${st.data.label} · ${fmtDate(st.t0)} – ${fmtDate(st.t1)}`;
  }

  function drawStrip() {
    const s = $('strip'); s.textContent = '';
    st.ticks = st.res.scored.map((l) => {
      const i = document.createElement('i');
      if (l.flagged) i.className = l.level;
      i.style.left = (100 * xOf(l.ts) / W).toFixed(3) + '%';
      s.appendChild(i);
      return { i, ts: l.ts };
    });
  }

  function resetFeed() {
    st.shown = 0;
    $('feed').innerHTML = '<li class="none">None yet.</li>';
    $('alert').className = 'cell alertCell';
    $('alert').innerHTML = `<div class="empty"><b>Press play</b><span>Sophr flags buys that add to a token already held, above 1.1× the first buy.</span></div>`;
  }

  function gauge(rel) {
    const pos = Math.max(0, Math.min(1, (rel - 1) / 1.5)) * 100;   // scale 1.0x .. 2.5x
    const tick = (x, t) => `<span style="left:${x}%">${t}</span>`;
    return `<div class="gauge" role="img" aria-label="Price is ${rel.toFixed(2)} times the first buy">
        <div class="gTrack"><span></span><span></span><span></span><span></span><i class="gPin" style="left:${pos.toFixed(1)}%"></i></div>
        <div class="gTicks">${tick(6.67, '1.1×')}${tick(33.33, '1.5×')}${tick(66.67, '2×')}</div>
      </div>`;
  }

  function renderAlert(l) {
    const name = l.label || l.token;
    const red = l.level === 'red';
    const tag = red ? 'Far above entry' : 'Chasing a winner';
    const act = st.mode === 'block' ? `Blocked <b class="num">${fmtUsd(l.usd)}</b>` : `Halved <b class="num">${fmtUsd(l.usd)}</b>`;
    const a = $('alert');
    a.className = 'cell alertCell flash lvl-' + l.level;
    a.innerHTML = `
      <div class="aTop"><span class="tag ${l.level}">${tag}</span><span class="num">${fmtDate(l.ts)}</span></div>
      <div class="aBig"><span class="num">${fmtPct(l.rel - 1)}</span><span>vs first buy</span></div>
      <div class="aName">${escapeHtml(name)}</div>
      ${gauge(l.rel)}
      <div class="aLine"><span>${act}</span><span>Lot returned <b class="num ${l.r < 0 ? 'neg' : 'pos'}">${fmtPct(l.r)}</b></span></div>`;
    clearTimeout(st.flashT); st.flashT = setTimeout(() => a.classList.remove('flash'), 900);
    const f = $('feed'); const none = f.querySelector('.none'); if (none) none.remove();
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot ${l.level}"></span><span class="nm">${escapeHtml(name)}</span><span class="up num ${l.level}">${fmtPct(l.rel - 1)}</span><span class="usd num">${fmtUsd(l.usd)}</span>`;
    f.prepend(li); while (f.children.length > 6) f.lastChild.remove();
  }
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function idxAt(ts) { // last curve index with curve.ts <= ts
    const c = st.res.curve; let lo = 0, hi = c.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].ts <= ts) lo = m; else hi = m - 1; }
    return lo;
  }

  function update(reset = false) {
    const ts = st.t0 + (st.t1 - st.t0) * st.t;
    const x = xOf(ts);
    st.clip.setAttribute('width', Math.max(0, x + 0.5));
    st.head.setAttribute('x1', x); st.head.setAttribute('x2', x);
    st.head.style.display = st.t > 0 && st.t < 1 ? '' : 'none';
    for (const k of st.ticks) k.i.classList.toggle('future', k.ts > ts);
    $('scrub').value = Math.round(st.t * 1000);
    $('scrub').style.setProperty('--p', (st.t * 100).toFixed(2) + '%');
    $('date').textContent = fmtDate(ts);
    // alerts passed
    let n = 0; while (n < st.flagged.length && st.flagged[n].ts <= ts) n++;
    if (reset || n < st.shown) { resetFeed(); for (let i = Math.max(0, n - 6); i < n; i++) renderAlert(st.flagged[i]); }
    else for (let i = st.shown; i < n; i++) if (i >= n - 6) renderAlert(st.flagged[i]);
    st.shown = n;
    $('cCaught').textContent = `${n}/${st.flagged.length}`;
    $('feedCount').textContent = n ? String(n) : '';
    // live tiles
    const i = idxAt(ts), p = st.res.curve[i];
    $('rActual').textContent = fmtUsd(p.actual, true); $('rActualDD').textContent = `max drawdown ${fmtUsd(st.dd.actual[i])}`;
    $('rUniform').textContent = fmtUsd(p.uniform, true); $('rUniformDD').textContent = `max drawdown ${fmtUsd(st.dd.uniform[i])}`;
    $('rTilt').textContent = fmtUsd(p.tilt, true); $('rTiltDD').textContent = `max drawdown ${fmtUsd(st.dd.tilt[i])}`;
    const ddMax = Math.max(st.dd.actual[i], st.dd.uniform[i], st.dd.tilt[i]) || 1;
    $('bActual').style.transform = `scaleX(${(st.dd.actual[i] / ddMax).toFixed(4)})`;
    $('bUniform').style.transform = `scaleX(${(st.dd.uniform[i] / ddMax).toFixed(4)})`;
    $('bTilt').style.transform = `scaleX(${(st.dd.tilt[i] / ddMax).toFixed(4)})`;
    // hero + playhead bubble
    $('hTilt').textContent = fmtUsd(p.tilt, true);
    const vsU = p.tilt - p.uniform;
    $('hVsU').textContent = fmtUsd(vsU, true);
    $('hVsU').className = 'num v ' + (vsU > 0.005 ? 'pos' : vsU < -0.005 ? 'neg' : '');
    const live = st.t > 0;
    const bx = (100 * x / W).toFixed(2) + '%', by = (100 * st.y(p.tilt) / H).toFixed(2) + '%';
    for (const id of ['bubble', 'dotHead']) { const e = $(id); e.style.left = bx; e.style.top = by; e.classList.toggle('on', live); }
    const bub = $('bubble'); bub.textContent = fmtUsd(p.tilt, true);
    const ww = bub.parentElement.clientWidth;
    bub.classList.toggle('flip', (x / W) * ww + 14 + bub.offsetWidth > ww - 48);
  }

  // ---------- playback
  function frame(now) {
    if (!st.playing) return;
    const dt = now - st.last; st.last = now;
    st.t = Math.min(1, st.t + dt * st.speed / DURATION);
    update();
    if (st.t >= 1) { setPlaying(false); return; }
    st.raf = requestAnimationFrame(frame);
  }
  function playState(k) { $('play').dataset.state = k; $('play').setAttribute('aria-label', { play: 'Play', pause: 'Pause', again: 'Replay from the start' }[k]); }
  function setPlaying(on) {
    st.playing = on;
    playState(on ? 'pause' : st.t >= 1 ? 'again' : 'play');
    if (on) {
      if (st.t >= 1) { st.t = 0; update(true); }
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { st.t = 1; update(); setPlaying(false); return; }
      st.last = performance.now(); st.raf = requestAnimationFrame(frame);
    } else cancelAnimationFrame(st.raf);
  }

  // ---------- wiring
  function press(group, attr, val) { for (const b of $(group).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === val)); }

  // ---------- views
  function showView(v) {
    press('view', 'view', v);
    for (const id of ['replay', 'mind', 'evidence']) $('v-' + id).hidden = id !== v;
    $('modeBox').classList.toggle('off', v !== 'replay');
    if (v === 'evidence') { setPlaying(false); requestAnimationFrame(() => requestAnimationFrame(growEvidence)); }
    else if (v === 'mind') { setPlaying(false); renderMind(); if (window.SophrTabs) window.SophrTabs.refresh(); }
    else if (window.SophrTabs) window.SophrTabs.refresh();
  }

  async function selectSource(src) {
    st.source = src; press('source', 'src', src); press('mindSrc', 'src', src); setPlaying(false);
    $('ownBox').hidden = src !== 'own';
    if (src === 'own') {
      if (!inExtension) $('ownMsg').textContent = 'Available when Sophr runs as an extension with your Coingecko key.';
      return;
    }
    st.data = loadDemo(src); st.t = 0; compute();
  }

  $('view').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showView(b.dataset.view); });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-goto]'); if (b) showView(b.dataset.goto); });
  $('mindSrc').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; selectSource(b.dataset.src); if (b.dataset.src === 'own') showView('replay'); });
  $('source').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) selectSource(b.dataset.src); });
  $('mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !st.data) return; st.mode = b.dataset.mode; press('mode', 'mode', st.mode); const t = st.t; compute(); st.t = t; update(true); });
  $('speed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.speed = +b.dataset.speed; press('speed', 'speed', b.dataset.speed); });
  $('play').addEventListener('click', () => setPlaying(!st.playing));
  $('scrub').addEventListener('input', (e) => { setPlaying(false); st.t = e.target.value / 1000; update(true); playState(st.t >= 1 ? 'again' : 'play'); });
  // Space plays and pauses, but never takes over a focused control (buttons, radios, fields) or the "Your game" view
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.defaultPrevented) return;
    const t = e.target;
    if (t.closest && (t.closest('button, a, input, textarea, select, [role], [contenteditable="true"]') || t.closest('#v-mind'))) return;   // a focused Play button handles Space itself
    if ($('v-mind') && !$('v-mind').hidden && $('v-mind').offsetParent !== null) return;
    e.preventDefault(); setPlaying(!st.playing);
  });
  $('ownLoad').addEventListener('click', async () => {
    const addr = $('ownAddr').value.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { $('ownMsg').textContent = 'That does not look like a Solana address.'; return; }
    if (!inExtension) return;
    $('ownMsg').textContent = 'Loading 90 days from Coingecko…'; $('ownLoad').disabled = true;
    try {
      st.data = await loadOwn(addr); st.t = 0; compute();
      $('ownMsg').textContent = `${st.res.summary.flagged} of ${st.res.summary.lots} buys flagged.`;
    } catch (err) { $('ownMsg').textContent = err.message; }
    finally { $('ownLoad').disabled = false; }
  });

  // ---------- scoreboard + evidence (all from stats.js, i.e. the research CSVs)
  const pct0 = (x) => Math.round(x * 100) + '%';
  $('beatPct').textContent = pct0(S.beat);
  $('boardN').textContent = `Holdout · ${S.walletsEvaluated} wallets`;
  requestAnimationFrame(() => { $('beatBar').style.transform = `scaleX(${S.beat.toFixed(4)})`; });

  $('kBeat').textContent = pct0(S.beat);
  $('kBeatN').textContent = `${S.walletsEvaluated} independent wallets`;
  $('kDelta').textContent = '+' + (S.delta * 100).toFixed(1) + ' pts';
  $('kCI').textContent = `95% CI ${(S.deltaLo * 100).toFixed(1)}–${(S.deltaHi * 100).toFixed(1)}`;
  $('kDD').textContent = `$${Math.round(S.ddActual)} → $${Math.round(S.ddTilt)}`;
  $('kDDu').textContent = `Trade smaller: $${Math.round(S.ddUniform)}`;
  $('kR').textContent = fmtPct(S.pyramidMedianR);
  $('kRo').textContent = `Other buys: ${fmtPct(S.otherMedianR)}`;
  $('hN').textContent = S.walletsEvaluated;
  $('checks').innerHTML = S.checks.map((c, i) => `<div class="hb${i === 0 ? ' win' : ''}"><span class="t">${escapeHtml(c.label)}</span><span class="b"><i data-s="${c.beat}"></i></span><span class="n num">${pct0(c.beat)}</span></div>`).join('');
  const dmax = Math.max(...S.dose.map((d) => Math.abs(d.r)));
  $('dose').innerHTML = S.dose.map((d) => `<div class="vb"><span class="n num">${fmtPct(d.r)}</span><div class="col"><i data-s="${(Math.abs(d.r) / dmax).toFixed(4)}"></i></div><span class="t">${escapeHtml(d.label)}</span></div>`).join('');
  function growEvidence() {
    for (const i of document.querySelectorAll('#checks i')) i.style.transform = `scaleX(${i.dataset.s})`;
    for (const i of document.querySelectorAll('#dose i')) i.style.transform = `scaleY(${i.dataset.s})`;
    if (window.SophrTabs) window.SophrTabs.refresh();
  }

  // ---------- your game: the mental-game mirror (src/mind.js), shown, not blocked
  const HAB = window.SOPHR_HABITS || { signals: {}, sets: {} };
  /** Your own history says this habit cost you: >= 5 closed buys, median return >= 10 points below your
   * other buys, and a net loss (the rule tested out of sample in research/src/personal_oos.js). */
  const costYou = (r) => r.outcomes >= 5 && r.medR <= r.restMedR - 0.10 && r.usd < 0;
  let guardModes = null;

  async function renderMind() {
    if (!st.data || !window.SophrMind) return;
    const ctl = inExtension && window.SophrGuards;
    if (ctl && !guardModes) guardModes = await window.SophrGuards.load();
    $('v-mind').classList.toggle('withCtl', !!ctl);
    $('mindYours').hidden = !ctl;
    const mine = st.source === 'own';
    const mir = window.SophrMind.mirror(st.data.trades, st.res);
    $('mindWho').textContent = st.data.label.split(' · ')[0] === 'Anonymized holdout wallet' ? `Holdout wallet · ${st.source === 'win' ? 'median win' : 'median miss'}` : st.data.label;
    const a = mir.after;
    if (Number.isFinite(a.pace)) {
      $('mPace').textContent = a.pace.toFixed(1) + '×';
      $('mSize').textContent = a.size >= 1.05 ? `and ${a.size.toFixed(1)}× bigger` : a.size <= 0.95 ? `but ${(1 / a.size).toFixed(1)}× smaller` : 'at your usual size';
      $('mPaceBar').style.setProperty('--w', Math.min(1, 1 / a.pace).toFixed(3));
      $('mPaceNote').textContent = `${a.n} buys within 30 min of a loss. Gap between buys vs your usual gap.`;
    } else { $('mPace').textContent = '—'; $('mSize').textContent = ''; $('mPaceBar').style.setProperty('--w', 1); $('mPaceNote').textContent = `Only ${a.n} buys after a loss: too few to compare.`; }
    const sets = HAB.sets || {};
    $('mindWhy').textContent = sets.holdout ? `Blocking anything but chasing did not beat trading smaller on ${sets.holdout.wallets} holdout + ${sets.fresh ? sets.fresh.wallets : 0} fresh wallets. ${Math.round(100 * sets.holdout.afterLossFaster)}% of them speed up after a loss.` : '';
    $('mRows').innerHTML = '';
    for (const r of mir.rows) {
      const h = (HAB.signals[r.id] || {}).holdout;
      const li = document.createElement('li');
      const mode = ctl ? guardModes[r.id] : (r.blocked ? 'block' : 'notify');
      li.className = 'mRow ' + r.group + (mode === 'block' ? ' blocked' : '') + (r.n ? '' : ' none');
      const ret = Number.isFinite(r.medR) ? `<b class="num ${r.medR < r.restMedR ? 'neg' : ''}">${fmtPct(r.medR)}</b><span class="faint num"> vs ${fmtPct(r.restMedR)}</span>` : `<span class="faint">${r.n ? 'too few' : '—'}</span>`;
      li.innerHTML = `<span class="sig"><i class="gdot"></i><span><b></b><span class="faint note"></span></span></span>
        <span class="cnt num">${r.n ? `${r.n} <span class="faint">· ${Math.round(r.share * 100)}%</span>` : '<span class="faint">none</span>'}</span>
        <span class="ret">${ret}</span>
        <span class="hold">${h ? `<span class="hbar"><i style="--w:${h.beat}"></i></span><span class="num">${pct0(h.beat)}</span>` : ''}${ctl ? '' : r.blocked ? '<span class="tag red">Stops</span>' : '<span class="tag uni">Shows</span>'}</span>`;
      li.querySelector('b').textContent = r.label; li.querySelector('.note').textContent = r.note;
      if (mine && costYou(r)) {
        const p = HAB.personal && HAB.personal[r.id], ph = p && (p.holdout || p.fresh);
        const tag = document.createElement('span'); tag.className = 'tag red costYou'; tag.textContent = 'Cost you';
        li.querySelector('.sig b').appendChild(tag);
        if (ph) {
          const n = document.createElement('span'); n.className = 'faint note personal';
          n.textContent = `Your buys like this lost ${fmtUsd(r.usd)}. For wallets with a history like yours, blocking it afterwards helped ${pct0(ph.beat)}.`;
          li.querySelector('.sig > span').appendChild(n);
        }
      }
      if (ctl) {
        const sig = window.SophrMind.SIGNALS.find((x) => x.id === r.id);
        const c = window.SophrGuards.control(sig, mode, (m) => { guardModes[r.id] = m; li.classList.toggle('blocked', m === 'block'); });
        c.classList.add('mCtl'); li.appendChild(c);
      }
      $('mRows').appendChild(li);
    }
  }

  selectSource('win');
})();
