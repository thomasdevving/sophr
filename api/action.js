/* The Sophr Blink: a Solana Action that checks a buy against your own trade history first, then hands you a Jupiter
 * swap to sign in your own wallet. Sophr builds nothing but that unsigned swap: it never signs, never sees keys and
 * takes no fee. When you buy past a warning, your reason goes onchain with the buy, in a Memo.
 *
 *   GET  /api/action?token=<mint or pool>            the action: pick an amount
 *   POST /api/action?step=check&token=..&amount=..   runs the check for the wallet in the body, answers with the next action
 *   POST /api/action?step=buy&token=..&amount=..&cid=..  the Jupiter swap (plus the memo when you bought anyway),
 *                                                    only for the check `cid` names (same wallet, token, amount; 10 min)
 *   POST /api/action?step=cancel                     the end, when you cancel after a warning
 *
 * Spec: https://solana.com/docs/advanced/actions. Blink: https://dial.to/?action=solana-action:<this url> */
const crypto = require('crypto');
const T = require('./_lib/sophr.js');
const { swap, swapWithMemo, clean } = require('./_lib/jup.js');
const { S } = T;

const SITE = 'https://sophr.vercel.app';
const ICON = `${SITE}/assets/blink.png`;
const SOL = 'So11111111111111111111111111111111111111112';
const QUOTE = new Set([SOL, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const AMOUNTS = ['0.1', '0.5', '1'];
const MAX_SOL = 50;
const CREDIT = 'Powered by Coingecko API. Swap by Jupiter. Not financial advice.';

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.4',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  'Content-Type': 'application/json',
};
const send = (res, code, body) => { res.statusCode = code; for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v); res.end(JSON.stringify(body)); };
const fail = (res, code, message) => send(res, code, { message });

// per-IP limit on top of the shared Coingecko budget in sophr.js
const LIMIT = 20, WINDOW = 60000, hits = new Map();
function limited(ip, now = Date.now()) {
  const h = hits.get(ip);
  if (!h || now - h.start > WINDOW) { hits.set(ip, { start: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > LIMIT;
}
const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%';
const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
function amountOf(v) {
  const a = Number(v);
  return Number.isFinite(a) && a >= 0.001 && a <= MAX_SOL ? Math.round(a * 1000) / 1000 : null;
}
const href = (q) => '/api/action?' + new URLSearchParams(q).toString().replace(/%7B(\w+)%7D/g, '{$1}');

// The check a buy stands on. The check step hands out an id signed by the server: the verdict ('chase', 'ok', or 'na'
// when there is none: the check could not run, or no live price), the flag and the time, signed together with the
// wallet, token and amount. The buy step builds a swap only for a fresh id that matches all three, and asks for the
// memo when the recorded verdict says so, whatever the client sends.
const CHECK_TTL = 10 * 60000;
const secret = () => {
  const s = process.env.SOPHR_LINK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || process.env.COINGECKO_API_KEY;   // the key: only the server has it
  if (!s) throw new Error('no secret');
  return s;
};
const macOf = (account, mint, amount, body) => crypto.createHmac('sha256', secret()).update(`blink-check\n${account}\n${mint}\n${amount}\n${body}`).digest('base64url').slice(0, 32);
function checkId(account, mint, amount, verdict, flag = '', now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ v: verdict, f: flag, t: now })).toString('base64url');
  return body + '.' + macOf(account, mint, String(amount), body);
}
/** The recorded check for this wallet, token and amount, or { bad: 'missing' | 'mismatch' | 'expired' }. */
function readCheck(id, account, mint, amount, now = Date.now()) {
  const [body, mac] = String(id || '').split('.');
  if (!body || !mac) return { bad: 'missing' };
  const want = macOf(account, mint, String(amount), body);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return { bad: 'mismatch' };
  let c;
  try { c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return { bad: 'mismatch' }; }
  if (!(now - c.t < CHECK_TTL) || c.t > now + 60000) return { bad: 'expired' };
  return c;
}
const WHY = { missing: 'This buy has no Sophr check behind it.', mismatch: 'This check was for another wallet, token or amount.', expired: 'This check is more than 10 minutes old, and prices move.' };
/** Back to the check, as the next action (nothing is built). */
const recheck = (token, amount, bad) => ({ type: 'post', links: { next: { type: 'inline', action: { type: 'action', icon: ICON, label: 'Check again', title: 'Run the check again first',
  description: `${WHY[bad]} Sophr builds the swap only right after a check of this wallet, token and amount. ${CREDIT}`,
  links: { actions: [{ type: 'post', label: `Check ${amount} SOL buy`, href: href({ step: 'check', token, amount: String(amount) }) }] } } } } });

// token -> { mint, symbol } for ten minutes, so unfurling a Blink does not spend Coingecko calls each time
const known = new Map();
async function tokenInfo(addr) {
  const k = known.get(addr);
  if (k && Date.now() - k.at < 600000) return k;
  const r = await T.resolveMint(addr);
  if (!r) return null;
  const v = { mint: r.mint, symbol: await T.symbol(r.mint), at: Date.now() };
  known.set(addr, v); known.set(r.mint, v);
  if (known.size > 2000) known.clear();
  return v;
}

function getAction(tok) {
  if (!tok) {
    return {
      type: 'action', icon: ICON, label: 'Check',
      title: 'Sophr: check a buy before you make it',
      description: 'Paste a Solana token. Sophr checks the buy against your own last 90 days of trades (chasing a winner, trying to win it back, overtrading), shows what that habit has cost you, then lets Jupiter build the swap for you to sign. Read-only: Sophr never signs and takes no fee. ' + CREDIT,
      links: { actions: [{ type: 'post', label: 'Check 0.1 SOL buy', href: href({ step: 'check', token: '{token}', amount: '0.1' }), parameters: [{ type: 'text', name: 'token', label: 'Token address', required: true, pattern: '^[1-9A-HJ-NP-Za-km-z]{32,44}$', patternDescription: 'A Solana token address' }] }] },
    };
  }
  return {
    type: 'action', icon: ICON, label: `Check, then buy ${tok.symbol}`,
    title: `Buy ${tok.symbol}, checked by Sophr`,
    description: `Before Jupiter builds this swap, Sophr checks it against your own last 90 days of trades: chasing a winner you already hold, trying to win back a loss, overtrading. You see what that habit has cost you, then decide. Read-only: you sign in your own wallet, Sophr takes no fee. ${CREDIT}`,
    links: {
      actions: [
        ...AMOUNTS.map((a) => ({ type: 'post', label: `${a} SOL`, href: href({ step: 'check', token: tok.mint, amount: a }) })),
        { type: 'post', label: 'Check', href: href({ step: 'check', token: tok.mint, amount: '{amount}' }), parameters: [{ type: 'number', name: 'amount', label: 'SOL amount', required: true, min: 0.001, max: MAX_SOL }] },
      ],
    },
  };
}

/** The next action after the check: the verdict, with a button to buy (a typed reason when Sophr would stop it). */
async function checkAction(account, addr, amount) {
  const tok = await tokenInfo(addr);
  if (!tok) return { error: 'Coingecko knows no Solana token or pool at that address.' };
  if (QUOTE.has(tok.mint)) return { error: 'That is SOL or a stablecoin, the side you pay with. Use the token you want to buy.' };
  const buy = (q, label, parameters) => ({ type: 'transaction', label, href: href({ step: 'buy', token: tok.mint, amount: String(amount), ...q }), ...(parameters ? { parameters } : {}) });
  const cid = (verdict, flag) => checkId(account, tok.mint, amount, verdict, flag);
  let w, r;
  try {
    T.setDeadline(20000);
    w = await T.load(account);
    r = await T.checkToken(w, tok.mint);
  } catch (e) {
    // fails open, like the extension: a check that cannot finish never stands between you and your trade
    return { next: { type: 'action', icon: ICON, title: 'Sophr could not finish the check', label: 'Buy',
      description: `Coingecko did not answer in time, so Sophr has no verdict on this buy. It is your call. ${CREDIT}`,
      links: { actions: [buy({ cid: cid('na') }, `Buy ${amount} SOL of ${tok.symbol}`)] } } };
  }
  const L = [];
  const notes = r.signals.map((f) => {
    const m = w.profile[f.id];
    return `${f.label}: ${f.note}.` + (m && m.closed ? ` Your buys like this: ${m.lost}/${m.closed} lost, ${usd(m.usd)}.` : '');
  });
  if (r.flagged) {
    const c = w.profile.chase;
    L.push(`You already hold ${tok.symbol}, ${pct(r.rel - 1)} vs your first buy. Adding now buys it at a worse price.`);
    L.push(`Add-ons ${r.population.label} above entry lost a median ${pct(r.population.r)} in our holdout.`);
    if (c.closed) L.push(`Your own add-ons: ${c.lost}/${c.closed} lost, ${usd(c.usd)}.`);
    L.push(`Add-ons above 1.1× lost a median ${pct(S.pyramidMedianR)} in our research; other buys ${pct(S.otherMedianR)}.`);
    L.push(...notes);
    L.push('Cancel is the default. To buy anyway, say why: your reason is written onchain with the buy (public), so you can read it back later.', CREDIT);
    return { next: { type: 'action', icon: ICON, title: `Hold on: this is chasing ${tok.symbol}`, label: 'Buy anyway', description: L.join('\n'),
      links: { actions: [
        { type: 'post', label: 'Cancel buy', href: href({ step: 'cancel', token: tok.mint, amount: String(amount) }) },
        buy({ cid: cid('chase', `chase ${pct(r.rel - 1)}`), reason: '{reason}' }, `Buy ${amount} SOL anyway`,
          [{ type: 'text', name: 'reason', label: 'Why? (goes onchain, public)', required: true, pattern: '^.{3,80}$', patternDescription: '3 to 80 characters' }])] } } };
  }
  if (r.priceUnknown) L.push(`You hold ${tok.symbol}, but Sophr could not get a live price for it, so it cannot tell whether this buy is chasing. It is your call.`);
  else if (r.holding) L.push(`You hold ${tok.symbol}${Number.isFinite(r.rel) ? `, ${pct(r.rel - 1)} vs your first buy` : ''}. Not above 1.1×, so this is not chasing.`);
  else L.push(`You don't hold ${tok.symbol}, so this is not an add-on.`);
  if (notes.length) L.push(...notes);
  else L.push('No habit from your last 90 days matches this buy.');
  L.push(CREDIT);
  const title = r.priceUnknown ? `Sophr has no live price for ${tok.symbol}` : notes.length ? `${tok.symbol}: worth knowing first` : `Nothing from Sophr for ${tok.symbol}`;
  return { next: { type: 'action', icon: ICON, title, label: 'Buy',
    description: L.join('\n'), links: { actions: [buy({ cid: cid(r.priceUnknown ? 'na' : 'ok') }, `Buy ${amount} SOL of ${tok.symbol}`)] } } };
}

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(await new Promise((r) => { let s = ''; req.on('data', (d) => { s += d; if (s.length > 10000) req.destroy(); }); req.on('end', () => r(s)); })); } catch (e) { return {}; }
}

const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
// each request in its own context: its own deadline, and this IP's share of the Blink's Coingecko budget (per IP, not
// per wallet: anyone can name any wallet, but not any IP)
module.exports = (req, res) => T.run({ channel: 'blink', client: clientIp(req), ms: 25000 }, () => handle(req, res));
async function handle(req, res) {
  if (req.method === 'OPTIONS') return send(res, 200, {});
  const u = new URL(req.url, 'http://x'), q = Object.fromEntries(u.searchParams);
  const ip = clientIp(req);
  if (limited(ip)) return fail(res, 429, 'Too many requests. Try again in a minute.');
  const token = q.token && T.B58.test(q.token) ? q.token : null;
  if (q.token && !token) return fail(res, 400, 'That is not a Solana address.');

  try {
    if (req.method === 'GET') {
      if (!token) return send(res, 200, getAction(null));
      const tok = await tokenInfo(token);
      if (!tok) return fail(res, 404, 'Coingecko knows no Solana token or pool at that address.');
      return send(res, 200, getAction(tok));
    }
    if (req.method !== 'POST') return fail(res, 405, 'GET or POST');
    const b = await body(req);
    const account = typeof b.account === 'string' && T.B58.test(b.account) ? b.account : null;
    if (!account) return fail(res, 400, 'Connect a Solana wallet first.');
    const data = b.data && typeof b.data === 'object' ? b.data : {};
    const amount = amountOf(q.amount === '{amount}' ? data.amount : q.amount);
    if (!amount) return fail(res, 400, `Pick an amount between 0.001 and ${MAX_SOL} SOL.`);
    if (!token) return fail(res, 400, 'Paste the token you want to buy.');

    if (q.step === 'check') {
      const r = await checkAction(account, token, amount);
      if (r.error) return fail(res, 422, r.error);
      return send(res, 200, { type: 'post', links: { next: { type: 'inline', action: r.next } } });
    }
    if (q.step === 'cancel') {
      return send(res, 200, { type: 'post', links: { next: { type: 'inline', action: { type: 'completed', icon: ICON, label: 'Cancelled', title: 'Cancelled',
        description: 'Nothing was built, signed or sent. The token is still there tomorrow; the habit costs the same.' } } } });
    }
    if (q.step === 'buy') {
      if (QUOTE.has(token)) return fail(res, 400, 'That is SOL or a stablecoin, the side you pay with.');
      // only for a fresh check of this wallet, token and amount; otherwise back to the check
      const ck = readCheck(q.cid, account, token, amount);
      if (ck.bad) return send(res, 200, recheck(token, amount, ck.bad));
      // past a warning (the recorded verdict, not anything the client says), the reason goes onchain with the buy:
      // never the swap without it
      const memo = ck.v === 'chase';
      const reason = clean(q.reason && q.reason !== '{reason}' ? q.reason : data.reason, 80);
      if (memo && reason.length < 3) return fail(res, 400, 'Say why you buy anyway (3 to 80 characters).');
      const s = memo ? await swapWithMemo(account, token, amount, `sophr: bought anyway (${clean(ck.f, 24)}). Reason: ${reason}`) : await swap(account, token, amount);
      if (s.error) return fail(res, 502, s.error);
      const tx = s.tx;
      return send(res, 200, {
        type: 'transaction', transaction: tx,
        message: memo ? 'Jupiter swap with your reason in a memo. Sign it in your wallet: Sophr never signs.' : 'Jupiter swap. Sign it in your wallet: Sophr never signs.',
        links: { next: { type: 'inline', action: { type: 'completed', icon: ICON, label: 'Done', title: 'Sent',
          description: memo ? 'Your reason is in this transaction\'s memo, next to the buy. The Sophr extension and bot keep checking the next one.' : 'The Sophr extension and bot keep checking the next one.' } } },
      });
    }
    return fail(res, 400, 'Unknown step.');
  } catch (e) {
    if (e instanceof T.Limited) return fail(res, 429, e.day ? 'This connection has used its Sophr checks for today.' : 'Too many checks in a minute. Try again in a minute.');
    return fail(res, e instanceof T.OutOfTime ? 503 : 500, e instanceof T.OutOfTime ? 'Sophr is busy. Try again in a minute.' : 'Something went wrong. Try again in a minute.');
  }
}
module.exports.getAction = getAction;
module.exports.checkAction = checkAction;
module.exports.checkId = checkId;
module.exports.readCheck = readCheck;
