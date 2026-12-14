# Sophr

*Sophr* comes from *sophrosyne*, the Greek word for self-restraint.

**Your worst habits, caught before the trade.** Sophr reads your trading history, learns your bad habits, and catches them as they happen. Chasing a winner, revenge after a loss, overtrading: you see what each one has cost you, and the costliest is stopped before you sign. Read-only.

- **Try it without installing:** [try the card](https://sophr.vercel.app/try.html) on a made-up trading screen, or [the replay](https://sophr.vercel.app/app/ui/replay.html), which plays back a real (anonymized) wallet's 90 days with and without Sophr.
- **Site and download:** [sophr.vercel.app](https://sophr.vercel.app)
- **Buy through a check:** [the Sophr Blink](https://sophr.vercel.app/blink.html), a Solana Action. It checks the buy against your own history, then hands you a Jupiter swap to sign.
- **On your phone:** a Telegram bot. Paste a token or a Dexscreener, Photon, Axiom, pump.fun or Jupiter link, and it answers with the same check. Connect Phantom with `/connect` and buy buttons come with the check: you sign each buy in Phantom ([how](#telegram-bot)).

## For judges
**Demo video (3 min):** [watch it here](VIDEO_LINK)

**See it work, fastest first:**
1. **[Try the card](https://sophr.vercel.app/try.html)** (1 minute, nothing to install). A made-up trading screen with a fake wallet. Press Buy: the extension's real card code stops the buy before the wallet opens. Pick another buy on the left to see a notice, a different habit, or no warning at all.
2. **[The Sophr Blink](https://sophr.vercel.app/blink.html)** (needs a wallet; it never asks you to sign before you choose to buy). Open it with a token in the link (`/blink.html?token=<mint>`, which is how the bot links it), or paste one. Pick an amount and connect a wallet. Sophr runs the check on that wallet's own 90 days of trades with live Coingecko data. Then Jupiter builds a swap for you to sign. If you buy past a warning, you have to type why, and the reason goes onchain with the buy, in a Memo.
3. **[The replay](https://sophr.vercel.app/app/ui/replay.html)**: a real, anonymized wallet's 90 days, with and without Sophr.
4. **The extension on a real dApp:** [download it](https://sophr.vercel.app/download/sophr-extension.zip) and load it unpacked ([steps](#setup)). Paste any public wallet into its settings to see that wallet's habits right away.

**Fastest path through the code:**
1. [`extension/src/inject.js`](extension/src/inject.js) wraps the wallet's signing methods (Wallet Standard and `window.solana`) and holds the request until Sophr answers.
2. [`extension/background.js`](extension/background.js) runs the check: history and prices from Coingecko through the proxy, the verdict, the log and the watcher.
3. [`extension/src/core.js`](extension/src/core.js) and [`mind.js`](extension/src/mind.js) hold the rules. They match the Python research wallet by wallet ([`extension/test/parity.js`](extension/test/parity.js), 625/625).
4. [`extension/src/content.js`](extension/src/content.js) draws the card and the notices.
5. [`api/action.js`](api/action.js) is the Blink, [`api/cg.js`](api/cg.js) the read-only Coingecko proxy, [`api/_lib/bot.js`](api/_lib/bot.js) the bot, and [`api/wallet.js`](api/wallet.js) with [`api/_lib/phantom.js`](api/_lib/phantom.js) buying from the bot with Phantom.
6. [`research/`](research/) holds the pre-registrations, then the results.

**What is real and what is not:**
| | Real | Made up |
|---|---|---|
| [Try the card](https://sophr.vercel.app/try.html) | The card's code and the record it shows (a pseudonymized research wallet: tokens as labels, times shifted, amounts rescaled) | The trading screen, the wallet and the token |
| The Sophr Blink | The check (live Coingecko data for the connected wallet), the Jupiter swap and the memo, on mainnet | Nothing |
| The replay | An anonymized wallet's real trades, priced with Coingecko | Nothing. The "with Sophr" curve is that wallet's trades minus the buys Sophr would have stopped |
| The extension | Everything, on any Solana dApp | Nothing |
| Screenshots | Shots 1 to 4 use anonymized research wallets | Shot 5 uses sample log entries and says so in the image |

**Built during the hackathon.** Everything here was built from 1 December 2026 onwards: the first commit is from 4 December 2026, and nothing existed before it.

## The problem
Adding to a winner feels like conviction. In our data it is the habit that costs the most. On independent holdout wallets, add-ons above 1.1× the first entry returned a median **−53%**, while every other buy returned **−6%**.

The test: if a rule had blocked those buys, would the wallet have done better than just trading smaller with the same capital? That held for **67% of 612** holdout wallets. Two later draws, scored with the rule and the metrics unchanged, gave 68% of 879 and 68% of 900: **68% of 2,391** wallets the rule never saw. The [evidence page](https://sophr.vercel.app/evidence.html) has the breakdown. Every number is pre-registered and reproducible in [`research/`](research/).

Sophr also tracks the rest of your game: how you trade after a loss, sizing up to win it back, long sessions and overtrading. By default these get a notice instead of a block, because blocking them did not beat trading smaller on either wallet set. Each warning is your call: off, notice or block, and every threshold can be changed (each starts at the recommended value the research tested).

## What you get
| | |
|---|---|
| **The card** | Shown before the wallet popup opens. It says how far above your entry you are, what add-ons at that level did, and how *your own* add-ons went. Cancel is the default. Buying anyway takes a typed reason. |
| **Notices** | Show the other habits, with your record for each one. On trading bots and platforms without a wallet popup (such as Axiom), a watcher alerts you right after a buy lands. |
| **Sophr log** | Shows every time Sophr stepped in and what happened after: what the token did 24 h after you cancelled, and what your buy did when you went ahead. When Sophr was wrong, the log says so. You can filter it by date. |
| **Telegram bot** | The same check without the extension. `/check` shows your habits, and `/watch` alerts you after a buy that looks like tilt. With Phantom connected, you buy from the chat: buy buttons under the check, Cancel first when Sophr would stop it, and to buy anyway you say why. You sign each buy in Phantom. |
| **Sophr Blink** | A Solana Action that runs the check for the wallet you connect, then hands you a Jupiter swap to sign. To buy past a warning you type why, and the reason goes onchain with the buy. On a computer, the bot links to it after every check. |
| **Replay** | A wallet's 90 days with three equity curves: actual, "just trade smaller", and with Sophr. |
| **Settings beside the dApp** | Each habit set to off, notice or block, with your own record next to it. They open in Chrome's side panel, next to the page you trade on, so a change shows at your next buy. |

## Screenshots
| The card, before your wallet opens | The replay: a real wallet, with and without Sophr |
|---|---|
| ![The Sophr card](store/images/1-stop.png) | ![The replay](store/images/3-replay.png) |
| **Your game: your record per habit** | **The Sophr log (sample entries)** |
| ![Your game](store/images/4-your-game.png) | ![The Sophr log](store/images/5-log.png) |

## How Coingecko API is used
Coingecko's on-chain API is the only data source. Every number Sophr shows comes from it, from the research or from the live check. On screen it is credited next to the data as "Powered by Coingecko API", linked to the API page, as the [attribution guide](https://brand.coingecko.com/resources/attribution-guide) asks for on-chain data.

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
- **Trading bots and platforms (such as Axiom).** They sign server-side, with no wallet popup to wrap. For those, a watcher reads the trades of the wallet they give you every minute while you trade (a trading site in use in the last 15 minutes) and every 10 minutes otherwise, and alerts you after a buy that looks like tilt. It fetches only the trades since its last look.
- **Actions and Blinks.** [`api/action.js`](api/action.js) is a Solana Action (spec 2.4, with `actions.json` at the site root). [`site/blink.html`](site/blink.html) is a small Blink client for it, using Wallet Standard with no library. Any other Blink client can open `solana-action:https://sophr.vercel.app/api/action?token=<mint>`. The Action chains three steps:
  - pick an amount;
  - the check for the connected `account`, answered as an inline next action;
  - a mainnet swap transaction from Jupiter.
  
  When you buy past a warning, Sophr adds a Memo instruction with your reason to Jupiter's v0 transaction. It raises the compute limit to make room, and never touches anything else ([`api/_lib/memo.js`](api/_lib/memo.js)). Sophr never signs and takes no fee. Swaps use Jupiter's free swap API, or `api.jup.ag` when `JUPITER_API_KEY` is set.

## Who it is for, and how it gets to them
- **Who:** active Solana traders on Jupiter, Raydium, Axiom, Photon and pump.fun. They decide in seconds, often late at night, and know their PnL better than their habits.
- **Desktop:** the Chrome extension. Today it installs as an unpacked download from the site. Next step: a Chrome Web Store listing, so it installs in one click and updates itself.
- **Phone and trading bots:** the Telegram bot. No install: a public address is enough for the check, and connecting Phantom lets you buy from the chat. It also reaches traders who never open a desktop browser.
- **Trust before reach:** traders will not install something that sits between them and their wallet unless they can check it. So the code, the research and every result are public, and Sophr is read-only.

## Trust assumptions
- **Read-only.** The extension and the bot never sign, never see private keys and never change a transaction you made. The extension can only let your wallet's popup open, or stop it when you press Cancel.
- **The Blink builds, you sign.** The Sophr Blink returns an unsigned Jupiter swap for the wallet you connect. The only thing Sophr adds is the memo with your reason, and only when you buy past a warning. Your wallet shows the whole transaction before you sign.
- **Buying from the bot: Phantom signs, not Sophr.** `/connect` uses [Phantom's deeplinks](https://docs.phantom.com/phantom-deeplinks): Phantom gives the bot your public address and a session that lets it *ask* for a signature. Each buy button has Jupiter build a fresh swap and opens it in Phantom, where you approve or reject it. The bot only sends what you signed. Its encryption key per chat is derived from a server secret and never stored; the store keeps only Phantom's public key and the session. Every link the bot hands out is signed and expires after 15 minutes. `/disconnect` or `/forget` drops the session.
- **Fails open.** If Sophr cannot decide within 8 seconds, or anything errors, your transaction goes through as normal.
- **Data.** Prices and trades come from the Coingecko on-chain API through a small proxy (`api/cg.js`) that forwards only read-only endpoints. The API key lives only in the Vercel environment. The extension keeps your settings and log in `chrome.storage.local`. The bot keeps a record per chat (wallet, alert settings, and the Phantom session if you connected one) until `/forget`, plus short-lived caches of public data. Everything kept, where it goes and for how long is in the [privacy policy](https://sophr.vercel.app/privacy.html).
- **The bot works in private chats only.** In a group, everyone would see the wallet and its habits, and any member could change them.
- **One Coingecko budget, split by channel.** The proxy, the bot, its watcher and the Blink each get their own share of the key's budget, and each IP, chat or Blink user their own minute and day, so one of them running hot cannot stop the others. When a check cannot run, the buy goes through as normal (fail-open), so this is what keeps Sophr checking for everyone.
- **Not financial advice.** Sophr shows your own record and tested base rates. The decision stays yours.

## Status: what is tested, what is not
- **Tested:**
  - The JS core matches the Python research, wallet by wallet (625/625).
  - The card runs against fake Wallet Standard and legacy wallets, and the background worker against the live API.
  - The proxy is live.
  - The check takes 3.6 s cold and 9 ms after warm-up.
  - The bot passed an end-to-end run with real Coingecko data and Telegram faked locally.
  - Buying from the bot passed an end-to-end run with Phantom faked by a test key pair: connect, the check with buttons, Cancel, the reason, a real Jupiter swap with the memo, signing, and the send to mainnet (refused there, since the test wallet holds no SOL). The memo swap passed `simulateTransaction`.
  - The Blink's check ran on a live wallet. Its swap, with and without the memo, passed `simulateTransaction` on mainnet.
- **Not yet:**
  - The bot has not run on real Telegram yet. It goes live once its token is set, see [Telegram bot](#telegram-bot).
  - No swap from the Blink or the bot has been signed in a real wallet and sent yet. One small real buy with Phantom on a phone is the last check.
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
- `api/action.js`, `api/_lib/memo.js`, `site/actions.json`, `site/blink.html`: the Sophr Blink.
- `site/try.html`: the card on a made-up trading screen. `scripts/build.sh` copies the extension's code next to it.
- `api/tg.js`, `api/tg-watch.js`, `api/_lib/`: the Telegram bot. It uses the same core, signals and research numbers as the extension.
- `api/wallet.js`, `api/_lib/phantom.js`, `api/_lib/jup.js`: buying from the bot with Phantom (`tweetnacl` for Phantom's encryption is the only server dependency).
- `research/`: pre-registrations, scripts and aggregate results. Wallet data is not committed. Results are aggregates or per anonymized wallet id.
- `store/`: the Chrome Web Store listing (texts, permission notes, privacy answers in [store/listing.md](store/listing.md)) and its images, rendered by `store/make_images.sh`. The privacy policy is `site/privacy.html`. The explainer film on the landing page is `site/film.js`. `store/film.js` renders it to video frames (`site/film.html`), and the command for ffmpeg is at the top of that file.
- `scripts/pack.sh`: builds the download zip. `scripts/test.js`: tests that need no key and no data (CI runs them on each push). `scripts/tg-test.js`: a local end-to-end test of the bot with real Coingecko data.

## Telegram bot
There is one Sophr bot for everyone, so traders do not make their own. Open it in Telegram and send a token, a link or `/check <wallet>`:
- **Paste a token or a link** (Dexscreener, Photon, Axiom, pump.fun or Jupiter): the same check as the card, for the wallet you set with `/wallet`. Without Phantom connected, the reply ends with a link to the Sophr Blink.
- `/connect`: links Phantom on your phone. From then on a check comes with buy buttons (0.1, 0.5 or 1 SOL). A tap opens Phantom with a Jupiter swap; you approve it there and the bot posts the result with a Solscan link. When Sophr would stop the buy, the buttons are Cancel and Buy anyway; buying anyway first asks why, and that reason goes onchain with the buy in a memo. `/disconnect` drops the session.
- `/check <wallet>`: that wallet's habits and what each one cost.
- `/watch`: an alert a few minutes after a buy that looks like tilt. `/stop` ends it.
- `/forget`: deletes your wallet, watch and Phantom session from the bot.

The bot runs in the same Vercel project as the site and the proxy, and it uses the same Coingecko budget.

**Setting up the bot (maintainer, once)**
1. Create the bot with [@BotFather](https://t.me/BotFather), and give it the Sophr picture with `/setuserpic` and `brand/avatar.png`.
2. In Vercel, set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (any random string) and `CRON_SECRET` (another random string). `COINGECKO_API_KEY` is already there for the proxy.
3. Add Upstash Redis from the Vercel Marketplace. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and it is where the bot keeps `/wallet` and `/watch` and where the proxy and the bot count the shared Coingecko budget. Without it, the bot still answers `/check <wallet>` and `<wallet> <token>`, and the budget is counted per instance.
4. Redeploy, then run once: `curl -X POST -H "x-sophr-setup: <TELEGRAM_WEBHOOK_SECRET>" https://<your-domain>/api/tg`. This registers the webhook and the command menu (the secret goes in a header, so it stays out of request logs).
5. For `/watch` alerts, add the repository secret `SOPHR_CRON_SECRET` (same value as `CRON_SECRET`). `.github/workflows/tg-watch.yml` then calls the watcher every 5 minutes.
6. Optional limits: `CG_BUDGET_PER_MIN` and `CG_BUDGET_PER_DAY` cap how many calls reach Coingecko in total (defaults 400 and 15000; keep them below your plan). Of that, the proxy may use 60%, the bot 25%, its watcher 15% and the Blink 15% (`api/_lib/budget.js`). Per day, `CG_IP_PER_DAY` caps one IP on the proxy (default 2000), `CG_CHAT_PER_DAY` one chat (default 400) and `CG_BLINK_PER_DAY` one IP on the Blink (default 200). `SOPHR_MAX_WATCHERS` caps `/watch` chats (default 200).

## Setup
**Use it.** Download the zip from [sophr.vercel.app](https://sophr.vercel.app) and unzip it: you get a `sophr-extension` folder. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick that folder (the one with `manifest.json` directly inside). Then connect your wallet on any Solana dApp. No key is needed. To try it without installing, open [the card on a made-up trading screen](https://sophr.vercel.app/try.html) or [the replay](https://sophr.vercel.app/app/ui/replay.html).

**Run your own copy.**
1. Copy `.env.example` to `.env` and set `COINGECKO_API_KEY`. In Vercel, set it as an environment variable.
2. Run the site locally:
   ```bash
   sh scripts/pack.sh && sh scripts/build.sh && python3 -m http.server 8080 --directory site
   ```
3. Deploy with `vercel --prod`. Vercel serves `site/` and the functions in `api/`. To use your own proxy, point `PROXY` in `extension/src/cg.js` and `host_permissions` in `extension/manifest.json` at your domain.
4. For the bot, see [Telegram bot](#telegram-bot).

**Tests.** `npm test` runs `scripts/test.js`: the core's rules, the shared trade fetcher, the history cache, per-request deadlines, the budgets, the bot's store and group rule, the memo, the signed links and Phantom's encryption, all on made-up data with Coingecko, Telegram and the store faked. CI runs it on every push. The checks on real data (parity with the Python research on 625 wallets, the live background worker, the bot end to end) need the research data, which is not in the repository; see [extension/README.md](extension/README.md#tests). `extension/test/fake-wallet.js` and `chrome-stub.js` are on the live site on purpose: [try.html](https://sophr.vercel.app/try.html) runs the card with them.
