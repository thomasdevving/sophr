/* A swap signed in Phantom for the bot, from send to outcome (api/wallet.js). Its record is saved under the
 * transaction's signature (known before sending) before anything is sent, so the signature is never lost. After
 * that each look only moves its state on:
 *   sending -> sent (an RPC took it: not an outcome yet) -> confirmed | failed | dropped (never landed); error = refused
 * One request follows it until its deadline; any later one (a reload, the status page, the watcher's cron run)
 * picks it up from the record. The chat hears "sent, confirming" at most once and the outcome once. */
const KV = require('./kv.js');
const tg = require('./telegram.js');
const { clean } = require('./jup.js');

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const KEY = (sig) => `sophr:tg:tx:${sig}`, QUEUE = 'sophr:tg:txq', TTL = 86400;
const FINAL = new Set(['confirmed', 'failed', 'dropped', 'error']);
const LOST_AFTER = 3 * 60000;   // a swap's blockhash lasts about a minute: not seen 3 minutes after the send, it never landed
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const solscan = (sig) => `https://solscan.io/tx/${sig}`;

/** One RPC call that ends by `until` at the latest. */
async function rpc(method, params, until) {
  const left = until - Date.now();
  if (left < 300) throw new Error('out of time');
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(Math.min(8000, left)) });
  return r.json();
}
/** Why the RPC refused the transaction, in words (from the message, the error code or the simulation's logs). */
function refusal(error) {
  const d = error.data || {}, err = JSON.stringify(d.err || ''), m = [error.message, err, ...(d.logs || []).slice(-6)].join(' ');
  if (/blockhash ?not ?found|block height exceeded/i.test(m)) return 'The swap expired before it was sent (a swap lasts about a minute). Tap the amount again for a fresh one.';
  if (/insufficient (funds|lamports)|no record of a prior credit|InvalidAccountForFee|AccountNotFound|InsufficientFunds/i.test(m)) return 'Not enough SOL in the wallet for this buy and its fees.';
  if (/0x1771|6001|slippage/i.test(m)) return 'The price moved past the slippage limit before it was sent.';
  return `Solana's check of the swap failed (${clean(err.replace(/"/g, '') || error.message, 80)}).`;
}

async function get(sig) { const v = await KV.cmd('GET', KEY(sig)); return v ? JSON.parse(v) : null; }
const put = (rec) => KV.pipeline([['SET', KEY(rec.sig), JSON.stringify(rec), 'EX', TTL], FINAL.has(rec.state) ? ['SREM', QUEUE, rec.sig] : ['SADD', QUEUE, rec.sig]]);

/** Looks at the signature until it has an outcome or `until` comes (once: a single look). Moves rec.state. */
async function follow(rec, until, once = false) {
  while (!FINAL.has(rec.state)) {
    const late = Date.now() - (rec.sentAt || rec.at) > LOST_AFTER;
    let v;
    try {
      const s = await rpc('getSignatureStatuses', [[rec.sig], { searchTransactionHistory: late }], until);
      v = s && s.result && s.result.value && s.result.value[0];
    } catch (e) { break; }   // no answer in time: the next look goes on from here
    if (v && v.err) rec.state = 'failed';
    else if (v && (v.confirmationStatus === 'confirmed' || v.confirmationStatus === 'finalized')) rec.state = 'confirmed';
    else if (v) rec.state = 'sent';   // seen onchain, not confirmed yet
    else if (late) rec.state = 'dropped';
    if (once || FINAL.has(rec.state) || until - Date.now() < 2000) break;
    await sleep(1500);
  }
  return rec;
}

/** Tells the chat, once per stage: "sent, confirming" while there is no outcome, then the outcome. */
async function tell(rec, ms) {
  if (!rec.chat) return;
  const stage = FINAL.has(rec.state) ? 'end' : 'sent', k = `sophr:tg:txt:${rec.sig}:${stage}`;
  if ((await KV.cmd('SET', k, '1', 'EX', TTL, 'NX').catch(() => null)) !== 'OK') return;
  const what = esc(rec.what), link = `<a href="${solscan(rec.sig)}">Solscan</a>`;
  const reason = rec.reason ? `\nYour reason is onchain with it: “${esc(clean(rec.reason, 80))}”` : '';
  const text = rec.state === 'error' ? `❌ <b>Not bought</b>: ${what}. ${esc(rec.error)} Nothing was spent.`
    : rec.state === 'failed' ? `❌ <b>The swap failed onchain</b>: ${what}. Often the price moved too fast. Only the network fee was spent. ${link}`
    : rec.state === 'dropped' ? `❌ <b>Not bought</b>: ${what}. The swap expired before it landed onchain. Nothing was spent. ${link}`
    : rec.state === 'confirmed' ? `✅ <b>Bought</b> ${what}. ${link}${reason}`
    : `Sent: ${what}. Confirming onchain, not final yet: ${link}. The bot posts the outcome here.`;
  const r = await tg.send(rec.chat, text, ms).catch(() => null);
  if (!(r && r.ok)) await KV.cmd('DEL', k).catch(() => {});   // not taken: the next look tells it again
}

/** Saves the record under `sig`, sends `raw` once (a second call for the same signature never sends again), then
 * follows it until `until`. meta: { chat, what, reason }. Returns the record. */
async function track(raw, sig, meta, until) {
  let rec = { sig, state: 'sending', at: Date.now(), ...meta };
  if ((await KV.cmd('SET', KEY(sig), JSON.stringify(rec), 'EX', TTL, 'NX')) === 'OK') {
    await KV.cmd('SADD', QUEUE, sig).catch(() => {});
    try {
      const r = await rpc('sendTransaction', [Buffer.from(raw).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }], until);
      if (r.error) Object.assign(rec, { state: 'error', error: refusal(r.error) });
      else Object.assign(rec, { state: 'sent', sentAt: Date.now() });
    } catch (e) { /* no answer in time: it may have gone out; the status looks find out */ }
    await put(rec).catch(() => {});
  } else rec = (await get(sig)) || rec;
  return settle(rec, until);
}
/** Picks up a record (a reload, the status page): follows it until `until`, saves, tells the chat. */
async function settle(rec, until, once = false) {
  const was = rec.state;
  // leave time to save and to tell the chat before the deadline
  if (!FINAL.has(rec.state)) await follow(rec, until - 3000, once);
  if (rec.state !== was) await put(rec).catch(() => {});
  await tell(rec, until - Date.now());
  return rec;
}
async function resume(sig, until) { const rec = await get(sig); return rec ? settle(rec, until) : null; }
/** For the watcher's cron run: one look at each swap still without an outcome, until `until`. */
async function sweep(until, max = 50) {
  let n = 0;
  for (const sig of ((await KV.cmd('SMEMBERS', QUEUE)) || []).slice(0, max)) {
    if (until - Date.now() < 4000) break;
    const rec = await get(sig);
    if (!rec || FINAL.has(rec.state)) { await KV.cmd('SREM', QUEUE, sig); continue; }
    await settle(rec, Math.min(until, Date.now() + 8000), true);
    n++;
  }
  return n;
}

module.exports = { track, settle, resume, sweep, get, follow, refusal, FINAL, solscan, LOST_AFTER };
