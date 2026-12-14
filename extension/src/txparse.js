/* Sophr transaction reader: account keys, swap direction and a transaction id, from the bytes a dApp hands the
 * wallet. No network, no signing. Runs in the page's MAIN world just before src/inject.js, which takes it off the
 * window at once; Node (the tests) gets it as a module. */
(function (root) {
  'use strict';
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
  // the message bytes of a transaction (no signatures), from whatever shape the dApp hands the wallet
  function stripSigs(buf) { const [nsig, s] = shortvec(buf, 0); return buf.subarray(s + nsig * 64); }
  function msgOf(tx) {
    try {
      if (tx instanceof Uint8Array) return stripSigs(tx);
      if (typeof tx === 'string') return stripSigs(unb58(tx));            // request() params carry base58 transactions
      if (tx && tx.message && typeof tx.message.serialize === 'function') return new Uint8Array(tx.message.serialize());
      if (tx && typeof tx.serializeMessage === 'function') return new Uint8Array(tx.serializeMessage());
      if (tx && typeof tx.serialize === 'function') return stripSigs(new Uint8Array(tx.serialize({ requireAllSignatures: false, verifySignatures: false })));
    } catch (e) { /* ignore */ }
    return null;
  }
  /** Static account keys and compiled instructions of a message. Accounts from lookup tables are not known here. */
  function parseMsg(m) {
    let o = 0;
    if (m[o] & 0x80) o += 1;             // versioned message prefix
    o += 3;                               // header
    const [nkeys, s2] = shortvec(m, o); o += s2;
    const keys = [];
    for (let i = 0; i < nkeys && o + 32 <= m.length; i++, o += 32) keys.push(b58(m.subarray(o, o + 32)));
    o += 32;                              // recent blockhash
    const ix = [];
    const [nix, s3] = shortvec(m, o); o += s3;
    for (let i = 0; i < nix && o < m.length; i++) {
      const prog = m[o++];
      const [na, sa] = shortvec(m, o); o += sa; const acc = Array.from(m.subarray(o, o + na)); o += na;
      const [nd, sd] = shortvec(m, o); o += sd; const data = m.subarray(o, o + nd); o += nd;
      ix.push({ prog, acc, data });
    }
    return { keys, ix };
  }
  // swaps Sophr can read the direction of: Jupiter v6 routes, pump.fun and the pump.fun AMM. [in, out] are account
  // positions of the mints; -1 = not in the instruction (Jupiter's plain route names only the token you receive)
  const JUP = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', PAMM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
  const SOL_MINT = 'So11111111111111111111111111111111111111112';
  const SWAPS = {
    [JUP]: { e517cb977ae3ad2a: [-1, 5], c1209b3341d69c81: [7, 8], d033ef977b2bed5c: [5, 6], b0d169a89a7d453e: [7, 8] },
    [PUMP]: { '66063d1201daebea': ['sol', 2], '38fc74089edfcd5f': ['sol', 2], '33e685a4017f83ad': [2, 'sol'] },
    [PAMM]: { '66063d1201daebea': [4, 3], '33e685a4017f83ad': [3, 4] },
  };
  const hex = (d) => Array.from(d.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  /** The swaps in a message: { in, out } mints, null where unknown. */
  function swapsOf(m) {
    try {
      const { keys, ix } = parseMsg(m), out = [];
      const at = (x, p) => (p === 'sol' ? SOL_MINT : p >= 0 && x.acc[p] < keys.length ? keys[x.acc[p]] : null);
      for (const x of ix) {
        const lay = SWAPS[keys[x.prog]] && SWAPS[keys[x.prog]][hex(x.data)];
        if (lay) out.push({ in: at(x, lay[0]), out: at(x, lay[1]) });
      }
      return out;
    } catch (e) { return []; }
  }
  function keysFromTx(tx) {
    try {
      if (tx && tx.message && tx.message.staticAccountKeys) return tx.message.staticAccountKeys.map((k) => k.toBase58());
      const m = msgOf(tx);
      return m ? parseMsg(m).keys : [];
    } catch (e) { return []; }
  }
  // one id per distinct transaction (FNV-1a over the message bytes): two different swaps that share their accounts
  // are two requests; the same transaction handed from a wallet's standard feature to its own provider is one
  function idOf(m) { let h = 0x811c9dc5; for (const b of m) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + ':' + m.length; }
  // the signature a send returned, as base58 (Wallet Standard gives bytes, the legacy providers a string)
  function sigOf(r) {
    try {
      const x = Array.isArray(r) ? r[0] : r;
      const v = x && (x.signature || x);
      if (typeof v === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v)) return v;
      if (v instanceof Uint8Array && v.length === 64) return b58(v);
    } catch (e) { /* none */ }
    return null;
  }
  const api = { b58, unb58, msgOf, parseMsg, swapsOf, keysFromTx, idOf, sigOf, SWAPS, JUP, PUMP, PAMM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.__sophrTx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
