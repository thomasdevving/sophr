# Sophr

*Sophr* comes from *sophrosyne*, the Greek word for self-restraint.

**Your worst habits, caught before the trade.** Sophr reads your trading history, learns your bad habits, and catches them as they happen. Chasing a winner, revenge after a loss, overtrading: you see what each one has cost you, and the costliest is stopped before you sign. Read-only.

- **Try it without installing:** [the replay](https://sophr.vercel.app/app/ui/replay.html) plays back a real (anonymized) wallet's 90 days, with and without Sophr.
- **Site and download:** [sophr.vercel.app](https://sophr.vercel.app)
- **On your phone:** a Telegram bot. Paste a token or a Dexscreener, Photon, Axiom, pump.fun or Jupiter link, and it answers with the same check ([how](#telegram-bot)).

## The problem
Adding to a winner feels like conviction. In our data it is the habit that costs the most. On independent holdout wallets, add-ons above 1.1× the first entry returned a median **−53%**, while every other buy returned **−6%**.

The test: if a rule had blocked those buys, would the wallet have done better than just trading smaller with the same capital? That held for **67% of 612** holdout wallets. On 778 fresh wallets fetched later, it was 67% again. Every number is pre-registered and reproducible in [`research/`](research/).

Sophr also tracks the rest of your game: how you trade after a loss, sizing up to win it back, long sessions and overtrading. By default these get a notice instead of a block, because blocking them did not beat trading smaller on either wallet set. Each warning is your call: off, notice or block, and every threshold can be changed (each starts at the recommended value the research tested).

## What you get
| | |
|---|---|
| **The card** | Shown before the wallet popup opens. It says how far above your entry you are, what add-ons at that level did, and how *your own* add-ons went. Cancel is the default. Buying anyway takes a typed reason. |
| **Notices** | Show the other habits, with your record for each one. On trading bots and platforms without a wallet popup (Axiom, BonkBot, Trojan), a watcher alerts you right after a buy lands. |
| **Sophr log** | Shows every time Sophr stepped in and what happened after: what the token did 24 h after you cancelled, and what your buy did when you went ahead. When Sophr was wrong, the log says so. You can filter it by date. |
| **Telegram bot** | The same check without the extension. `/check` shows your habits, and `/watch` alerts you after a buy that looks like tilt. |
| **Replay** | A wallet's 90 days with three equity curves: actual, "just trade smaller", and with Sophr. |

## Screenshots
| The card, before your wallet opens | The replay: a real wallet, with and without Sophr |
|---|---|
| ![The Sophr card](store/images/1-stop.png) | ![The replay](store/images/3-replay.png) |
| **Your game: your record per habit** | **The Sophr log (sample entries)** |
| ![Your game](store/images/4-your-game.png) | ![The Sophr log](store/images/5-log.png) |

## How Coingecko API is used
Coingecko's on-chain API is the only data source. Every number Sophr shows comes from it, from the research or from the live check. On screen it is credited as "Data provided by CoinGecko".

| Endpoint | What Sophr does with it |
|---|---|
| `/onchain/networks/solana/wallets/{wallet}/trades` | Gets your last 90 days of swaps. These are the base of everything: your first entry per token, your usual buy size, your habits and your own record. |
| `/onchain/networks/solana/tokens/{token}/pools` | Gets the live price and 24 h volume of the token you are about to buy. The card compares that price with your first entry. Low volume raises a red flag. |
| `/onchain/simple/networks/solana/token_price/{tokens}` | Batches prices for your holdings: the bot's list of "buying more would be chasing", the open part of a buy in the log, and a price fallback. |
| `/onchain/networks/solana/pools/{pool}` | Turns a pool address (what Dexscreener, Photon and Axiom put in their links) into the token. |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Gives the hourly candles behind the Sophr log: what the token did 1 h and 24 h after you cancelled. |
| `/onchain/wallets/{wallet}/pnl` | Gives the PnL figures behind the replay's outcomes. |
| `/onchain/networks/solana/tokens/{token}` | Gets token symbols for the card, the log and the bot. |

The research used the same API to find wallets (`trending_pools`, pools and pool trades), to fetch their trades and PnL, and to check outcomes with minute candles (`research/`).

All calls go through `api/cg.js`, a Vercel function that holds the key, allows only these read-only routes and caches them for 15 s to 24 h. Users need no key. The bot calls the same endpoints server-side (`api/_lib/sophr.js`).

## How Solana is used
- **Wallets.** The extension wraps the signing methods of Solana wallets on the page: Wallet Standard (Phantom, Solflare, Backpack and others) and the legacy `window.solana`. It reads the transaction's static account keys before the wallet popup opens. It then lets the wallet open, or rejects the request when you press Cancel. It never signs and never changes the transaction.
- **On-chain history.** Your public Solana trade history is the input for every check. The address comes from the wallet you connect, from settings, or from `/wallet` in the bot.
- **Trading bots and platforms.** Axiom, BonkBot, Trojan and similar platforms sign server-side, with no wallet popup to wrap. For those, a watcher reads the trades of the wallet they give you every minute and alerts you right after a buy that looks like tilt.

## Who it is for, and how it gets to them
- **Who:** active Solana traders on Jupiter, Raydium, Axiom, Photon and pump.fun. They decide in seconds, often late at night, and know their PnL better than their habits.
- **Desktop:** the Chrome extension. Today it installs as an unpacked download from the site. Next step: a Chrome Web Store listing, so it installs in one click and updates itself.
- **Phone and trading bots:** the Telegram bot. No install and no wallet connection, just a public address. It also reaches traders who never open a desktop browser.
- **Trust before reach:** traders will not install something that sits between them and their wallet unless they can check it. So the code, the research and every result are public, and Sophr is read-only.

## Trust assumptions
- **Read-only.** Sophr never signs, never sees private keys and never changes a transaction. It can only let your wallet's popup open, or stop it when you press Cancel.
- **Fails open.** If Sophr cannot decide within 8 seconds, or anything errors, your transaction goes through as normal.
- **Data.** Prices and trades come from the Coingecko on-chain API through a small proxy (`api/cg.js`) that forwards only read-only endpoints. The API key lives only in the Vercel environment. The extension keeps your settings and log in `chrome.storage.local`. The bot stores only chat id → wallet address (and only if storage is set up). `/forget` deletes it.
- **Not financial advice.** Sophr shows your own record and tested base rates. The decision stays yours.

## Status: what is tested, what is not
- **Tested:**
  - The JS core matches the Python research, wallet by wallet (625/625).
  - The card runs against fake Wallet Standard and legacy wallets, and the background worker against the live API.
  - The proxy is live.
  - The check takes 3.6 s cold and 9 ms after warm-up.
  - The bot passed an end-to-end run with real Coingecko data and Telegram faked locally.
- **Not yet:**
  - The bot has not run on real Telegram yet. It goes live once its token is set, see [Telegram bot](#telegram-bot).
  - The Chrome Web Store listing is ready ([store/listing.md](store/listing.md)) but not submitted yet.
- **Users:** no outside users yet. Tell us what Sophr got wrong in [Issues](https://github.com/thomasdevving/sophr/issues/new?template=feedback.md). That feedback shapes the defaults.

## Built in public
Each research step was committed before its results:
- a pre-registration with the metric and the bar to clear
- then the run
- then the result, including the ones that failed

A personal chase threshold and a calmer default for traders whose chasing never cost them both missed their bar. The results say so, and the defaults did not change. The commit history shows the order.

Sophr was called Tilt while the research ran. Files in `research/` keep that name, so the pre-registrations read exactly as they were committed. "Tilt" there means this product; lowercase "tilt" everywhere else is the poker term for trading on emotion.

## Repository
- `extension/`: the Chrome extension (Manifest V3). Install steps and how it works: [extension/README.md](extension/README.md).
- `site/`: the landing page, hosted on Vercel. `scripts/build.sh` copies the extension's UI into `site/app/`, so the page and the replay run the same code as the extension.
- `api/cg.js`: the read-only Coingecko proxy, so users need no API key.
- `api/tg.js`, `api/tg-watch.js`, `api/_lib/`: the Telegram bot. It uses the same core, signals and research numbers as the extension.
- `research/`: pre-registrations, scripts and aggregate results. Wallet data is not committed. Results are aggregates or per anonymized wallet id.
- `store/`: the Chrome Web Store listing (texts, permission notes, privacy answers in [store/listing.md](store/listing.md)) and its images, rendered by `store/make_images.sh`. The privacy policy is `site/privacy.html`. The explainer film on the landing page is `site/film.js`. `store/film.js` renders it to video frames (`site/film.html`), and the command for ffmpeg is at the top of that file.
- `scripts/pack.sh`: builds the download zip. `scripts/tg-test.js`: a local end-to-end test of the bot.

## Telegram bot
There is one Sophr bot for everyone, so traders do not make their own. Open it in Telegram and send a token, a link or `/check <wallet>`:
- **Paste a token or a link** (Dexscreener, Photon, Axiom, pump.fun or Jupiter): the same check as the card, for the wallet you set with `/wallet`.
- `/check <wallet>`: that wallet's habits and what each one cost.
- `/watch`: an alert a few minutes after a buy that looks like tilt. `/stop` ends it.
- `/forget`: deletes your wallet and watch from the bot.

The bot runs in the same Vercel project as the site and the proxy, and it uses the same Coingecko budget.

**Setting up the bot (maintainer, once)**
1. Create the bot with [@BotFather](https://t.me/BotFather), and give it the Sophr picture with `/setuserpic` and `brand/avatar.png`.
2. In Vercel, set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (any random string) and `CRON_SECRET` (another random string). `COINGECKO_API_KEY` is already there for the proxy.
3. Add Upstash Redis from the Vercel Marketplace. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and it is where the bot keeps `/wallet` and `/watch` and where the proxy and the bot count the shared Coingecko budget. Without it, the bot still answers `/check <wallet>` and `<wallet> <token>`, and the budget is counted per instance.
4. Redeploy, then run once: `curl -X POST -H "x-sophr-setup: <TELEGRAM_WEBHOOK_SECRET>" https://<your-domain>/api/tg`. This registers the webhook and the command menu (the secret goes in a header, so it stays out of request logs).
5. For `/watch` alerts, add the repository secret `SOPHR_CRON_SECRET` (same value as `CRON_SECRET`). `.github/workflows/tg-watch.yml` then calls the watcher every 5 minutes.
6. Optional limits: `CG_BUDGET_PER_MIN` and `CG_BUDGET_PER_DAY` cap how many calls reach Coingecko in total, from the proxy and the bot together (defaults 400 and 15000; keep them below your plan). `CG_IP_PER_DAY` caps how many of those one IP can cause per day (default 5000). `SOPHR_MAX_WATCHERS` caps `/watch` chats (default 200).

## Setup
**Use it.** Download the zip from [sophr.vercel.app](https://sophr.vercel.app) and unzip it. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick the `sophr` folder. Then connect your wallet on any Solana dApp. No key is needed. To try it without installing, open [the replay](https://sophr.vercel.app/app/ui/replay.html).

**Run your own copy.**
1. Copy `.env.example` to `.env` and set `COINGECKO_API_KEY`. In Vercel, set it as an environment variable.
2. Run the site locally:
   ```bash
   sh scripts/pack.sh && sh scripts/build.sh && python3 -m http.server 8080 --directory site
   ```
3. Deploy with `vercel --prod`. Vercel serves `site/` and the functions in `api/`. To use your own proxy, point `PROXY` in `extension/src/cg.js` and `host_permissions` in `extension/manifest.json` at your domain.
4. For the bot, see [Telegram bot](#telegram-bot).

**Tests.** See [extension/README.md](extension/README.md#tests). The bot's end-to-end test is `scripts/tg-test.js`.
