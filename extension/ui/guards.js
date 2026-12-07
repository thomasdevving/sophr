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

  /** What your own history suggests for a signal, or null without closed buys to go on. Nothing is applied until
   * you press "Use suggestions". Block only where blocking cleared the 60% bar for wallets with a history like
   * yours (research/results: personal_oos, calm_chase); Off only when your own buys like this made money. */
  const BAR = 0.6, MIN_OFF = 10;
  const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
  function suggest(sig, p, P) {
    if (!p || !p.closed) return null;
    const modes = M.modesOf(sig), can = (m) => modes.includes(m);
    if (p.costYou && can('block') && P && P.beat >= BAR)
      return { mode: 'block', why: 'it cost you, and blocking it cleared the 60% bar for wallets like yours' };
    if (p.costYou) return { mode: 'notify', why: 'it cost you, but blocking it did not clear the 60% bar' };
    if (sig.blocked) return { mode: 'block', why: 'switching wallets like yours to Notice did not pass our test' };
    if (p.closed >= MIN_OFF && p.usd > 0 && p.lost * 2 < p.closed && can('off'))
      return { mode: 'off', why: `your ${p.closed} buys like this made ${usd(p.usd)} in total` };
    return { mode: 'notify', why: 'your record gives no reason to change the default' };
  }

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
        const K = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: 'first', End: 'last' };
        if (!(e.key in K)) return;
        const bs = [...el.children], i = bs.indexOf(b), k = K[e.key];
        const n = k === 'first' ? bs[0] : k === 'last' ? bs[bs.length - 1] : bs[(i + k + bs.length) % bs.length];
        e.preventDefault(); n.focus(); n.click();
      };
      el.appendChild(b);
    }
    set(mode);
    return el;
  }

  root.SophrGuards = { load, save, reset, control, suggest, LABEL, hasStore };
})(typeof globalThis !== 'undefined' ? globalThis : this);
