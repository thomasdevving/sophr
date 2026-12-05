/* Sophr Telegram bot webhook. Telegram posts each message here with the secret set at setWebhook
 * (TELEGRAM_WEBHOOK_SECRET); anything else is refused. Read-only: the bot never trades or sees keys.
 * Setup (once, by the owner): GET /api/tg?setup=<TELEGRAM_WEBHOOK_SECRET> registers this URL with Telegram. */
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
  if (req.method === 'GET' && url.searchParams.get('setup') === secret) {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const r = await tg.call('setWebhook', { url: `https://${host}/api/tg`, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
    await tg.call('setMyCommands', { commands: [
      { command: 'wallet', description: 'Set your wallet' }, { command: 'check', description: 'Your habits from the last 90 days' },
      { command: 'watch', description: 'Alerts after buys that look like tilt' }, { command: 'stop', description: 'Stop the alerts' },
      { command: 'forget', description: 'Delete your wallet from the bot' }, { command: 'help', description: 'How Sophr works' } ] });
    return done(res, 200, { ok: !!r.ok, description: r.description });
  }
  if (req.method !== 'POST') return done(res, 405, { error: 'POST only' });
  if (req.headers['x-telegram-bot-api-secret-token'] !== secret) return done(res, 401, { error: 'Unauthorized' });
  let update = req.body;
  if (!update || typeof update !== 'object') { try { update = JSON.parse(await new Promise((r) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => r(s)); })); } catch (e) { return done(res); } }
  const msg = update.message;
  if (!msg || typeof msg.text !== 'string' || !msg.chat) return done(res);
  const chat = msg.chat.id;
  if (limited(chat)) return done(res);
  try {
    tg.typing(chat);
    for (const t of await bot.handle(chat, msg.text.slice(0, 1000))) await tg.send(chat, t);
  } catch (e) {
    await tg.send(chat, 'Sophr could not finish that check (Coingecko did not answer). Try again in a minute.').catch(() => {});
  }
  return done(res);   // always 200, so Telegram does not resend
};
