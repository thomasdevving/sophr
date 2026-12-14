/* Phantom deeplinks for buying from the Telegram bot (https://docs.phantom.com/phantom-deeplinks).
 *
 * Connect: Phantom gives the bot your public address and a session. Each buy then asks Phantom to sign one Jupiter
 * swap: you approve or reject it in Phantom, and the bot sends the signed transaction. Sophr never sees a key.
 *
 * Phantom encrypts with NaCl box (x25519 + XSalsa20-Poly1305). The bot's encryption key for a chat is derived from a
 * server secret, so it is never stored: the store holds only Phantom's public encryption key and the session, and
 * those alone cannot ask Phantom for anything. Links the bot hands out carry an HMAC, so nobody can forge one for
 * another chat or change its amount. A buy link also names the wallet that was checked, the verdict and the chat's
 * session version (sv, new on every connect, disconnect and wallet change): a link made for wallet A, or before a
 * reconnect, no longer buys. */
const crypto = require('crypto');
const nacl = require('tweetnacl');
const { b58decode } = require('./memo.js');

const SITE = 'https://sophr.vercel.app';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58encode(bytes) {
  let n = 0n;
  for (const x of bytes) n = n * 256n + BigInt(x);
  let s = '';
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of bytes) { if (x !== 0) break; s = '1' + s; }
  return s;
}

const secret = () => {
  const s = process.env.SOPHR_LINK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!s) throw new Error('no link secret');
  return s;
};
const hmac = (label, text) => crypto.createHmac('sha256', secret()).update(label + '\n' + text).digest();

/** The bot's x25519 key pair for one chat, the same every time. */
function dappKeys(chat) { return nacl.box.keyPair.fromSecretKey(Uint8Array.from(hmac('phantom-key', String(chat)))); }
function shared(chat, phantomPk) { return nacl.box.before(b58decode(phantomPk), dappKeys(chat).secretKey); }
/** { nonce, payload } base58, for a request to Phantom */
function encrypt(obj, key) {
  const nonce = nacl.randomBytes(24);
  return { nonce: b58encode(nonce), payload: b58encode(nacl.box.after(Buffer.from(JSON.stringify(obj)), nonce, key)) };
}
/** Phantom's answer (base58 data + nonce) as an object, or null if it does not open with this key. */
function decrypt(data, nonce, key) {
  try {
    const out = nacl.box.open.after(b58decode(data), b58decode(nonce), key);
    return out ? JSON.parse(Buffer.from(out).toString('utf8')) : null;
  } catch (e) { return null; }
}

// a link of ours: its fields, an expiry and a signature over both. a action, c chat, m token, x amount, f flag,
// r reason, w checked wallet, v session version, k verdict ('ok', 'chase', 'na' = no verdict), g signature, t expiry
const FIELDS = ['a', 'c', 'm', 'x', 'f', 'r', 'w', 'v', 'k', 'g', 't'];
const sigOf = (q) => hmac('link', FIELDS.map((k) => `${k}=${q[k] ?? ''}`).join('&')).toString('base64url').slice(0, 24);
function link(q, ttlMs) {
  const p = { ...q, t: String(Date.now() + ttlMs) };
  for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') delete p[k];
  return `${SITE}/api/wallet?` + new URLSearchParams({ ...p, s: sigOf(p) });
}
/** 'ok', 'old' or 'bad' for the query of a link we made */
function check(q) {
  const s = String(q.s || ''), want = sigOf(q);
  if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return 'bad';
  return Number(q.t) > Date.now() ? 'ok' : 'old';
}

const MIN = 60000;
const connectLink = (chat) => link({ a: 'connect', c: String(chat) }, 15 * MIN);
/** A buy button: a fresh swap is built when it is opened, for a check that is at most 15 minutes old, made for
 * `bind` = { wallet, sv, verdict } (the wallet checked, the chat's session version, the verdict). */
const buyLink = (chat, mint, amount, flag, reason, bind = {}) =>
  link({ a: 'buy', c: String(chat), m: mint, x: String(amount), f: flag, r: reason, w: bind.wallet, v: bind.sv, k: bind.verdict }, 15 * MIN);
/** A new session version for a chat: links signed under the old one stop working. */
const newSession = () => crypto.randomBytes(6).toString('base64url');

/** Phantom's connect deeplink; Phantom comes back to `back` with the address and session. */
function connectUrl(chat, back) {
  return 'https://phantom.com/ul/v1/connect?' + new URLSearchParams({
    app_url: SITE, dapp_encryption_public_key: b58encode(dappKeys(chat).publicKey), redirect_link: back, cluster: 'mainnet-beta' });
}
/** Phantom's signTransaction deeplink for one base64 transaction. */
function signUrl(chat, phantom, txBase64, back) {
  const { nonce, payload } = encrypt({ transaction: b58encode(Buffer.from(txBase64, 'base64')), session: phantom.session }, shared(chat, phantom.pk));
  return 'https://phantom.com/ul/v1/signTransaction?' + new URLSearchParams({
    dapp_encryption_public_key: b58encode(dappKeys(chat).publicKey), nonce, redirect_link: back, payload });
}

module.exports = { b58encode, dappKeys, shared, encrypt, decrypt, link, check, connectLink, buyLink, newSession, connectUrl, signUrl, SITE };
