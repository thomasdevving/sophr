/* Sophr bot watcher: called every few minutes by a scheduler with `Authorization: Bearer <CRON_SECRET>`
 * (Vercel Cron sends this header itself; .github/workflows/tg-watch.yml does the same on a 5 minute schedule).
 * For each chat that asked for /watch, it sends a note about buys since the last look that look like tilt. */
const KV = require('./_lib/kv.js');
const bot = require('./_lib/bot.js');
const tg = require('./_lib/telegram.js');
const T = require('./_lib/sophr.js');

module.exports = async (req, res) => {
  const end = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return end(401, { error: 'Unauthorized' });
  if (!KV.enabled) return end(200, { ok: true, watched: 0, note: 'no store' });
  const chats = await KV.watchers();
  // random order, so if the run runs out of time it is not always the same chats that wait
  for (let i = chats.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [chats[i], chats[j]] = [chats[j], chats[i]]; }
  const t0 = Date.now(), BUDGET = 45000;
  T.setDeadline(BUDGET + 5000);
  let sent = 0, failed = 0, done = 0, removed = 0;
  for (let i = 0; i < chats.length && Date.now() - t0 < BUDGET; i += 4) {   // four wallets at a time, inside the rate limit
    await Promise.all(chats.slice(i, i + 4).map(async (chat) => {
      try {
        for (const t of await bot.watchOne(chat)) {
          const r = await tg.send(chat, t);
          if (tg.gone(r)) { await KV.forget(chat); removed++; break; }
          if (r && r.ok) sent++;
        }
        done++;
      } catch (e) { failed++; }
    }));
  }
  return end(200, { ok: true, watched: chats.length, done, sent, failed, removed });
};
