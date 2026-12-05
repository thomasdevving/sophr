/* Sliding indicator for .tabs and .seg groups: one element per group, moved under the pressed button. */
(() => {
  'use strict';
  function place(group) {
    let ind = group.querySelector(':scope > .ind');
    if (!ind) { ind = document.createElement('span'); ind.className = 'ind'; ind.setAttribute('aria-hidden', 'true'); group.appendChild(ind); }
    const on = group.querySelector('button[aria-pressed="true"]');
    if (!on || !on.offsetWidth) { ind.style.transform = 'scaleX(0)'; return; }
    ind.style.transform = `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth})`;
  }
  const all = () => document.querySelectorAll('.tabs, .seg').forEach(place);
  const mo = new MutationObserver((ms) => { for (const m of ms) if (m.attributeName === 'aria-pressed') place(m.target.parentElement); });
  window.SophrTabs = { refresh: all };
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.tabs, .seg').forEach((g) => { place(g); mo.observe(g, { attributes: true, subtree: true, attributeFilter: ['aria-pressed'] }); });
    document.fonts && document.fonts.ready.then(all);
  });
  window.addEventListener('resize', all);
})();
