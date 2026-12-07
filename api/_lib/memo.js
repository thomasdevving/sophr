/* Adds a Memo instruction to a serialized, unsigned v0 transaction (the swap Jupiter builds), without a Solana
 * library. Used by the Sophr Blink: when you buy anyway, your reason goes onchain with the buy.
 *
 * A v0 message indexes its accounts as [static keys][lookup-table writable][lookup-table readonly]. The Memo program
 * is added as the last static key (read-only, not a signer, which is where such keys belong), so every index that
 * pointed into a lookup table moves up by one. Returns null when the result would not fit in a transaction. */
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const COMPUTE_BUDGET = 'ComputeBudget111111111111111111111111111111';
// the swap's compute limit was sized for the swap alone; a memo of up to ~100 bytes costs under 50k units
const MEMO_UNITS = 80000;
const MAX_TX = 1232;
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function b58decode(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) throw new Error('bad base58'); n = n * 58n + BigInt(i); }
  const out = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c !== '1') break; out.unshift(0); }
  return Uint8Array.from(out);
}
function readLen(b, o) {   // compact-u16
  let v = 0, s = 0, i = 0;
  for (;;) { const x = b[o + i++]; v |= (x & 0x7f) << s; if (!(x & 0x80)) break; s += 7; }
  return [v, i];
}
function writeLen(v) { const out = []; do { let x = v & 0x7f; v >>= 7; if (v) x |= 0x80; out.push(x); } while (v); return out; }

/** Parses a wire transaction into its parts (signatures, header, keys, blockhash, instructions, lookup tables). */
function parse(buf) {
  const b = Uint8Array.from(buf);
  let o = 0;
  const [nSig, a] = readLen(b, o); o += a;
  const sigs = b.slice(o, o + 64 * nSig); o += 64 * nSig;
  if (!(b[o] & 0x80) || (b[o] & 0x7f) !== 0) throw new Error('not a v0 message');
  o += 1;
  const header = [b[o], b[o + 1], b[o + 2]]; o += 3;
  const [nKeys, c] = readLen(b, o); o += c;
  const keys = []; for (let i = 0; i < nKeys; i++) { keys.push(b.slice(o, o + 32)); o += 32; }
  const blockhash = b.slice(o, o + 32); o += 32;
  const [nIx, d] = readLen(b, o); o += d;
  const ixs = [];
  for (let i = 0; i < nIx; i++) {
    const program = b[o++];
    const [na, e] = readLen(b, o); o += e;
    const accounts = Array.from(b.slice(o, o + na)); o += na;
    const [nd, f] = readLen(b, o); o += f;
    const data = b.slice(o, o + nd); o += nd;
    ixs.push({ program, accounts, data });
  }
  const [nLut, g] = readLen(b, o); o += g;
  const luts = [];
  for (let i = 0; i < nLut; i++) {
    const key = b.slice(o, o + 32); o += 32;
    const [nw, h] = readLen(b, o); o += h; const w = Array.from(b.slice(o, o + nw)); o += nw;
    const [nr, j] = readLen(b, o); o += j; const r = Array.from(b.slice(o, o + nr)); o += nr;
    luts.push({ key, w, r });
  }
  if (o !== b.length) throw new Error('trailing bytes');
  return { nSig, sigs, header, keys, blockhash, ixs, luts };
}

function serialize(t) {
  const out = [...writeLen(t.nSig), ...t.sigs, 0x80, ...t.header, ...writeLen(t.keys.length)];
  for (const k of t.keys) out.push(...k);
  out.push(...t.blockhash, ...writeLen(t.ixs.length));
  for (const ix of t.ixs) out.push(ix.program, ...writeLen(ix.accounts.length), ...ix.accounts, ...writeLen(ix.data.length), ...ix.data);
  out.push(...writeLen(t.luts.length));
  for (const l of t.luts) out.push(...l.key, ...writeLen(l.w.length), ...l.w, ...writeLen(l.r.length), ...l.r);
  return Uint8Array.from(out);
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** base64 transaction in, base64 transaction with the memo out (null if it would not fit). */
function addMemo(txBase64, text) {
  const t = parse(Buffer.from(txBase64, 'base64'));
  const memo = b58decode(MEMO_PROGRAM);
  let idx = t.keys.findIndex((k) => same(k, memo));
  if (idx < 0) {
    idx = t.keys.length;
    const S = t.keys.length;
    for (const ix of t.ixs) { if (ix.program >= S) ix.program += 1; ix.accounts = ix.accounts.map((a) => (a >= S ? a + 1 : a)); }
    t.keys.push(memo);
    t.header[2] += 1;   // one more read-only key that does not sign
  }
  t.ixs.push({ program: idx, accounts: [], data: Uint8Array.from(Buffer.from(text, 'utf8')) });
  // raise SetComputeUnitLimit (instruction 2, u32 little-endian) so the memo has room to run, and lower
  // SetComputeUnitPrice (instruction 3, u64 micro-lamports per unit) to match, so the priority fee (price × limit)
  // stays what Jupiter set and never goes past its cap
  const cb = b58decode(COMPUTE_BUDGET), cbIdx = t.keys.findIndex((k) => same(k, cb));
  const lim = t.ixs.find((ix) => ix.program === cbIdx && ix.data[0] === 2 && ix.data.length === 5);
  if (lim) {
    const d = Buffer.from(lim.data), before = d.readUInt32LE(1), units = Math.min(1400000, before + MEMO_UNITS);
    d.writeUInt32LE(units, 1); lim.data = Uint8Array.from(d);
    const price = t.ixs.find((ix) => ix.program === cbIdx && ix.data[0] === 3 && ix.data.length === 9);
    if (price && units > before) {
      const p = Buffer.from(price.data);
      p.writeBigUInt64LE((p.readBigUInt64LE(1) * BigInt(before)) / BigInt(units), 1); price.data = Uint8Array.from(p);
    }
  }
  const out = serialize(t);
  return out.length > MAX_TX ? null : Buffer.from(out).toString('base64');
}

module.exports = { addMemo, parse, serialize, b58decode, MEMO_PROGRAM };
