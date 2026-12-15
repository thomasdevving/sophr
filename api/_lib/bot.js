/* What the Sophr bot says. handle(chat, text) returns the replies (Telegram HTML, or { text, reply_markup } with
 * buttons); callback(chat, data) answers a tap on a button; watchOne(chat) stores the alerts for buys that landed
 * since the last look, and deliver(chat, send) sends them. No network calls to Telegram here, so it can be tested. */
const T = require('./sophr.js');
const KV = require('./kv.js');
const P = require('./phantom.js');
const B = require('./budget.js');
const { S, Mind } = T;

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x * 100)) + '%';
const usd = (x) => (x < 0 ? '−' : '+') + '$' + Math.abs(x).toFixed(Math.abs(x) < 100 ? 2 : 0);
const short = (a) => a.slice(0, 4) + '…' + a.slice(-4);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const MIN = 60000;
const AMOUNTS = ['0.1', '0.5', '1'];
/** Buy buttons: each opens api/wallet.js, which has Jupiter build a fresh swap and hands it to Phantom to sign.
 * `bind` ({ wallet, sv, verdict }) ties each button to the check it came from. */
const amountRow = (chat, mint, flag, reason, bind) => AMOUNTS.map((a) => ({ text: `${flag ? 'Anyway: ' : 'Buy '}${a} SOL`, url: P.buyLink(chat, mint, a, flag, reason, bind) }));
const SITE = 'https://sophr.vercel.app';
const NOTICE_GAP = 30 * 60000;
// each watched wallet costs about one Coingecko call when its turn comes; the watcher takes them round robin within
// its per-run budget (WATCH_PER_RUN in budget.js, 7 at the defaults). Six runs' worth of chats (42 at the defaults)
// means every watched wallet is looked at at least every 30 minutes. SOPHR_MAX_WATCHERS overrides it.
const WATCH_ROUNDS = 6;
const MAX_WATCHERS = Number(process.env.SOPHR_MAX_WATCHERS) || B.WATCH_PER_RUN * WATCH_ROUNDS;
const MAX_TRIES = 5;   // runs an alert is retried before it is dropped
const CREDIT = '<a href="https://www.coingecko.com/en/api/?utm_source=sophr&amp;utm_medium=referral">Powered by Coingecko API</a>';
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
  '/connect: link Phantom, to buy right here after the check (you sign each buy in Phantom)',
  '/disconnect: drop the Phantom session',
  '/check: your habits from the last 90 days',
  '/watch: alerts here after buys that look like tilt (/stop to end)',
  '/forget: delete your wallet from the bot',
  '',
  'With Phantom connected, buy buttons come with each check. When Sophr would stop the buy, Cancel comes first, and to buy anyway you say why: your reason goes onchain with the buy. On a computer, each check links to the Sophr Blink instead.',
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
  lines.push('', `<i>${CREDIT}</i>`);
  return lines.join('\n');
}

async function tokenReply(wallet, addr, buttons = false) {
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
    L.push(`Add-ons above 1.1× lost a median ${pct(S.pyramidMedianR)} in our research; other buys ${pct(S.otherMedianR)}.`);
  } else if (r.priceUnknown) L.push(`You hold ${esc(r.symbol)}, but Sophr could not get a live price for it, so it cannot tell whether this buy is chasing. Your call.`);
  else if (r.holding) L.push(`You hold ${esc(r.symbol)}${Number.isFinite(r.rel) ? `, ${pct(r.rel - 1)} vs your first buy` : ''}. Not above 1.1×, so not chasing.`);
  else L.push(`You don't hold ${esc(r.symbol)}, so this is not an add-on.`);
  for (const f of r.signals) {
    const mine = record('Your buys like this', w.profile[f.id], false);
    L.push('', `<b>${esc(f.label)}</b>: ${esc(f.note)}.` + (mine ? `\n${mine}` : ''));
  }
  if (!r.flagged && !r.signals.length) L.push('Nothing from Sophr for this buy.');
  if (!buttons) L.push('', `<a href="${blink(r.mint)}">${r.flagged ? 'Buy anyway through the Sophr Blink' : 'Buy through the Sophr Blink'}</a>: you sign the Jupiter swap in your own wallet.`);
  else if (r.flagged) L.push('', 'Cancel is the default. To buy anyway, you say why first.');
  L.push('', `<i>Your call. ${CREDIT}</i>`);
  return { text: L.join('\n'), mint: r.mint, flagged: !!r.flagged, flag: r.flagged ? `chase ${pct(r.rel - 1)}` : null, verdict: r.flagged ? 'chase' : r.priceUnknown ? 'na' : 'ok' };
}

async function handle(chat, text) {
  const [cmd, arg] = text.trim().split(/\s+/, 2);
  const c = (cmd || '').toLowerCase().replace(/@.*$/, '');
  const saved = KV.enabled ? await KV.getChat(chat) : null;
  if (c === '/start' || c === '/help') return [HELP];
  if (c === '/wallet') {
    if (!arg || !T.B58.test(arg)) return ['Send it like this: <code>/wallet &lt;your Solana address&gt;</code>'];
    if (!KV.enabled) return [`This bot runs without storage, so it cannot remember wallets. Use <code>/check ${esc(arg)}</code>, or paste <code>${esc(short(arg))}</code> and a token together.`];
    const drop = saved && saved.phantom && saved.phantom.wallet !== arg;
    // another wallet: a new session version, so buy buttons from checks of the old wallet stop working
    const moved = !saved || saved.wallet !== arg;
    await KV.setChat(chat, { ...(saved || {}), wallet: arg, since: Date.now(), ...(moved ? { sv: P.newSession(), check: null, ask: null } : {}), ...(drop ? { phantom: null } : {}) }, true);   // /wallet may create the chat
    return [`Saved <code>${short(arg)}</code>. Paste a token address or link before you buy. /check shows your habits.` +
      (drop ? '\nThat is not the wallet you connected in Phantom, so the bot dropped that session. /connect links Phantom again.' : '')];
  }
  if (c === '/forget') { if (KV.enabled) await KV.forget(chat); return ['Deleted. The bot keeps nothing about this chat now, Phantom session included.']; }
  if (c === '/connect') {
    if (!KV.enabled) return ['Buying from the chat needs storage, which this bot does not have yet. Each check links to the Sophr Blink instead.'];
    const on = saved && saved.phantom;
    // a new session version: buy buttons from before this /connect stop working
    if (saved) await KV.setChat(chat, { ...saved, sv: P.newSession(), check: null, ask: null });
    return [{ text: (on ? `Phantom is connected: <code>${short(on.wallet)}</code>. Tap below to connect again or switch wallets.\n\n` : '') +
      '<b>Connect Phantom</b> on this phone. The bot gets your public address and a session to <i>ask</i> Phantom to sign a swap. Every buy opens Phantom, where you approve or reject it. Sophr never sees your keys and cannot sign.',
      reply_markup: { inline_keyboard: [[{ text: 'Connect Phantom', url: P.connectLink(chat) }]] } }];
  }
  if (c === '/disconnect') {
    if (!saved || !saved.phantom) return ['No Phantom session to drop.'];
    await KV.setChat(chat, { ...saved, phantom: null, check: null, ask: null, sv: P.newSession() });
    return ['Disconnected. The bot dropped its Phantom session and can no longer ask Phantom for anything. Checks still work.'];
  }
  // the answer to "why do you buy anyway?"
  const ask = saved && saved.ask;
  if (ask && !text.trim().startsWith('/') && Date.now() - ask.at < 10 * MIN && !addresses(text).length) {
    const reason = clean(text, 200);
    if (reason.length < 3 || reason.length > 80) return ['Between 3 and 80 characters, please. Why do you buy anyway?'];
    await KV.setChat(chat, { ...saved, ask: null });
    if (ask.sv !== saved.sv || !ask.wallet) return ['That check is old: the wallet or the Phantom session changed since. Paste the token again for a fresh one.'];
    return [{ text: `Noted: “${esc(reason)}”\nIt goes onchain with the buy, in a memo anyone can read, so you can read it back later.\n\nPick an amount. Phantom opens with the swap; nothing is sent until you approve it there.`,
      reply_markup: { inline_keyboard: [amountRow(chat, ask.mint, ask.flag, reason, { wallet: ask.wallet, sv: ask.sv, verdict: 'chase' })] } }];
  }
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
  if (!wallet) return ['Which wallet is yours? Send <code>/wallet &lt;address&gt;</code> once, or /connect Phantom, then paste the token again.'];
  const connected = !!(KV.enabled && saved && saved.phantom && saved.phantom.wallet === wallet);
  const t = await tokenReply(wallet, token, connected);
  if (typeof t === 'string') return [t];
  if (!KV.enabled) return [t.text];
  if (!connected) return [{ text: t.text, reply_markup: { inline_keyboard: [[{ text: 'Connect Phantom to buy here', url: P.connectLink(chat) }]] } }];
  if (!t.flagged) return [{ text: t.text, reply_markup: { inline_keyboard: [amountRow(chat, t.mint, undefined, undefined, { wallet, sv: saved.sv, verdict: t.verdict })] } }];
  await KV.setChat(chat, { ...saved, check: { mint: t.mint, flag: t.flag, wallet, sv: saved.sv, at: Date.now() }, ask: null });
  return [{ text: t.text, reply_markup: { inline_keyboard: [[{ text: 'Cancel', callback_data: `no:${t.mint}` }], [{ text: 'Buy anyway…', callback_data: `yes:${t.mint}` }]] } }];
}

/** A tap on Cancel or Buy anyway under a check. { answer, clear (remove the buttons), replies } */
async function callback(chat, data) {
  const [k, mint] = String(data || '').split(':');
  const saved = KV.enabled ? await KV.getChat(chat) : null;
  const ck = saved && saved.check;
  if (k === 'no') {
    if (ck || (saved && saved.ask)) await KV.setChat(chat, { ...saved, check: null, ask: null });
    return { answer: 'Cancelled', clear: true, replies: ['Cancelled. Nothing was built or signed. The token is still there tomorrow; the habit costs the same.'] };
  }
  if (k === 'yes') {
    if (!ck || ck.mint !== mint || Date.now() - ck.at > 15 * MIN) return { answer: 'This check is old', clear: true, replies: ['That check is old. Paste the token again for a fresh one.'] };
    await KV.setChat(chat, { ...saved, ask: { mint, flag: ck.flag, wallet: ck.wallet, sv: ck.sv, at: Date.now() } });
    return { answer: '', clear: true, replies: [{ text: '<b>Why do you buy anyway?</b> A few words, 3 to 80 characters.\nYour reason goes onchain with the buy, where anyone can read it.',
      reply_markup: { force_reply: true, input_field_placeholder: 'I buy anyway because…' } }] };
  }
  return { answer: '', clear: false, replies: [] };
}

/** Alerts for one watched chat: buys since the last look that Sophr would have flagged. They go into the chat's
 * outbox before its state moves on, each with its own id, so nothing is lost if the send fails (deliver() retries
 * it) and a run that dies halfway finds the same ids next time. Returns the new alerts. */
async function watchOne(chat) {
  const s = await KV.getChat(chat);
  if (!s || !s.watch || !s.wallet) { await KV.setOutbox(chat, []); return []; }
  const w = await T.load(s.wallet, 0);   // topped up every run: one call for a wallet whose history is warm
  const since = s.since || Date.now(), fresh = [], noticeAt = s.noticeAt || {}, now = Date.now();
  const due = (id) => { if (now - (noticeAt[id] || 0) < NOTICE_GAP) return false; noticeAt[id] = now; return true; };
  // chase flags from the position view: a sale with no known price still ended the holding before it
  for (const l of (w.posRp || w.rp).buys.filter((x) => x.flagged && x.ts > since).slice(-3)) {
    if (!due('chase:' + l.token)) continue;
    const pop = S.dose[l.rel > 2 ? 2 : l.rel > 1.5 ? 1 : 0];
    fresh.push({ id: `chase:${l.token}:${l.ts}`, text: `${l.level === 'red' ? '🔴' : '🟠'} <b>You just added to a winner</b>\n$${l.usd.toFixed(2)} into ${esc(await T.symbol(l.token))} at ${pct(l.rel - 1)} vs your first buy. Add-ons ${esc(pop.label)} above entry lost a median ${pct(pop.r)} in our holdout.` +
      (w.profile.chase.closed ? `\nYour add-ons: ${w.profile.chase.lost}/${w.profile.chase.closed} lost.` : '') + `\n<i>${CREDIT}</i>` });
  }
  const seen = new Set();
  for (const f of Mind.landed(w.trades, w.rp.buys, since).reverse()) {
    if (seen.has(f.id) || !due(f.id)) continue;
    seen.add(f.id);
    const m = w.profile[f.id];
    fresh.push({ id: `${f.id}:${f.token}:${f.ts}`, text: `🟡 <b>${esc(f.label)}</b>\n$${f.usd.toFixed(2)} into ${esc(await T.symbol(f.token))}${Number.isFinite(f.sizeX) ? `, ${f.sizeX.toFixed(1)}× your usual buy` : ''}. ${esc(f.note)}.` + (m && m.closed ? `\nYour past buys like this: ${m.lost}/${m.closed} lost.` : '') + `\n<i>${CREDIT}</i>` });
  }
  const last = w.rp.buys.length ? w.rp.buys[w.rp.buys.length - 1].ts : since;
  if (fresh.length) {
    const box = await KV.getOutbox(chat), have = new Set(box.map((x) => x.id));
    await KV.setOutbox(chat, box.concat(fresh.filter((x) => !have.has(x.id)).map((x) => ({ ...x, tries: 0 }))).slice(-10));
  }
  // a /stop or /forget during this run wins: then nothing stays in the outbox and nothing is sent
  if (!(await KV.saveWatchState(chat, s.wallet, { since: Math.max(since, last), noticeAt }))) { await KV.setOutbox(chat, []); return []; }
  return fresh;
}

/** Sends the chat's stored alerts. send(chat, text) answers 'ok' (Telegram took it), 'gone' (the chat is gone for
 * good) or 'fail'. An alert leaves the outbox only after 'ok', or after MAX_TRIES failed runs. */
async function deliver(chat, send) {
  const out = { sent: 0, failed: 0, dropped: 0, gone: false };
  let box = await KV.getOutbox(chat);
  if (!box.length) { await KV.setOutbox(chat, []); return out; }   // also takes the chat off the retry list
  const s = await KV.getChat(chat);
  if (!s || !s.watch) { await KV.setOutbox(chat, []); return out; }   // stopped watching meanwhile: no more alerts
  for (const it of box.slice()) {
    let r = 'fail';
    try { r = await send(chat, it.text); } catch (e) { r = 'fail'; }
    if (r === 'gone') { await KV.forget(chat); out.gone = true; return out; }
    if (r === 'ok') { out.sent++; box = box.filter((x) => x.id !== it.id); await KV.setOutbox(chat, box); continue; }
    out.failed++;
    it.tries = (it.tries || 0) + 1;
    if (it.tries >= MAX_TRIES) { out.dropped++; box = box.filter((x) => x.id !== it.id); }
  }
  await KV.setOutbox(chat, box);
  return out;
}

module.exports = { handle, callback, watchOne, deliver, addresses, blink, HELP, QUOTE, MAX_WATCHERS };
