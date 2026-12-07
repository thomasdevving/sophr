/* The Sophr Blink: a Solana Action that checks a buy against your own trade history first, then hands you a Jupiter
 * swap to sign in your own wallet. Sophr builds nothing but that unsigned swap: it never signs, never sees keys and
 * takes no fee. When you buy past a warning, your reason goes onchain with the buy, in a Memo.
 *
 *   GET  /api/action?token=<mint or pool>            the action: pick an amount
 *   POST /api/action?step=check&token=..&amount=..   runs the check for the wallet in the body, answers with the next action
 *   POST /api/action?step=buy&token=..&amount=..     the Jupiter swap (plus the memo when you bought anyway)
 *   POST /api/action?step=cancel                     the end, when you cancel after a warning
 *
 * Spec: https://solana.com/docs/advanced/actions. Blink: https://dial.to/?action=solana-action:<this url> */
const T = require('./_lib/sophr.js');
const { addMemo } = require('./_lib/memo.js');
const { S, HB } = T;

const SITE = 'https://sophr.vercel.app';
const ICON = `${SITE}/assets/blink.png`;
const SOL = 'So11111111111111111111111111111111111111112';
const QUOTE = new Set([SOL, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const AMOUNTS = ['0.1', '0.5', '1'];
const MAX_SOL = 50;
const CREDIT = 'Data provided by CoinGecko. Swap by Jupiter. Not financial advice.';
// Jupiter's swap API: the keyed host when JUPITER_API_KEY is set, the free one otherwise
const JUP = process.env.JUPITER_API_KEY ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1';
const JUP_HEADERS = process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {};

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
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function amountOf(v) {
  const a = Number(v);
  return Number.isFinite(a) && a >= 0.001 && a <= MAX_SOL ? Math.round(a * 1000) / 1000 : null;
}
const href = (q) => '/api/action?' + new URLSearchParams(q).toString().replace(/%7B(\w+)%7D/g, '{$1}');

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
  let w, r;
  try {
    T.setDeadline(20000);
    w = await T.load(account);
    r = await T.checkToken(w, tok.mint);
  } catch (e) {
    // fails open, like the extension: a check that cannot finish never stands between you and your trade
    return { next: { type: 'action', icon: ICON, title: 'Sophr could not finish the check', label: 'Buy',
      description: `Coingecko did not answer in time, so Sophr has no verdict on this buy. It is your call. ${CREDIT}`,
      links: { actions: [buy({}, `Buy ${amount} SOL of ${tok.symbol}`)] } } };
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
    const ph = HB.personal.chase && HB.personal.chase.holdout;
    L.push(c.costYou && ph ? `For wallets whose history showed chasing cost them, blocking it helped ${Math.round(ph.beat * 100)}% of ${ph.n}.` : `Blocking these buys helped ${Math.round(S.beat * 100)}% of ${S.walletsEvaluated} tested wallets.`);
    L.push(...notes);
    L.push('Cancel is the default. To buy anyway, say why: your reason is written onchain with the buy (public), so you can read it back later.', CREDIT);
    return { next: { type: 'action', icon: ICON, title: `Hold on: this is chasing ${tok.symbol}`, label: 'Buy anyway', description: L.join('\n'),
      links: { actions: [
        { type: 'post', label: 'Cancel buy', href: href({ step: 'cancel', token: tok.mint, amount: String(amount) }) },
        buy({ flag: `chase ${pct(r.rel - 1)}`, reason: '{reason}' }, `Buy ${amount} SOL anyway`,
          [{ type: 'text', name: 'reason', label: 'Why? (goes onchain, public)', required: true, pattern: '^.{3,80}$', patternDescription: '3 to 80 characters' }])] } } };
  }
  if (r.holding) L.push(`You hold ${tok.symbol}${Number.isFinite(r.rel) ? `, ${pct(r.rel - 1)} vs your first buy` : ''}. Not above 1.1×, so this is not chasing.`);
  else L.push(`You don't hold ${tok.symbol}, so this is not an add-on.`);
  if (notes.length) L.push(...notes);
  else L.push('No habit from your last 90 days matches this buy.');
  L.push(CREDIT);
  return { next: { type: 'action', icon: ICON, title: notes.length ? `${tok.symbol}: worth knowing first` : `Nothing from Sophr for ${tok.symbol}`, label: 'Buy',
    description: L.join('\n'), links: { actions: [buy({}, `Buy ${amount} SOL of ${tok.symbol}`)] } } };
}

/** Jupiter's unsigned swap from SOL to the token for this wallet. */
async function swap(account, mint, amount) {
  const q = new URLSearchParams({ inputMint: SOL, outputMint: mint, amount: String(Math.round(amount * 1e9)), slippageBps: '500', restrictIntermediateTokens: 'true', maxAccounts: '54' });
  const qr = await fetch(`${JUP}/quote?${q}`, { headers: JUP_HEADERS, signal: AbortSignal.timeout(8000) });
  const quote = await qr.json().catch(() => ({}));
  if (!qr.ok || !quote.outAmount) return { error: quote.error ? `Jupiter: ${clean(quote.error, 120)}` : 'Jupiter found no route for this token.' };
  const sr = await fetch(`${JUP}/swap`, { method: 'POST', headers: { ...JUP_HEADERS, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: account, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, dynamicSlippage: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1000000, priorityLevel: 'high' } } }) });
  const s = await sr.json().catch(() => ({}));
  if (!sr.ok || !s.swapTransaction) return { error: 'Jupiter could not build the swap. Try again in a moment.' };
  return { tx: s.swapTransaction };
}

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(await new Promise((r) => { let s = ''; req.on('data', (d) => { s += d; if (s.length > 10000) req.destroy(); }); req.on('end', () => r(s)); })); } catch (e) { return {}; }
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 200, {});
  const u = new URL(req.url, 'http://x'), q = Object.fromEntries(u.searchParams);
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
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
      const reason = clean(q.reason && q.reason !== '{reason}' ? q.reason : data.reason, 80);
      if (q.flag && reason.length < 3) return fail(res, 400, 'Say why you buy anyway (3 to 80 characters).');
      const s = await swap(account, token, amount);
      if (s.error) return fail(res, 502, s.error);
      let tx = s.tx, memo = false;
      if (q.flag) {
        const text = `sophr: bought anyway (${clean(q.flag, 24)}). Reason: ${reason}`;
        const withMemo = addMemo(tx, text);
        if (withMemo) { tx = withMemo; memo = true; }
      }
      return send(res, 200, {
        type: 'transaction', transaction: tx,
        message: memo ? 'Jupiter swap with your reason in a memo. Sign it in your wallet: Sophr never signs.' : 'Jupiter swap. Sign it in your wallet: Sophr never signs.',
        links: { next: { type: 'inline', action: { type: 'completed', icon: ICON, label: 'Done', title: 'Sent',
          description: memo ? 'Your reason is in this transaction\'s memo, next to the buy. The Sophr extension and bot keep checking the next one.' : 'The Sophr extension and bot keep checking the next one.' } } },
      });
    }
    return fail(res, 400, 'Unknown step.');
  } catch (e) {
    return fail(res, e instanceof T.OutOfTime ? 503 : 500, e instanceof T.OutOfTime ? 'Sophr is busy. Try again in a minute.' : 'Something went wrong. Try again in a minute.');
  }
};
module.exports.getAction = getAction;
module.exports.checkAction = checkAction;
