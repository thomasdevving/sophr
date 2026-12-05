/* Sending through the Telegram Bot API. The token lives only in the Vercel environment (TELEGRAM_BOT_TOKEN). */
async function call(method, body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
const send = (chat, text) => call('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true });
const typing = (chat) => call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
module.exports = { call, send, typing };
