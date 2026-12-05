/* Sophr page hook (runs in the page's MAIN world at document_start).
 * Wraps the signing methods of Solana wallets so Sophr can look at a transaction *before* the wallet
 * asks for a signature. It never changes or signs anything: it either lets the original call through
 * or rejects it when the user presses "Cancel buy" on the Sophr card.
 * Covered: Wallet Standard wallets (Phantom, Solflare, Backpack, ... as used by Jupiter, Raydium and
 * most dApps) and the legacy window.solana / window.phantom.solana providers.
 * Fails open: if Sophr cannot decide within 8 s, or anything goes wrong, the original call proceeds.
 */
(() => {
  'use strict';
  if (window.__tiltHooked) return;
  window.__tiltHooked = true;
  const TAG = '__tilt';
  let seq = 0;
  const pending = new Map();

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data[TAG] !== 'result') return;
    const p = pending.get(e.data.id);
    if (p) { pending.delete(e.data.id); p(e.data.allow !== false); }
  });

  function ask(payload) {
    return new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, resolve);
      window.postMessage({ [TAG]: 'check', id, payload }, '*');
      // if the content script never answers (extension reloaded, etc.), fail open after 60 s
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve(true); } }, 60000);
    });
  }

  // ---------- transaction parsing (static account keys only; no network)
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function b58(bytes) {
    let n = 0n; for (const b of bytes) n = (n << 8n) + BigInt(b);
    let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
    for (const b of bytes) { if (b === 0) s = '1' + s; else break; }
    return s;
  }
  function shortvec(buf, o) { let len = 0, size = 0; for (;;) { const b = buf[o + size]; len |= (b & 0x7f) << (7 * size); size++; if (!(b & 0x80)) break; } return [len, size]; }
  function keysFromWire(buf) {
    try {
      let [nsig, s] = shortvec(buf, 0); let o = s + nsig * 64;
      if (buf[o] & 0x80) o += 1;          // versioned message prefix
      o += 3;                              // header
      const [nkeys, s2] = shortvec(buf, o); o += s2;
      const keys = [];
      for (let i = 0; i < nkeys && o + 32 <= buf.length; i++, o += 32) keys.push(b58(buf.subarray(o, o + 32)));
      return keys;
    } catch (e) { return []; }
  }
  function keysFromTx(tx) {
    try {
      if (tx instanceof Uint8Array) return keysFromWire(tx);
      if (tx && tx.message && tx.message.staticAccountKeys) return tx.message.staticAccountKeys.map((k) => k.toBase58());
      if (tx && typeof tx.compileMessage === 'function') return tx.compileMessage().accountKeys.map((k) => k.toBase58());
      if (tx && typeof tx.serialize === 'function') return keysFromWire(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
    } catch (e) { /* ignore */ }
    return [];
  }
  const addrOf = (a) => { try { return a && (a.address || (a.publicKey && a.publicKey.toBase58 && a.publicKey.toBase58()) || (a.toBase58 && a.toBase58())); } catch (e) { return null; } };

  async function guard(txs, wallet, run) {
    const keys = [...new Set(txs.flatMap(keysFromTx))];
    let allow = true;
    try { allow = await ask({ keys, wallet, url: location.href }); } catch (e) { allow = true; }
    if (!allow) { const err = new Error('Sophr: buy cancelled by you'); err.code = 4001; throw err; }
    return run();
  }

  // ---------- Wallet Standard
  const wrapped = new WeakMap();
  function wrapFeatures(wallet, features) {
    if (wrapped.has(features)) return wrapped.get(features);
    const out = { ...features };
    const acct = () => addrOf(wallet.accounts && wallet.accounts[0]);
    const f1 = features['solana:signAndSendTransaction'];
    if (f1 && f1.signAndSendTransaction) out['solana:signAndSendTransaction'] = { ...f1, signAndSendTransaction: (...inputs) => guard(inputs.map((i) => i.transaction), addrOf(inputs[0] && inputs[0].account) || acct(), () => f1.signAndSendTransaction(...inputs)) };
    const f2 = features['solana:signTransaction'];
    if (f2 && f2.signTransaction) out['solana:signTransaction'] = { ...f2, signTransaction: (...inputs) => guard(inputs.map((i) => i.transaction), addrOf(inputs[0] && inputs[0].account) || acct(), () => f2.signTransaction(...inputs)) };
    const f3 = features['standard:connect'];
    if (f3 && f3.connect) out['standard:connect'] = { ...f3, connect: async (...a) => { const r = await f3.connect(...a); const w = addrOf(r && r.accounts && r.accounts[0]) || acct(); if (w) window.postMessage({ [TAG]: 'wallet', wallet: w }, '*'); return r; } };
    wrapped.set(features, out);
    return out;
  }
  function wrapWallet(w) {
    if (!w || w.__tilt) return w;
    return new Proxy(w, {
      get(t, p) {
        if (p === '__tilt') return true;
        const v = Reflect.get(t, p, t);
        if (p === 'features' && v) return wrapFeatures(t, v);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  }
  const wrapApi = (api) => (api && api.register ? { ...api, register: (...ws) => api.register(...ws.map(wrapWallet)) } : api);

  // app side: listeners for wallets announcing themselves
  const addEL = window.addEventListener;
  window.addEventListener = function (type, listener, opts) {
    if (type === 'wallet-standard:register-wallet' && typeof listener === 'function') {
      const l2 = function (ev) {
        const cb = ev.detail;
        const proxy = { detail: typeof cb === 'function' ? (api) => cb(wrapApi(api)) : cb, type: ev.type, target: ev.target, stopImmediatePropagation: () => ev.stopImmediatePropagation(), preventDefault: () => ev.preventDefault() };
        return listener.call(this, proxy);
      };
      return addEL.call(this || window, type, l2, opts);
    }
    return addEL.call(this || window, type, listener, opts);
  };
  // app side: the app announcing it is ready (wallets then call api.register)
  const dispatch = window.dispatchEvent;
  window.dispatchEvent = function (ev) {
    if (ev && ev.type === 'wallet-standard:app-ready' && ev.detail && ev.detail.register) {
      const api = wrapApi(ev.detail);
      const ev2 = new CustomEvent('wallet-standard:app-ready', { detail: api });
      return dispatch.call(this || window, ev2);
    }
    return dispatch.call(this || window, ev);
  };

  // ---------- legacy providers
  function wrapLegacy(p) {
    if (!p || p.__tiltLegacy) return;
    try {
      const st = p.signTransaction && p.signTransaction.bind(p);
      const sa = p.signAllTransactions && p.signAllTransactions.bind(p);
      const ss = p.signAndSendTransaction && p.signAndSendTransaction.bind(p);
      const who = () => addrOf(p.publicKey);
      if (st) p.signTransaction = (tx, ...r) => guard([tx], who(), () => st(tx, ...r));
      if (sa) p.signAllTransactions = (txs, ...r) => guard(txs, who(), () => sa(txs, ...r));
      if (ss) p.signAndSendTransaction = (tx, ...r) => guard([tx], who(), () => ss(tx, ...r));
      if (p.on) p.on('connect', () => { const w = who(); if (w) window.postMessage({ [TAG]: 'wallet', wallet: w }, '*'); });
      p.__tiltLegacy = true;
    } catch (e) { /* frozen provider: skip */ }
  }
  let tries = 0;
  const poll = setInterval(() => {
    [window.solana, window.phantom && window.phantom.solana, window.solflare, window.backpack].forEach(wrapLegacy);
    if (++tries > 40) clearInterval(poll);
  }, 250);
})();
