/* Sophr Telegram bot webhook. Telegram posts each message here with the secret set at setWebhook
 * (TELEGRAM_WEBHOOK_SECRET); anything else is refused. The bot never signs or sees keys: its buy buttons open Phantom
 * with a Jupiter swap for you to approve (api/wallet.js), or the Sophr Blink (api/action.js) on a computer.
 * Setup (once, by the owner): POST /api/tg with header `x-sophr-setup: <TELEGRAM_WEBHOOK_SECRET>` registers this
 * URL with Telegram (a header, so the secret does not end up in request logs or browser history). */
const crypto = require('crypto');
const KV = require('./_lib/kv.js');
const T = require('./_lib/sophr.js');
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const bot = require('./_lib/bot.js');
const tg = require('./_lib/telegram.js');

const LIMIT = 12, WINDOW = 60000, hits = new Map();   // messages per chat per minute
function limited(chat, now = Date.now()) {
  const h = hits.get(chat);
  if (!h || now - h.start > WINDOW) { hits.set(chat, { start: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > LIMIT;
}
const done = (res, code = 200, body = { ok: true }) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };

module.exports = async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN) return done(res, 503, { error: 'Bot not configured' });
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && req.headers['x-sophr-setup'] !== undefined) {
    if (!same(req.headers['x-sophr-setup'], secret)) return done(res, 401, { error: 'Unauthorized' });
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const r = await tg.call('setWebhook', { url: `https://${host}/api/tg`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
    await tg.call('setMyCommands', { commands: [
      { command: 'wallet', description: 'Set your wallet' }, { command: 'connect', description: 'Link Phantom to buy here' }, { command: 'check', description: 'Your habits from the last 90 days' },
      { command: 'watch', description: 'Alerts after buys that look like tilt' }, { command: 'stop', description: 'Stop the alerts' },
      { command: 'disconnect', description: 'Drop the Phantom session' }, { command: 'forget', description: 'Delete your wallet from the bot' }, { command: 'help', description: 'How Sophr works' } ] });
    return done(res, 200, { ok: !!r.ok, description: r.description });
  }
  if (req.method !== 'POST') return done(res, 405, { error: 'POST only' });
  if (!same(req.headers['x-telegram-bot-api-secret-token'], secret)) return done(res, 401, { error: 'Unauthorized' });
  let update = req.body;
  if (!update || typeof update !== 'object') { try { update = JSON.parse(await new Promise((r) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => r(s)); })); } catch (e) { return done(res); } }
  const cb = update.callback_query;
  if (cb && cb.message && cb.message.chat) {
    if (cb.message.chat.type !== 'private') return done(res);
    const chat = cb.message.chat.id;
    if (limited(chat)) return done(res);
    try { if (Number.isFinite(update.update_id) && !(await KV.firstTime(update.update_id))) return done(res); } catch (e) { /* store down: answer anyway */ }
    try {
      const r = await T.run({ channel: 'bot', client: chat, ms: 22000 }, () => bot.callback(chat, cb.data));
      await tg.call('answerCallbackQuery', { callback_query_id: cb.id, text: r.answer || undefined }).catch(() => {});
      if (r.clear) await tg.call('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      for (const t of r.replies) await tg.send(chat, t);
    } catch (e) { await tg.call('answerCallbackQuery', { callback_query_id: cb.id, text: 'Something went wrong. Try again.' }).catch(() => {}); }
    return done(res);
  }
  const msg = update.message;
  if (!msg || typeof msg.text !== 'string' || !msg.chat) return done(res);
  const chat = msg.chat.id;
  // private chats only: in a group, everyone would see the wallet, its PnL and habits, and any member could change them
  if (msg.chat.type !== 'private') {
    if (/^\/\w+@/.test(msg.text) || /^\/(start|help|wallet|check|connect)\b/.test(msg.text)) await tg.send(chat, 'Sophr works in a private chat only, so your wallet and habits stay yours. Open the bot and message it directly.').catch(() => {});
    return done(res);
  }
  if (limited(chat)) return done(res);
  // Telegram resends an update it got no 200 for; answer each one once
  try { if (Number.isFinite(update.update_id) && !(await KV.firstTime(update.update_id))) return done(res); } catch (e) { /* store down: answer anyway */ }
  try {
    tg.typing(chat);
    // its own deadline (maxDuration is 30 s: leave room to send the reply) and this chat's share of the Coingecko budget
    const replies = await T.run({ channel: 'bot', client: chat, ms: 22000 }, () => bot.handle(chat, msg.text.slice(0, 1000)));
    for (const t of replies) await tg.send(chat, t);
  } catch (e) {
    const text = e instanceof T.Limited ? (e.day ? 'This chat has used its Sophr checks for today. They come back at midnight UTC.' : 'That is a lot of checks in a minute. Try again in a minute.')
      : e instanceof T.OutOfTime ? 'That wallet has a lot of history and the check ran out of time, or Sophr is busy. Try again in a minute: the data is warmer then.'
      : 'Sophr could not finish that check (Coingecko did not answer). Try again in a minute.';
    await tg.send(chat, text).catch(() => {});
  }
  return done(res);   // always 200, so Telegram does not resend
};
