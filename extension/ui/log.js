/* Tilt log page: renders the background worker's LOG answer (see buildLog in background.js, src/log.js). */
(async () => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fin = Number.isFinite;
  const pct = (x) => (fin(x) ? (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%' : '—');
  const usd = (x) => (fin(x) ? (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0) : '—');
  const cls = (x) => (fin(x) ? (x < 0 ? 'neg' : x > 0 ? 'pos' : '') : '');
  const when = (ts) => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const d = await chrome.runtime.sendMessage({ type: 'LOG' });
  if (!d || d.error) { $('introTxt').textContent = 'Could not load the log' + (d && d.error ? `: ${d.error}` : '.'); return; }
  if (!d.wallet) $('introTxt').textContent = 'Add your wallet in Settings to see what happened after each card.';
  const label = (id) => (d.labels && d.labels[id]) || id;

  // ---------- totals
  const s = d.summary, c = s.cancel, p = s.proceed, o = s.notice;
  $('tN').textContent = s.n;
  $('tNsub').textContent = `${s.cards} card${s.cards === 1 ? '' : 's'} · ${s.notices} notice${s.notices === 1 ? '' : 's'}`;
  $('tC').textContent = c.n;
  $('tCsub').innerHTML = c.known
    ? `24 h later down in <b>${c.down} of ${c.known}</b>, median <b class="${cls(c.medR24)}">${pct(c.medR24)}</b><br>≈ <b class="${cls(c.usd)}">${usd(c.usd)}</b> at your usual buy size`
    : c.n ? 'The 24 h result shows a day after each cancel.' : 'No cancels yet.';
  $('tP').textContent = p.n;
  $('tPsub').innerHTML = p.found ? `<b>${p.lost} of ${p.found}</b> lost, <b class="${cls(p.pnl)}">${usd(p.pnl)}</b> in total` : p.n ? 'Those buys were not found yet.' : 'No overrides yet.';
  $('tO').textContent = o.n;
  $('tOsub').innerHTML = o.found ? `<b>${o.lost} of ${o.found}</b> buys lost, <b class="${cls(o.pnl)}">${usd(o.pnl)}</b>` : o.n ? 'Those buys were not found yet.' : 'No notices yet.';
  if (c.up) { $('wrong').hidden = false; $('wrong').textContent = `Tilt was wrong ${c.up} time${c.up === 1 ? '' : 's'}: you cancelled and the token was higher 24 h later. Those count against Tilt above.`; }
  $('since').textContent = d.installedAt ? `since ${new Date(d.installedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : '';

  // ---------- entries
  const DEC = { cancel: 'Cancelled', proceed: 'Bought anyway', notice: 'Notice', landed: 'After the buy', null: 'No answer' };
  function outcome(e) {
    if (e.decision === 'cancel') {
      const f = e.cf || {};
      if (!e.mint || !(e.price > 0)) return '<span class="faint">No price was known for this token.</span>';
      const parts = [];
      if (fin(f.r24h)) parts.push(`24 h later <b class="${cls(f.r24h)}">${pct(f.r24h)}</b>${fin(e.usual) ? ` <span class="faint">≈ ${usd(f.r24h * e.usual)} at your usual size</span>` : ''}`);
      else if (fin(f.r1h)) parts.push(`1 h later <b class="${cls(f.r1h)}">${pct(f.r1h)}</b> <span class="faint">· 24 h result tomorrow</span>`);
      if (fin(f.rNow)) parts.push(`<span class="faint">now ${pct(f.rNow)} vs the card</span>`);
      return parts.length ? parts.join('<br>') : '<span class="faint">Too early: the result shows an hour after the card.</span>';
    }
    if (!e.buy) return e.decision ? '<span class="faint">No buy found within 10 min (rejected in the wallet?).</span>' : '<span class="faint">The card was closed without an answer.</span>';
    const b = e.buy;
    return `Your $${b.usd.toFixed(0)} buy: <b class="${cls(b.r)}">${pct(b.r)}</b> <span class="faint">${usd(b.pnl)}${b.open ? ', still held, at today\'s price' : ''}</span>`;
  }
  const list = $('entries');
  if (!d.rows.length) $('empty').hidden = false;
  for (const e of d.rows) {
    const li = document.createElement('li');
    li.className = 'entry';
    const lvl = (e.items || []).find((x) => x.id === 'chase');
    const rel = fin(e.rel) ? `<span class="num ${lvl && lvl.level === 'red' ? 'red' : ''}">${pct(e.rel - 1)} vs first buy</span>` : '';
    li.innerHTML = `<span class="when">${esc(when(e.ts))}</span>
      <span class="what"><span class="sym">${esc(e.symbol || (e.mint ? e.mint.slice(0, 4) + '…' : 'No token'))}${rel}</span>
        <span class="chips">${(e.items || []).map((x) => `<span class="chip ${x.mode === 'block' ? 'block' : ''}">${esc(label(x.id))}</span>`).join('')}</span>
        ${e.reason ? `<span class="reason">“${esc(e.reason)}”</span>` : ''}</span>
      <span class="tag dec ${e.decision || 'open'}">${DEC[e.decision] || DEC.null}</span>
      <span class="out">${outcome(e)}</span>`;
    list.appendChild(li);
  }

  // ---------- before Tilt
  const bef = $('before'), prof = d.profile;
  const recs = prof ? Object.entries(prof).filter(([, r]) => r.closed > 0).sort((a, b) => a[1].usd - b[1].usd) : [];
  const left = recs.length
    ? `<h3>Your habits, closed buys</h3><ul class="recs">${recs.map(([id, r]) => `<li class="${r.costYou ? 'cost' : ''}"><span><b>${esc(label(id))}</b><br><span class="faint">${r.lost} of ${r.closed} lost</span></span><b class="num ${cls(r.usd)}">${usd(r.usd)}</b></li>`).join('')}</ul>`
    : `<h3>Your habits, closed buys</h3><p class="faint small">${d.wallet ? 'No closed buys before Tilt yet.' : 'Add your wallet to see this.'}</p>`;
  const right = d.before.length
    ? `<h3>Your costliest add-ons above 1.1×</h3><ul class="recs">${d.before.map((b) => `<li><span><b>${esc(b.symbol)}</b> <span class="faint">${pct(b.rel - 1)} vs first buy · ${esc(new Date(b.ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</span><br><span class="faint">$${b.usd.toFixed(0)} in, ${pct(b.r)}</span></span><b class="num ${cls(b.pnl)}">${usd(b.pnl)}</b></li>`).join('')}</ul>`
    : `<h3>Your costliest add-ons above 1.1×</h3><p class="faint small">None closed before Tilt.</p>`;
  bef.innerHTML = `<div>${left}</div><div>${right}</div>`;
})();
