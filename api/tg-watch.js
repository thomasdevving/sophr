/* Sophr bot watcher: called every few minutes by a scheduler with `Authorization: Bearer <CRON_SECRET>`
 * (Vercel Cron sends this header itself; .github/workflows/tg-watch.yml does the same on a 5 minute schedule).
 * For each chat that asked for /watch, it sends a note about buys since the last look that look like tilt.
 *
 * Each run: first the alerts that did not go out last time (Telegram calls only), then a look at swaps from the bot
 * still without an outcome (Solana RPC only), then watched wallets in a fixed order, starting after the last one
 * the previous run looked at, until the watcher's Coingecko calls for this run are spent (budget.js WATCH_PER_RUN).
 * So every watched wallet gets its turn, and a run never spends more than its share. */
const KV = require('./_lib/kv.js');
const bot = require('./_lib/bot.js');
const tg = require('./_lib/telegram.js');
const T = require('./_lib/sophr.js');
const B = require('./_lib/budget.js');
const TX = require('./_lib/tx.js');
const crypto = require('crypto');
// compared in constant time, so the secret cannot be guessed from how fast a wrong one is refused
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const CURSOR = 'sophr:tg:watchcur';
const TIME = 45000;   // maxDuration is 60 s (vercel.json)

/** One alert to Telegram: 'ok' once Telegram took it, 'gone' when the chat is gone for good, else 'fail'. */
async function sendOne(chat, text) {
  const r = await tg.send(chat, text);
  return tg.gone(r) ? 'gone' : r && r.ok ? 'ok' : 'fail';
}

/** One run. `perRun`: Coingecko calls it may spend (default WATCH_PER_RUN); `send` can be swapped in tests. */
async function runOnce({ perRun = B.WATCH_PER_RUN, send = sendOne, time = TIME } = {}) {
  const t0 = Date.now(), left = () => time - (Date.now() - t0);
  const st = { watched: 0, looked: 0, calls: 0, sent: 0, failed: 0, dropped: 0, removed: 0, errors: 0, retried: 0, swaps: 0 };
  const flush = async (chat) => {
    const r = await bot.deliver(chat, send);
    st.sent += r.sent; st.failed += r.failed; st.dropped += r.dropped; if (r.gone) st.removed++;
  };
  // 1. alerts stored by an earlier run that Telegram did not take yet
  for (const chat of await KV.outboxChats()) {
    if (left() < 5000) break;
    try { await flush(chat); st.retried++; } catch (e) { st.errors++; }
  }
  // 2. swaps sent from the bot that have no outcome yet
  try { st.swaps = await TX.sweep(t0 + Math.min(time, 15000)); } catch (e) { st.errors++; }
  // 3. watched wallets, round robin from where the last run stopped
  const all = (await KV.watchers()).map(String).sort();
  st.watched = all.length;
  const cur = await KV.cmd('GET', CURSOR).catch(() => null);
  let from = cur == null ? 0 : all.findIndex((c) => c > String(cur));
  if (from < 0) from = 0;
  const order = all.slice(from).concat(all.slice(0, from));
  const meter = { n: 0 };
  let last = null, busy = false;
  for (let i = 0; i < order.length && meter.n < perRun && left() > 5000 && !busy;) {
    // a wallet costs at least one call, so never more wallets at once than calls left (four at most)
    const batch = order.slice(i, i + Math.max(1, Math.min(4, perRun - meter.n)));
    i += batch.length;
    await Promise.all(batch.map(async (chat) => {
      try {
        // its own deadline and the watcher's share of the Coingecko budget; only new trades are fetched (sophr.js history)
        await T.run({ channel: 'watch', ms: left() - 3000, meter }, () => bot.watchOne(chat));
        await flush(chat);
        st.looked++;
      } catch (e) { st.errors++; if (e instanceof T.OutOfTime) busy = true; }   // budget spent or out of time: the rest wait for the next run
    }));
    last = batch[batch.length - 1];
  }
  if (last != null) await KV.cmd('SET', CURSOR, last).catch(() => {});
  st.calls = meter.n;
  return st;
}

module.exports = async (req, res) => {
  const end = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  const secret = process.env.CRON_SECRET;
  if (!secret || !same(req.headers.authorization, `Bearer ${secret}`)) return end(401, { error: 'Unauthorized' });
  if (!KV.enabled) return end(200, { ok: true, watched: 0, note: 'no store' });
  return end(200, { ok: true, ...(await runOnce()) });
};
module.exports.runOnce = runOnce;
