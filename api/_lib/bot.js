/* What the Sophr bot says. handle(chat, text) returns the replies (Telegram HTML); watchOne(chat) returns the
 * alerts for buys that landed since the last look. No network calls to Telegram here, so it can be tested. */
const T = require('./sophr.js');
const KV = require('./kv.js');
const { S, HB, Mind } = T;

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%';
const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
const SITE = 'https://sophr.vercel.app';
const NOTICE_GAP = 30 * 60000;
const MAX_WATCHERS = Number(process.env.SOPHR_MAX_WATCHERS) || 200;   // each watcher costs Coingecko calls every run
const CREDIT = '<a href="https://www.coingecko.com/">Data provided by CoinGecko</a>';
// the Sophr Blink for a token: the same check, then a Jupiter swap you sign in your own wallet (api/action.js,
// opened in site/blink.html; any other Blink client can open solana-action:<SITE>/api/action?token=<mint>)
const blink = (mint) => `${SITE}/blink.html?token=${mint}`;

const HELP = [
  '<b>Sophr</b> checks a buy against your own trading history before you make it.',
  '',
  '1. Send <code>/wallet &lt;your address&gt;</code> once.',
  '2. Before you buy, paste the token address or a Dexscreener, Photon, Axiom, pump.fun or Jupiter link.',
  'Sophr tells you if it would be chasing a winner you already hold, and what your own record says.',
  '',
  '/check: your habits from the last 90 days',
  '/watch: alerts here after buys that look like tilt (/stop to end)',
  '/forget: delete your wallet from the bot',
  '',
  'Each check ends with a link to buy through the Sophr Blink: the same check for the wallet you connect, then a Jupiter swap you sign yourself.',
  '',
  `Sophr never sees keys and never signs. Research and code: ${SITE}`,
].join('\n');

// the quote side of a trade, never the token being bought
const QUOTE = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
/** The token (or pool) a link points at: the buy side of a swap link, else the last address in its path. */
function fromLink(u) {
  for (const k of ['buy', 'outputMint', 'outputCurrency', 'token', 'address']) { const v = u.searchParams.get(k); if (v && T.B58.test(v)) return v; }
  const m = u.pathname.match(/\/swap\/([^/?#-]+)-([^/?#]+)/);          // jup.ag/swap/SOL-<mint>
  if (m && T.B58.test(m[2])) return m[2];
  return u.pathname.split(/[/_]/).filter((p) => T.B58.test(p) && !QUOTE.has(p)).pop() || null;
}
/** One address per word of the message: a plain address, or the token a link points at. */
function addresses(text) {
  const out = [];
  for (const w of text.split(/\s+/)) {
    let a = null;
    if (T.B58.test(w)) a = w;
    else { try { a = fromLink(new URL(w)); } catch (e) { /* not a link */ } }
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
}

function record(label, r, costTxt = true) {
  if (!r || !r.closed) return null;
  return `${esc(label)}: ${r.lost}/${r.closed} closed lost, <b>${usd(r.usd)}</b>${r.costYou && costTxt ? ' · <b>cost you</b>' : ''}`;
}

async function report(wallet) {
  const w = await T.load(wallet);
  const lines = [`<b>Sophr check</b> · <code>${short(wallet)}</code>`, `${w.rp.buys.length} buys in the last 90 days.`, ''];
  const recs = Mind.SIGNALS.map((s) => ({ s, r: w.profile[s.id] })).filter((x) => x.r.closed > 0).sort((a, b) => a.r.usd - b.r.usd).slice(0, 4);
  if (recs.length) { lines.push('<b>Your habits</b> (closed buys)'); for (const x of recs) lines.push('• ' + record(x.s.label, x.r)); }
  else lines.push('No closed buys that match a Sophr habit yet.');
  const a = w.mirror.after;
  if (Number.isFinite(a.pace) && a.pace >= 1.2) lines.push('', `After a real loss you buy <b>${a.pace.toFixed(1)}× faster</b>${a.size >= 1.05 ? ` and ${a.size.toFixed(1)}× bigger` : ''} (${a.n} buys).`);
  const ch = await T.chasing(w);
  if (ch.length) {
    lines.push('', '<b>Buying more of these now would be chasing</b>');
    for (const c of ch) lines.push(`• ${esc(c.symbol)} ${pct(c.rel - 1)} vs your first buy${c.level === 'red' ? ' (far above entry)' : ''}`);
  }
  const ph = HB.personal && HB.personal.chase && HB.personal.chase.holdout;
  if (w.profile.chase.costYou && ph) lines.push('', `Chasing cost you. For wallets with a history like yours, blocking it afterwards helped ${Math.round(ph.beat * 100)}% of ${ph.n}.`);
  lines.push('', `<i>${CREDIT}</i>`);
  return lines.join('\n');
}

async function tokenReply(wallet, addr) {
  if (QUOTE.has(addr)) return 'That is SOL or a stablecoin, the side you pay with. Paste the token you want to buy.';
  const w = await T.load(wallet);
  const r = await T.checkToken(w, addr);
  if (!r.found) return 'Coingecko knows no Solana token or pool at that address.';
  if (QUOTE.has(r.mint)) return 'That pool trades SOL or a stablecoin as its main token. Paste the token you want to buy.';
  const L = [];
  if (r.flagged) {
    const red = r.level === 'red';
    L.push(`${red ? '🔴' : '🟠'} <b>You already hold ${esc(r.symbol)}, ${pct(r.rel - 1)} vs your first buy.</b>`);
    L.push(`Adding now buys it at a worse price. Add-ons ${esc(r.population.label)} above entry lost a median ${pct(r.population.r)} in our holdout.`);
    const mine = record('Your add-ons', w.profile.chase);
    if (mine) L.push(mine);
    if (r.band && r.band.closed) L.push(`Yours at ${esc(r.band.label)}: ${r.band.lost}/${r.band.closed} lost`);
    const ph = HB.personal.chase && HB.personal.chase.holdout;
    L.push(w.profile.chase.costYou && ph ? `For wallets whose history showed chasing cost them, blocking it afterwards helped ${Math.round(ph.beat * 100)}% of ${ph.n}.`
      : `Blocking these buys helped ${Math.round(S.beat * 100)}% of ${S.walletsEvaluated} tested wallets.`);
  } else if (r.holding) L.push(`You hold ${esc(r.symbol)}${Number.isFinite(r.rel) ? `, ${pct(r.rel - 1)} vs your first buy` : ''}. Not above 1.1×, so not chasing.`);
  else L.push(`You don't hold ${esc(r.symbol)}, so this is not an add-on.`);
  for (const f of r.signals) {
    const mine = record('Your buys like this', w.profile[f.id], false);
    L.push('', `<b>${esc(f.label)}</b>: ${esc(f.note)}.` + (mine ? `\n${mine}` : '') + (f.holdout ? `\nBlocking it helped ${Math.round(f.holdout.beat * 100)}% of tested wallets, below the 60% bar.` : ''));
  }
  if (!r.flagged && !r.signals.length) L.push('Nothing from Sophr for this buy.');
  L.push('', `<a href="${blink(r.mint)}">${r.flagged ? 'Buy anyway through the Sophr Blink' : 'Buy through the Sophr Blink'}</a>: you sign the Jupiter swap in your own wallet.`);
  L.push('', `<i>Your call. ${CREDIT}</i>`);
  return L.join('\n');
}

async function handle(chat, text) {
  const [cmd, arg] = text.trim().split(/\s+/, 2);
  const c = (cmd || '').toLowerCase().replace(/@.*$/, '');
  const saved = KV.enabled ? await KV.getChat(chat) : null;
  if (c === '/start' || c === '/help') return [HELP];
  if (c === '/wallet') {
    if (!arg || !T.B58.test(arg)) return ['Send it like this: <code>/wallet &lt;your Solana address&gt;</code>'];
    if (!KV.enabled) return [`This bot runs without storage, so it cannot remember wallets. Use <code>/check ${esc(arg)}</code>, or paste <code>${esc(short(arg))}</code> and a token together.`];
    await KV.setChat(chat, { ...(saved || {}), wallet: arg, since: Date.now() });
    return [`Saved <code>${short(arg)}</code>. Paste a token address or link before you buy. /check shows your habits.`];
  }
  if (c === '/forget') { if (KV.enabled) await KV.forget(chat); return ['Deleted. The bot keeps nothing about this chat now.']; }
  if (c === '/check') {
    const wallet = arg && T.B58.test(arg) ? arg : saved && saved.wallet;
    if (!wallet) return ['Send <code>/wallet &lt;address&gt;</code> first, or <code>/check &lt;address&gt;</code>.'];
    return [await report(wallet)];
  }
  if (c === '/watch' || c === '/stop') {
    if (!KV.enabled) return ['Watching needs storage, which this bot does not have yet. Checks work without it.'];
    if (!saved || !saved.wallet) return ['Send <code>/wallet &lt;address&gt;</code> first.'];
    if (c === '/watch' && !saved.watch && (await KV.countWatchers()) >= MAX_WATCHERS) return ['The watcher is full right now. Checks still work: paste a token before you buy.'];
    await KV.setChat(chat, { ...saved, watch: c === '/watch', since: Date.now() });
    return [c === '/watch' ? 'Watching. After a buy that looks like tilt, you get a note here (at most one per habit per 30 min).' : 'Stopped watching.'];
  }
  // a pasted token, pool or link: "<token>" with a saved wallet, or "<wallet> <token>"
  const addrs = addresses(text);
  if (!addrs.length) return ['Paste a token address or link, or send /help.'];
  let wallet = saved && saved.wallet, token = addrs[0];
  if (addrs.length >= 2) { wallet = addrs[0]; token = addrs[1]; }
  if (!wallet) return ['Which wallet is yours? Send <code>/wallet &lt;address&gt;</code> once, then paste the token again.'];
  return [await tokenReply(wallet, token)];
}

/** Alerts for one watched chat: buys since the last look that Sophr would have flagged. Updates the chat's state. */
async function watchOne(chat) {
  const s = await KV.getChat(chat);
  if (!s || !s.watch || !s.wallet) return [];
  const w = await T.load(s.wallet);
  const since = s.since || Date.now(), out = [], noticeAt = s.noticeAt || {}, now = Date.now();
  const due = (id) => { if (now - (noticeAt[id] || 0) < NOTICE_GAP) return false; noticeAt[id] = now; return true; };
  for (const l of w.rp.buys.filter((x) => x.flagged && x.ts > since).slice(-3)) {
    if (!due('chase:' + l.token)) continue;
    const pop = S.dose[l.rel > 2 ? 2 : l.rel > 1.5 ? 1 : 0];
    out.push(`${l.level === 'red' ? '🔴' : '🟠'} <b>You just added to a winner</b>\n$${l.usd.toFixed(2)} into ${esc(await T.symbol(l.token))} at ${pct(l.rel - 1)} vs your first buy. Add-ons ${esc(pop.label)} above entry lost a median ${pct(pop.r)} in our holdout.` +
      (w.profile.chase.closed ? `\nYour add-ons: ${w.profile.chase.lost}/${w.profile.chase.closed} lost.` : '') + `\n<i>${CREDIT}</i>`);
  }
  const seen = new Set();
  for (const f of Mind.landed(w.trades, w.rp.buys, since).reverse()) {
    if (seen.has(f.id) || !due(f.id)) continue;
    seen.add(f.id);
    const m = w.profile[f.id];
    out.push(`🟡 <b>${esc(f.label)}</b>\n$${f.usd.toFixed(2)} into ${esc(await T.symbol(f.token))}${Number.isFinite(f.sizeX) ? `, ${f.sizeX.toFixed(1)}× your usual buy` : ''}. ${esc(f.note)}.` + (m && m.closed ? `\nYour past buys like this: ${m.lost}/${m.closed} lost.` : '') + `\n<i>${CREDIT}</i>`);
  }
  const last = w.rp.buys.length ? w.rp.buys[w.rp.buys.length - 1].ts : since;
  // a /stop or /forget during this run wins: then nothing is written and nothing is sent
  if (!(await KV.saveWatchState(chat, s.wallet, { since: Math.max(since, last), noticeAt }))) return [];
  return out;
}

module.exports = { handle, watchOne, addresses, blink, HELP, QUOTE };
