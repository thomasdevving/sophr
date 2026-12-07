/* Sophr page hook (runs in the page's MAIN world at document_start).
 * Wraps the signing methods of Solana wallets so Sophr can look at a transaction *before* the wallet
 * asks for a signature. It never changes or signs anything: it either lets the original call through
 * or rejects it when the user presses "Cancel buy" on the Sophr card.
 * Covered: Wallet Standard wallets (Phantom, Solflare, Backpack, ... as used by Jupiter, Raydium and
 * most dApps, by the event and by the older navigator.wallets route) and the legacy injected providers
 * (window.solana, phantom, solflare, backpack, okx, trust, coin98, exodus, brave, glow), including request().
 * Talks to the content script over a private MessagePort, so page scripts cannot answer for Sophr.
 * Fails open: if the content script stops answering (no heartbeat for 6 s), or anything goes wrong, the
 * original call proceeds. While a card is on screen the content script keeps beating, so the buy waits.
 */
(() => {
  'use strict';
  if (window.__tiltHooked) return;
  Object.defineProperty(window, '__tiltHooked', { value: true });
  const TAG = '__tilt';
  const pending = new Map();
  const rid = () => { const a = new Uint32Array(2); crypto.getRandomValues(a); return a[0].toString(36) + a[1].toString(36); };

  // ---------- private channel. The content script posts a MessagePort at document_start, before any page script
  // runs; this capture listener was registered first, takes the first one and stops the event there.
  let port = null;
  const queued = [];
  const toContent = (m) => (port ? port.postMessage(m) : queued.push(m));
  function onPort(e) {
    if (port || e.source !== window || !e.data || e.data[TAG] !== 'port' || !e.ports || !e.ports[0]) return;
    e.stopImmediatePropagation();
    port = e.ports[0];
    port.onmessage = (m) => {
      const d = m.data || {}, p = pending.get(d.id);
      if (!p) return;
      if (d.type === 'alive') p.seen = Date.now();
      else if (d.type === 'result') { pending.delete(d.id); p.resolve(d.allow !== false); }
    };
    window.removeEventListener('message', onPort, true);
    queued.splice(0).forEach((m) => port.postMessage(m));
  }
  window.addEventListener('message', onPort, true);

  // fail open when the content script goes quiet (extension reloaded, page torn down, ...)
  setInterval(() => {
    const now = Date.now();
    for (const [id, p] of pending) if (now - p.seen > 6000) { pending.delete(id); p.resolve(true); }
  }, 1000);

  function ask(payload) {
    return new Promise((resolve) => {
      if (!port) return resolve(true);          // no content script in this frame: nothing to ask
      const id = rid();
      pending.set(id, { resolve, seen: Date.now() });
      port.postMessage({ type: 'check', id, payload });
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
  function unb58(str) {
    let n = 0n;
    for (const c of str) { const i = B58.indexOf(c); if (i < 0) throw new Error('not base58'); n = n * 58n + BigInt(i); }
    const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
    for (const c of str) { if (c === '1') out.unshift(0); else break; }
    return new Uint8Array(out);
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
      if (typeof tx === 'string') return keysFromWire(unb58(tx));            // request() params carry base58 transactions
      if (tx && tx.message && tx.message.staticAccountKeys) return tx.message.staticAccountKeys.map((k) => k.toBase58());
      if (tx && typeof tx.compileMessage === 'function') return tx.compileMessage().accountKeys.map((k) => k.toBase58());
      if (tx && typeof tx.serialize === 'function') return keysFromWire(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
    } catch (e) { /* ignore */ }
    return [];
  }
  const addrOf = (a) => { try { return a && (a.address || (a.publicKey && a.publicKey.toBase58 && a.publicKey.toBase58()) || (a.toBase58 && a.toBase58())); } catch (e) { return null; } };
  const announce = (w) => { if (w) toContent({ type: 'wallet', wallet: String(w) }); };

  // a wallet's standard feature often calls its own legacy provider: that inner call is the same transaction,
  // checked a moment ago and still being signed, so it goes straight through instead of showing a second card.
  // Only while the outer call runs: the next buy is checked again.
  const inFlight = new Map();
  async function guard(txs, wallet, run) {
    const keys = [...new Set(txs.flatMap(keysFromTx))], sig = keys.slice().sort().join(',');
    if (sig && inFlight.get(sig) > 0) return run();
    let allow = true;
    try { allow = await ask({ keys, wallet }); } catch (e) { allow = true; }
    if (!allow) { const err = new Error('Sophr: buy cancelled by you'); err.code = 4001; throw err; }
    if (!sig) return run();
    inFlight.set(sig, (inFlight.get(sig) || 0) + 1);
    try { return await run(); } finally { const n = inFlight.get(sig) - 1; if (n > 0) inFlight.set(sig, n); else inFlight.delete(sig); }
  }

  // ---------- Wallet Standard
  const wrapped = new WeakMap();
  function wrapFeatures(wallet, features) {
    if (wrapped.has(features)) return wrapped.get(features);
    const out = { ...features };
    const acct = () => addrOf(wallet.accounts && wallet.accounts[0]);
    const who = (inputs) => addrOf(inputs[0] && inputs[0].account) || acct();
    const f1 = features['solana:signAndSendTransaction'];
    if (f1 && f1.signAndSendTransaction) out['solana:signAndSendTransaction'] = { ...f1, signAndSendTransaction: (...inputs) => guard(inputs.map((i) => i.transaction), who(inputs), () => f1.signAndSendTransaction(...inputs)) };
    const f2 = features['solana:signTransaction'];
    if (f2 && f2.signTransaction) out['solana:signTransaction'] = { ...f2, signTransaction: (...inputs) => guard(inputs.map((i) => i.transaction), who(inputs), () => f2.signTransaction(...inputs)) };
    const f4 = features['solana:signAndSendAllTransactions'];
    if (f4 && f4.signAndSendAllTransactions) out['solana:signAndSendAllTransactions'] = { ...f4, signAndSendAllTransactions: (inputs, ...r) => guard((inputs || []).map((i) => i.transaction), who(inputs || []), () => f4.signAndSendAllTransactions(inputs, ...r)) };
    const f3 = features['standard:connect'];
    if (f3 && f3.connect) out['standard:connect'] = { ...f3, connect: async (...a) => { const r = await f3.connect(...a); announce(addrOf(r && r.accounts && r.accounts[0]) || acct()); return r; } };
    wrapped.set(features, out);
    return out;
  }
  const proxies = new WeakMap();   // one proxy per wallet, so an app that dedupes by identity sees one wallet
  function wrapWallet(w) {
    if (!w || (typeof w !== 'object' && typeof w !== 'function')) return w;
    if (proxies.has(w)) return proxies.get(w);
    try { if (w.__tilt) return w; } catch (e) { return w; }
    const px = new Proxy(w, {
      get(t, p) {
        if (p === '__tilt') return true;
        const v = Reflect.get(t, p, t);
        try {
          // a frozen property must be returned as is (Proxy invariant); then the wallet is used unwrapped
          const d = Object.getOwnPropertyDescriptor(t, p);
          if (d && !d.configurable && 'value' in d && !d.writable) return v;
          if (p === 'features' && v) return wrapFeatures(t, v);
          return typeof v === 'function' ? v.bind(t) : v;
        } catch (e) { return v; }
      },
    });
    proxies.set(w, px);
    return px;
  }
  const wrapApi = (api) => (api && api.register ? { ...api, register: (...ws) => api.register(...ws.map(wrapWallet)) } : api);
  const wrapCb = (cb) => (typeof cb === 'function' && !cb.__tiltCb ? Object.assign((api) => cb(wrapApi(api)), { __tiltCb: true }) : cb);

  // app side: listeners for wallets announcing themselves. Calls go to EventTarget.prototype at call time, so
  // libraries that patch it later (zone.js, error trackers) still see window listeners.
  const proto = EventTarget.prototype, seenL = new WeakMap();
  window.addEventListener = function (type, listener, opts) {
    if (type === 'wallet-standard:register-wallet' && typeof listener === 'function') {
      let l2 = seenL.get(listener);
      if (!l2) {
        l2 = function (ev) {
          const cb = ev.detail;
          const proxy = { detail: typeof cb === 'function' ? (api) => cb(wrapApi(api)) : cb, type: ev.type, target: ev.target, stopImmediatePropagation: () => ev.stopImmediatePropagation(), preventDefault: () => ev.preventDefault() };
          return listener.call(this, proxy);
        };
        seenL.set(listener, l2);
      }
      return proto.addEventListener.call(this || window, type, l2, opts);
    }
    return proto.addEventListener.call(this || window, type, listener, opts);
  };
  window.removeEventListener = function (type, listener, opts) {
    return proto.removeEventListener.call(this || window, type, (type === 'wallet-standard:register-wallet' && seenL.get(listener)) || listener, opts);
  };
  // app side: the app announcing it is ready (wallets then call api.register)
  window.dispatchEvent = function (ev) {
    if (ev && ev.type === 'wallet-standard:app-ready' && ev.detail && ev.detail.register) {
      return proto.dispatchEvent.call(this || window, new CustomEvent('wallet-standard:app-ready', { detail: wrapApi(ev.detail) }));
    }
    return proto.dispatchEvent.call(this || window, ev);
  };
  // the older route: wallets push callbacks onto navigator.wallets before the app is there to read them
  function wrapQueue(q) {
    if (!q || q.__tiltQ) return q;
    try {
      if (Array.isArray(q)) for (let i = 0; i < q.length; i++) q[i] = wrapCb(q[i]);
      const push = q.push;
      if (typeof push === 'function' && !Object.isFrozen(q)) {
        Object.defineProperty(q, 'push', { value: function (...cbs) { return push.apply(this, cbs.map(wrapCb)); }, configurable: true, writable: true });
        Object.defineProperty(q, '__tiltQ', { value: true });
      }
    } catch (e) { /* frozen: leave it */ }
    return q;
  }
  try {
    let q = wrapQueue(navigator.wallets);
    Object.defineProperty(navigator, 'wallets', { configurable: true, enumerable: true, get: () => q, set: (v) => { q = wrapQueue(v); } });
  } catch (e) { /* not configurable here */ }

  // ---------- legacy providers
  const SIGN = { signTransaction: 1, signAndSendTransaction: 1, signAllTransactions: 1, signAndSendAllTransactions: 1 };
  const txsOfParams = (pr) => (pr ? [].concat(pr.message || [], pr.messages || [], pr.transaction || [], pr.transactions || []) : []);
  function wrapLegacy(p) {
    if (!p || typeof p !== 'object') return;
    try { if (p.__tiltLegacy) return; } catch (e) { return; }
    try {
      const st = p.signTransaction && p.signTransaction.bind(p);
      const sa = p.signAllTransactions && p.signAllTransactions.bind(p);
      const ss = p.signAndSendTransaction && p.signAndSendTransaction.bind(p);
      const sss = p.signAndSendAllTransactions && p.signAndSendAllTransactions.bind(p);
      const rq = p.request && p.request.bind(p);
      const who = () => addrOf(p.publicKey);
      if (st) p.signTransaction = (tx, ...r) => guard([tx], who(), () => st(tx, ...r));
      if (sa) p.signAllTransactions = (txs, ...r) => guard(txs || [], who(), () => sa(txs, ...r));
      if (ss) p.signAndSendTransaction = (tx, ...r) => guard([tx], who(), () => ss(tx, ...r));
      if (sss) p.signAndSendAllTransactions = (txs, ...r) => guard(txs || [], who(), () => sss(txs, ...r));
      if (rq) p.request = (args, ...r) => (args && SIGN[args.method] ? guard(txsOfParams(args.params), who(), () => rq(args, ...r)) : rq(args, ...r));
      if (p.on) p.on('connect', () => announce(who()));
      Object.defineProperty(p, '__tiltLegacy', { value: true });
    } catch (e) { /* frozen provider: cannot be wrapped */ }
  }
  const providers = () => {
    const w = window, out = [w.solana, w.solflare, w.backpack, w.braveSolana, w.glowSolana];
    try { out.push(w.phantom && w.phantom.solana, w.okxwallet && w.okxwallet.solana, w.trustwallet && w.trustwallet.solana, w.coin98 && w.coin98.sol, w.exodus && w.exodus.solana); } catch (e) { /* getter threw */ }
    return out;
  };
  // wallets inject late and sometimes replace each other's provider: look often at first, then every 2 s for a minute
  let tries = 0;
  const poll = () => { providers().forEach(wrapLegacy); tries++; if (tries < 40) setTimeout(poll, 250); else if (tries < 70) setTimeout(poll, 2000); };
  poll();
})();
