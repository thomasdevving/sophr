/* Sending through the Telegram Bot API. The token lives only in the Vercel environment (TELEGRAM_BOT_TOKEN). */
async function call(method, body, ms = 8000) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(Math.max(500, ms)) });
  return r.json();
}
/** Telegram says this chat is gone for good: the user blocked the bot, left or deleted the chat. */
const gone = (r) => !!(r && r.ok === false && (r.error_code === 403 || (r.error_code === 400 && /chat not found/i.test(r.description || ''))));
/** A message: plain text, or { text, reply_markup } for buttons under it. `ms`: how long to wait for Telegram. */
const send = (chat, m, ms) => call('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true, ...(typeof m === 'string' ? { text: m } : m) }, ms);
const typing = (chat) => call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
module.exports = { call, send, typing, gone };
