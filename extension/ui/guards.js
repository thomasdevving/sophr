/* Guard settings shared by the settings page and the replay's "Your game" tab: per signal off, notice
 * or block, stored in chrome.storage.local `guards` (defaults and allowed modes come from src/mind.js). */
(function (root) {
  'use strict';
  const M = root.SophrMind;
  const LABEL = { off: 'Off', notify: 'Notice', block: 'Block' };
  const hasStore = () => typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  async function load() {
    if (!hasStore()) return M.guards(null);
    const { guards } = await chrome.storage.local.get('guards');
    return M.guards(guards);
  }
  async function save(id, mode) {
    const { guards = {} } = await chrome.storage.local.get('guards');
    guards[id] = mode;
    await chrome.storage.local.set({ guards });
  }
  async function reset() { await chrome.storage.local.set({ guards: {} }); }

  /** A three-way (or two-way) radio group. onChange(mode) runs after the choice is saved. */
  function control(sig, mode, onChange) {
    const el = document.createElement('div');
    el.className = 'mode';
    el.setAttribute('role', 'radiogroup');
    el.setAttribute('aria-label', `${sig.label}: what Sophr does`);
    const set = (m) => { el.dataset.value = m; for (const b of el.children) { const on = b.dataset.mode === m; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; } };
    for (const m of M.modesOf(sig)) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.mode = m; b.textContent = LABEL[m]; b.setAttribute('role', 'radio');
      b.onclick = async () => { set(m); await save(sig.id, m); if (onChange) onChange(m); };
      b.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        const bs = [...el.children], i = bs.indexOf(b), n = bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length];
        e.preventDefault(); n.focus(); n.click();
      };
      el.appendChild(b);
    }
    set(mode);
    return el;
  }

  root.SophrGuards = { load, save, reset, control, LABEL, hasStore };
})(typeof globalThis !== 'undefined' ? globalThis : this);
