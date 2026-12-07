/* Buying from the Sophr Telegram bot with Phantom. The bot's buttons open these pages; Phantom comes back to them.
 *
 *   ?a=connect     a page with a button that opens Phantom's connect
 *   ?a=connected   Phantom's answer: your address and a session, saved for the chat
 *   ?a=buy         Jupiter builds a fresh swap for the connected wallet; a button opens it in Phantom to sign
 *   ?a=signed      Phantom's answer: the signed swap, which this sends to Solana; the bot posts the result
 *
 * Every link is signed by the bot (api/_lib/phantom.js) and expires. Sophr never signs and never sees a key: Phantom
 * shows you the swap and you approve or reject it there. */
const KV = require('./_lib/kv.js');
const T = require('./_lib/sophr.js');
const tg = require('./_lib/telegram.js');
const P = require('./_lib/phantom.js');
const { swap, swapWithMemo, clean } = require('./_lib/jup.js');

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const QUOTE = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const MIN = 60000;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
const solscan = (sig) => `https://solscan.io/tx/${sig}`;

const LIMIT = 30, WINDOW = 60000, hits = new Map();
function limited(ip, now = Date.now()) {
  const h = hits.get(ip);
  if (!h || now - h.start > WINDOW) { hits.set(ip, { start: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > LIMIT;
}

let botName = null;
async function backToChat() {
  if (!botName) { try { const r = await tg.call('getMe', {}); botName = r && r.result && r.result.username; } catch (e) { /* no name: plain text */ } }
  return botName ? `https://t.me/${botName}` : null;
}

function page(res, { title, body, button, tone = 'ok', script = '' }) {
  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-robots-tag', 'noindex');
  // nothing but this page's own style, fonts, icon and one inline script; no framing
  res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Sophr</title><meta name="robots" content="noindex"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<style>
@font-face{font-family:"Unbounded";src:url("/fonts/unbounded.woff2") format("woff2");font-weight:200 900;font-display:swap}
@font-face{font-family:"Chivo";src:url("/fonts/chivo.woff2") format("woff2");font-weight:100 900;font-display:swap}
:root{--bg:#040706;--line:rgba(255,255,255,.08);--text:#eef3ef;--muted:#a1b2a9;--faint:#82948b;--sophr:#3ee08f;--ink:#03140b;--amber:#f0a93e;--red:#f2625a}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:400 16px/1.55 "Chivo",-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:440px;margin:0 auto;padding:28px 22px 40px;min-height:100svh;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:9px;font:600 16px "Unbounded",sans-serif;color:var(--text);text-decoration:none}
.brand svg{width:15px;height:19px;color:var(--sophr)}
.card{margin:auto 0;padding:26px 0}
.tag{display:inline-block;font:600 12px/1 "Chivo",sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--sophr);margin-bottom:14px}
.warn .tag{color:var(--amber)}.bad .tag{color:var(--red)}
h1{font:600 26px/1.15 "Unbounded",sans-serif;letter-spacing:-.01em;margin:0 0 14px;text-wrap:balance}
p{margin:0 0 12px;color:var(--muted)}p b{color:var(--text);font-weight:600}
blockquote{margin:16px 0;padding:12px 14px;border-left:2px solid var(--amber);background:rgba(240,169,62,.08);color:var(--text);border-radius:0 10px 10px 0}
.btn{display:flex;align-items:center;justify-content:center;min-height:54px;margin-top:22px;border-radius:14px;background:var(--sophr);color:var(--ink);font:650 17px "Chivo",sans-serif;text-decoration:none;-webkit-tap-highlight-color:transparent}
.btn:active{transform:scale(.98)}
.small{font-size:13.5px;color:var(--faint);margin-top:16px}.small a{color:var(--muted)}
</style></head><body><main>
<a class="brand" href="/"><svg viewBox="0 0 60 76" aria-hidden="true"><g fill="currentColor"><path d="M0 27 Q0 25 1.85 24.23 L60 0 L60 13 L0 38 Z"/><path d="M0 50.5 L60 25.5 L60 36.5 Q60 38.5 58.15 39.27 L0 63.5 Z"/><path d="M17.5 68.7 L45.5 57 L45.5 67 L30.5 76 Z"/></g></svg>Sophr</a>
<div class="card ${tone}">${body}${button ? `<a class="btn" href="${esc(button.href)}">${esc(button.label)}</a>` : ''}</div>
</main>${script}</body></html>`);
}
async function back(res, tag, title, text, tone) {
  const chat = await backToChat();
  return page(res, { title, tone, body: `<span class="tag">${esc(tag)}</span><h1>${esc(title)}</h1>${text}`, button: chat ? { href: chat, label: 'Back to Telegram' } : null });
}
const old = (res) => back(res, 'Expired', 'This button is old', '<p>Buy buttons work for 15 minutes after a check, so the check is still fresh. Paste the token in the chat again.</p>', 'warn');

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) });
  return r.json();
}
/** Sends a signed transaction and waits up to ~15 s for it: 'confirmed', 'failed', 'pending', or an error text. */
async function sendSigned(raw) {
  const r = await rpc('sendTransaction', [Buffer.from(raw).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
  if (r.error) {
    // the reason is in the message, the error code or the program logs of the simulation
    const d = r.error.data || {}, err = JSON.stringify(d.err || ''), m = [r.error.message, err, ...(d.logs || []).slice(-6)].join(' ');
    if (/blockhash ?not ?found|block height exceeded/i.test(m)) return { error: 'The swap expired before it was sent (a swap lasts about a minute). Tap the amount again for a fresh one.' };
    if (/insufficient (funds|lamports)|no record of a prior credit|InvalidAccountForFee|AccountNotFound|InsufficientFunds/i.test(m)) return { error: 'Not enough SOL in the wallet for this buy and its fees.' };
    if (/0x1771|6001|slippage/i.test(m)) return { error: 'The price moved past the slippage limit before it was sent.' };
    return { error: `Solana's check of the swap failed (${clean(err.replace(/"/g, '') || r.error.message, 80)}).` };
  }
  const sig = r.result;
  for (let i = 0; i < 10; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    const s = await rpc('getSignatureStatuses', [[sig]]).catch(() => null);
    const v = s && s.result && s.result.value && s.result.value[0];
    if (v && v.err) return { sig, state: 'failed' };
    if (v && (v.confirmationStatus === 'confirmed' || v.confirmationStatus === 'finalized')) return { sig, state: 'confirmed' };
  }
  return { sig, state: 'pending' };
}

// each request in its own context: a deadline inside maxDuration, and the chat's share of the bot's Coingecko budget
module.exports = (req, res) => {
  const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  return T.run({ channel: 'bot', client: /^-?\d+$/.test(String(q.c)) ? q.c : null, ms: 25000 }, () => handle(req, res, q));
};
async function handle(req, res, q) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (limited(ip)) return back(res, 'Slow down', 'Too many taps', '<p>Try again in a minute.</p>', 'warn');
  if (!KV.enabled || !process.env.TELEGRAM_BOT_TOKEN) return back(res, 'Not set up', 'Buying from the bot is off', '<p>This bot runs without storage, so it cannot keep a wallet connection. Checks still work in the chat.</p>', 'warn');
  const v = P.check(q);
  if (v === 'bad') return back(res, 'Broken link', 'This link is not from the Sophr bot', '<p>Open buttons from the chat itself.</p>', 'bad');
  const chat = q.c;

  try {
    if (q.a === 'connect') {
      if (v === 'old') return back(res, 'Expired', 'This link is old', '<p>Send /connect in the chat for a new one.</p>', 'warn');
      return page(res, { title: 'Connect Phantom', button: { href: P.connectUrl(chat, P.link({ a: 'connected', c: chat }, 15 * MIN)), label: 'Open Phantom' },
        body: '<span class="tag">Connect</span><h1>Buy from the chat, sign in Phantom</h1>' +
          '<p>Phantom gives the Sophr bot your <b>public address</b> and a session. With it the bot can build a swap and <b>ask</b> Phantom to sign it.</p>' +
          '<p>Every buy opens Phantom, where you see the swap and approve or reject it. Sophr never sees your keys and cannot sign anything itself.</p>' +
          '<p class="small">Send /disconnect in the chat to drop the session. Use Phantom on this phone.</p>' });
    }

    if (q.a === 'connected') {
      if (q.errorCode) return back(res, 'Not connected', 'Phantom did not connect', `<p>${esc(clean(q.errorMessage || 'You cancelled it.', 120))} Nothing changed.</p>`, 'warn');
      if (v === 'old') return back(res, 'Expired', 'That took too long', '<p>Send /connect in the chat and try again.</p>', 'warn');
      const pk = String(q.phantom_encryption_public_key || '');
      if (!T.B58.test(pk)) return back(res, 'Not connected', 'Phantom sent no answer', '<p>Send /connect in the chat and try again.</p>', 'warn');
      const d = P.decrypt(q.data, q.nonce, P.shared(chat, pk));
      if (!d || !T.B58.test(String(d.public_key || '')) || !d.session) return back(res, 'Not connected', 'Phantom\'s answer did not open', '<p>Send /connect in the chat and try again.</p>', 'bad');
      const saved = (await KV.getChat(chat)) || {};
      const changed = saved.wallet && saved.wallet !== d.public_key;
      await KV.setChat(chat, { ...saved, wallet: d.public_key, since: changed ? Date.now() : saved.since || Date.now(), phantom: { wallet: d.public_key, pk, session: d.session, at: Date.now() } }, true);
      await tg.send(chat, `🟢 <b>Phantom connected</b> · <code>${short(d.public_key)}</code>\n` +
        (changed ? 'Sophr now checks this wallet instead of the one you set before.\n' : '') +
        'Paste a token before you buy: you get Sophr\'s check, with buy buttons under it. Each buy opens Phantom for you to sign. /disconnect drops the session.').catch(() => {});
      return back(res, 'Connected', 'Phantom is connected', `<p>Wallet <b>${short(d.public_key)}</b>. Paste a token in the chat: buy buttons come with the check.</p>`);
    }

    if (q.a === 'buy') {
      if (v === 'old') return old(res);
      const s = await KV.getChat(chat);
      const ph = s && s.phantom;
      if (!ph) return back(res, 'Not connected', 'Connect Phantom first', '<p>Send /connect in the chat.</p>', 'warn');
      const amount = Number(q.x), mint = String(q.m || '');
      if (!T.B58.test(mint) || QUOTE.has(mint) || !(amount >= 0.001 && amount <= 50)) return back(res, 'Broken link', 'This buy is not valid', '<p>Paste the token in the chat again.</p>', 'bad');
      const sym = await T.symbol(mint).catch(() => short(mint));
      // past a warning, the reason goes onchain with the buy: never the swap without it
      const memo = !!(q.f && q.r);
      const sw = memo ? await swapWithMemo(ph.wallet, mint, amount, `sophr: bought anyway (${clean(q.f, 24)}). Reason: ${clean(q.r, 80)}`) : await swap(ph.wallet, mint, amount);
      if (sw.error) return back(res, 'No swap', 'Jupiter could not build this buy', `<p>${esc(sw.error)}</p>`, 'warn');
      const tx = sw.tx;
      const signed = P.link({ a: 'signed', c: chat, m: mint, x: String(amount), f: q.f, r: memo ? q.r : undefined }, 10 * MIN);
      const url = P.signUrl(chat, ph, tx, signed);
      const anyway = q.f ? `<blockquote>You buy past a warning (${esc(q.f)}).${memo ? ` Your reason goes onchain with it: “${esc(q.r)}”` : ''}</blockquote>` : '';
      return page(res, { title: `Buy ${sym}`, tone: q.f ? 'warn' : 'ok', button: { href: url, label: 'Sign in Phantom' },
        body: `<span class="tag">${q.f ? 'Buy anyway' : 'Buy'}</span><h1>${esc(amount)} SOL of ${esc(sym)}</h1>${anyway}` +
          `<p>Jupiter built this swap for <b>${short(ph.wallet)}</b>, 5% slippage at most. Phantom shows you what it does before you sign.</p>` +
          `<p class="small">Nothing is sent until you approve it in Phantom. On a computer? <a href="${P.SITE}/blink.html?token=${esc(mint)}">Use the Sophr Blink</a>.</p>`,
        // a swap is only valid for about a minute: rebuild it if the page sat open
        script: '<script>const t0=Date.now();setInterval(()=>{if(document.visibilityState==="visible"&&Date.now()-t0>50000)location.reload()},2000)</script>' });
    }

    if (q.a === 'signed') {
      const s = await KV.getChat(chat);
      const ph = s && s.phantom;
      const sym = await T.symbol(String(q.m)).catch(() => 'the token');
      if (q.errorCode) {
        await tg.send(chat, `Not bought: you rejected the ${esc(sym)} swap in Phantom. Nothing was sent.`).catch(() => {});
        return back(res, 'Not bought', 'You rejected it in Phantom', '<p>Nothing was sent.</p>', 'warn');
      }
      if (v === 'old') return old(res);
      if (!ph) return back(res, 'Not connected', 'The Phantom session is gone', '<p>Send /connect in the chat and try again.</p>', 'warn');
      const d = P.decrypt(q.data, q.nonce, P.shared(chat, ph.pk));
      if (!d || typeof d.transaction !== 'string') return back(res, 'Not sent', 'Phantom\'s answer did not open', '<p>Nothing was sent. Try the buy again from the chat.</p>', 'bad');
      const raw = require('./_lib/memo.js').b58decode(d.transaction);
      const sigId = P.b58encode(raw.slice(1, 65));
      // a reload of this page must not send it twice, or post twice in the chat: the first visit keeps the result
      const kk = `sophr:tg:tx:${sigId}`;
      let r;
      if ((await KV.cmd('SET', kk, '{}', 'EX', 3600, 'NX')) === 'OK') {
        r = await sendSigned(raw);
        await KV.cmd('SET', kk, JSON.stringify(r), 'EX', 3600).catch(() => {});
        const what = `${esc(q.x)} SOL of ${esc(sym)}`, link = r.sig ? `<a href="${solscan(r.sig)}">Solscan</a>` : '';
        const reason = q.r ? `\nYour reason is onchain with it: “${esc(clean(q.r, 80))}”` : '';
        await tg.send(chat, r.error ? `❌ <b>Not bought</b>: ${what}. ${esc(r.error)} Nothing was spent.`
          : r.state === 'failed' ? `❌ <b>The swap failed onchain</b>: ${what}. Often the price moved too fast. Only the network fee was spent. ${link}`
          : (r.state === 'confirmed' ? `✅ <b>Bought</b> ${what}. ${link}` : `Sent: ${what}. Not confirmed yet: ${link}`) + reason).catch(() => {});
      } else {
        r = JSON.parse((await KV.cmd('GET', kk)) || '{}');
        if (!r.error && !r.state) return back(res, 'Sending', 'Still sending', '<p>The bot posts the result in the chat.</p>', 'warn');
      }
      if (r.error) return back(res, 'Not sent', 'Solana did not take it', `<p>${esc(r.error)} Nothing was spent.</p>`, 'bad');
      const scan = `<a href="${solscan(r.sig)}">See it on Solscan</a>.`;
      if (r.state === 'failed') return back(res, 'Failed', 'The swap failed onchain', `<p>Only the network fee was spent. ${scan}</p>`, 'bad');
      return back(res, r.state === 'confirmed' ? 'Bought' : 'Sent', r.state === 'confirmed' ? `Bought ${q.x} SOL of ${sym}` : 'Sent, not confirmed yet',
        `<p>${scan} The bot posted it in the chat.</p>`);
    }
    return back(res, 'Broken link', 'Unknown step', '<p>Open buttons from the chat itself.</p>', 'bad');
  } catch (e) {
    return back(res, 'Error', 'Something went wrong', '<p>Nothing was signed by Sophr. Try again from the chat in a minute.</p>', 'bad');
  }
}
