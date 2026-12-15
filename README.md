# Sophr

*Sophr* comes from *sophrosyne*, the Greek word for self-restraint.

**Your worst habits, caught before the trade.** Sophr reads your trading history, learns your bad habits, and catches them as they happen. Chasing a winner, revenge after a loss, overtrading: you see what each one has cost you. Chasing a winner is stopped before your wallet opens; the rest get a notice. Read-only.

- **Try it without installing:** [try the card](https://sophr.vercel.app/try.html) on a made-up trading screen, or [the replay](https://sophr.vercel.app/app/ui/replay.html), which plays back a real (anonymized) wallet's 90 days with and without Sophr.
- **Site and download:** [sophr.vercel.app](https://sophr.vercel.app)
- **Buy through a check:** [the Sophr Blink](https://sophr.vercel.app/blink.html), a Solana Action. It checks the buy against your own history, then hands you a Jupiter swap to sign.
- **On your phone:** a Telegram bot. Paste a token or a Dexscreener, Photon, Axiom, pump.fun or Jupiter link, and it answers with the same check. Connect Phantom with `/connect` and buy buttons come with the check: you sign each buy in Phantom ([how](#telegram-bot)).

## For judges
**Entry for** Long Tail: Trading & Financial Markets with Coingecko Data (Superteam Earn × Coingecko).

**Demo video (3 min):** [watch it here](VIDEO_LINK)

**See it work, fastest first:**
1. **[Try the card](https://sophr.vercel.app/try.html)** (1 minute, nothing to install). A made-up trading screen with a fake wallet. Press Buy: the extension's real card code stops the buy before the wallet opens. Pick another buy on the left to see a notice, a different habit, or no warning at all.
2. **The extension on a real dApp:** [download it](https://sophr.vercel.app/download/sophr-extension.zip) and load it unpacked ([steps](#setup)). Paste any public wallet into its settings to see that wallet's habits right away.
3. **[The Telegram bot](https://t.me/sophr_bot)** (nothing to install, on your phone or desktop). Send a token or a Dexscreener, Photon, Axiom, pump.fun or Jupiter link, set your wallet with `/wallet`, and you get the same check as the card, on live Coingecko data. `/check <wallet>` shows any public wallet's habits and what each one cost. With `/connect`, buy buttons come with the check and you sign each buy in Phantom ([more](#telegram-bot)).
4. **[The replay](https://sophr.vercel.app/app/ui/replay.html)**: a real, anonymized wallet's 90 days, with and without Sophr.

**Fastest path through the code:**
1. [`extension/src/inject.js`](extension/src/inject.js) wraps the wallet's signing methods (Wallet Standard and `window.solana`) and holds the request until Sophr answers.
2. [`extension/background.js`](extension/background.js) runs the check: history and prices from Coingecko through the proxy, the verdict, the log and the watcher.
3. [`extension/src/core.js`](extension/src/core.js) and [`mind.js`](extension/src/mind.js) hold the rules: `core.js` the chase rule, `mind.js` the other habits. `core.js` matches the Python research wallet by wallet ([`extension/test/parity.js`](extension/test/parity.js), 625/625, rerun on 15 December: [results](extension/test/results/checks-2026-12-15.md)).
4. [`extension/src/content.js`](extension/src/content.js) draws the card and the notices.
5. [`api/action.js`](api/action.js) is the Blink, [`api/cg.js`](api/cg.js) the read-only Coingecko proxy, [`api/_lib/bot.js`](api/_lib/bot.js) the bot, and [`api/wallet.js`](api/wallet.js) with [`api/_lib/phantom.js`](api/_lib/phantom.js) buying from the bot with Phantom.
6. [`research/`](research/) holds the pre-registrations, then the results.

**What is real and what is not:** everything is real, except on [Try the card](https://sophr.vercel.app/try.html). That page shows how Sophr works without installing the Chrome extension, so the trading platform and the price movement there are made up.

**Built during the hackathon.** Everything here was built from 1 December 2026 onwards: the first commit is from 4 December 2026, and nothing existed before it.

## The problem
Most traders know their PnL, but not the habits behind it. Chasing a winner, revenge after a loss, sizing up to win it back, long sessions, overtrading: in the moment each one feels like a decision. Your trading history shows what each one has cost you, but nobody looks at it in the second before they sign.

Sophr does. Every buy is measured against your own history, at the moment you click swap. Buying more of a token you hold above 1.1× your first buy is stopped before your wallet opens. Jumping back in after a loss, trying to win it back, long sessions and overtrading get a notice before you sign; sizing up after a loss shows once the buy lands, since Sophr needs its size. Each one is your call: off or notice, and block for every habit Sophr can see before you sign. The [evidence page](https://sophr.vercel.app/evidence.html) shows how the rules were tested on wallets they never saw. The scripts, pre-registrations and results are in [`research/`](research/); the wallet data they ran on is not committed.

## What you get
| | |
|---|---|
| **The card** | Shown before the wallet popup opens. It says how far above your entry you are, what add-ons at that level did, and how *your own* add-ons went. Cancel is the default. Buying anyway takes a typed reason. |
| **Notices** | Show the other habits, with your record for each one. On trading bots and platforms without a wallet popup (such as Axiom), a watcher alerts you right after a buy lands. |
| **Sophr log** | Shows every time Sophr stepped in and what happened after: what the token did 24 h after you cancelled, and what your buy did when you went ahead. When Sophr was wrong, the log says so. You can filter it by date. |
| **Telegram bot** | The same check without the extension. `/check` shows your habits, and `/watch` alerts you after a buy that looks like tilt. With Phantom connected, you buy from the chat: buy buttons under the check, Cancel first when Sophr would stop it, and to buy anyway you say why. You sign each buy in Phantom. |
| **Sophr Blink** | A Solana Action that runs the check for the wallet you connect, then hands you a Jupiter swap to sign. To buy past a warning you type why, and the reason goes onchain with the buy. On a computer, the bot links to it after every check. |
| **Replay** | A wallet's 90 days with three equity curves: actual, "just trade smaller", and with Sophr. |
| **Settings beside the dApp** | Each habit set to off, notice or block (off or notice for the ones that need the buy's size), with your own record next to it. They open in Chrome's side panel, next to the page you trade on, so a change shows at your next buy. |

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
- **Data.** Prices and trades come from the Coingecko on-chain API through a small proxy (`api/cg.js`) that forwards only read-only endpoints. The API key lives only in the Vercel environment. The extension keeps your settings and log in `chrome.storage.local`. The bot keeps a record per chat (wallet, alert settings, and the Phantom session if you connected one) until `/forget`, plus short-lived caches of public data. Everything kept, where it goes and for how long is in the [privacy policy](https://sophr.vercel.app/privacy.html).
- **The bot works in private chats only.** In a group, everyone would see the wallet and its habits, and any member could change them.
- **One Coingecko budget, split by channel.** The proxy, the bot, its watcher and the Blink each get their own share of the key's budget, and each IP, chat or Blink user their own minute and day, so one of them running hot cannot stop the others. When a check cannot run, the buy goes through as normal (fail-open), so this is what keeps Sophr checking for everyone.
- **Not financial advice.** Sophr shows your own record and tested base rates. The decision stays yours.

## Status: what is tested, what is not
- **Tested:**
  - The JS core matches the Python research, wallet by wallet (625/625, rerun on 15 December: [results](extension/test/results/checks-2026-12-15.md)).
  - On a real wallet, in Chrome on Windows with Jupiter (14 December, versions 0.1.6 and 0.1.8): the install and the welcome tour, the popup and the side panel, every habit set to off, notice and block and kept after a reload, notices showing while Phantom opens without holding it back, a new token and a sale to USDC passing with no card, the log with its date filter, and the replay of that wallet's own 90 days. Every request was rejected in Phantom, so no money moved. A retest on 0.1.10 confirmed that a swap rejected in Phantom no longer counts as a buy, the "not listed yet" notice shows at most once per token and only after a signed buy, and a swap into USDC or SOL never counts as a buy.
  - The card, with Cancel and Buy anyway with a reason, runs against fake Wallet Standard and legacy wallets and in the welcome tour. The background worker runs against the live API.
  - The site was checked at 320, 390 and 1600 px wide.
  - The proxy is live.
  - The check takes 3.6 s cold and about 60 ms after warm-up (median of three runs against the live proxy, 15 December: [results](extension/test/results/checks-2026-12-15.md)).
  - The bot runs live as [@sophr_bot](https://t.me/sophr_bot), and it passed an end-to-end run with real Coingecko data.
  - Buying from the bot passed an end-to-end run with Phantom faked by a test key pair: connect, the check with buttons, Cancel, the reason, a real Jupiter swap with the memo, signing, and the send to mainnet (refused there, since the test wallet holds no SOL). The memo swap passed `simulateTransaction`.
  - The Blink's check ran on a live wallet. Its swap, with and without the memo, passed `simulateTransaction` on mainnet.
- **Not yet:**
  - The Chrome Web Store listing is ready ([store/listing.md](store/listing.md)) but not submitted yet.
- **Users:** no outside users yet. Tell us what Sophr got wrong in [Issues](https://github.com/thomasdevving/sophr/issues/new?template=feedback.md). That feedback shapes the defaults.

## Built in public
Each research step was committed before its results:
- a pre-registration with the metric and the bar to clear
- then the run
- then the result, including the ones that failed

A personal chase threshold missed its bar in the first run. A corrected run met it, but since the fix came after that first result, it counts as a lead for a new test, not a pass. A calmer default for traders whose chasing never cost them missed its bar. The results say so, and the defaults did not change. The commit history shows the order.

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
There is one Sophr bot for everyone: [@sophr_bot](https://t.me/sophr_bot). Open it in Telegram and send a token, a link or `/check <wallet>`:
- **Paste a token or a link** (Dexscreener, Photon, Axiom, pump.fun or Jupiter): the same check as the card, for the wallet you set with `/wallet`. Without Phantom connected, the reply ends with a link to the Sophr Blink.
- `/connect`: links Phantom on your phone. From then on a check comes with buy buttons (0.1, 0.5 or 1 SOL). A tap opens Phantom with a Jupiter swap; you approve it there and the bot posts the result with a Solscan link. When Sophr would stop the buy, the buttons are Cancel and Buy anyway; buying anyway first asks why, and that reason goes onchain with the buy in a memo. `/disconnect` drops the session.
- `/check <wallet>`: that wallet's habits and what each one cost.
- `/watch`: an alert after a buy that looks like tilt, usually within 5 minutes (up to 30 when many chats watch). `/stop` ends it.
- `/forget`: deletes your wallet, watch and Phantom session from the bot.

The bot runs in the same Vercel project as the site and the proxy, and it uses the same Coingecko budget.

## Setup
**Use it.** Download the zip from [sophr.vercel.app](https://sophr.vercel.app) and unzip it: you get a `sophr-extension` folder. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick that folder (the one with `manifest.json` directly inside). Then connect your wallet on any Solana dApp. No key is needed. To try it without installing, open [the card on a made-up trading screen](https://sophr.vercel.app/try.html) or [the replay](https://sophr.vercel.app/app/ui/replay.html).

**Run your own copy.**
1. Copy `.env.example` to `.env` and set `COINGECKO_API_KEY`. In Vercel, set it as an environment variable.
2. Run the site locally:
   ```bash
   sh scripts/pack.sh && sh scripts/build.sh && python3 -m http.server 8080 --directory site
   ```
3. Deploy with `vercel --prod`. Vercel serves `site/` and the functions in `api/`. To use your own proxy, point `PROXY` in `extension/src/cg.js` and `host_permissions` in `extension/manifest.json` at your domain.

**Tests.** `npm test` runs `scripts/test.js`, `scripts/test-api.js` and `extension/test/bg-recent.js`: the core's rules, the shared trade fetcher, the history cache, per-request deadlines, the budgets, the bot's store and group rule, the memo, the signed links and Phantom's encryption, all on made-up data with Coingecko, Telegram and the store faked. CI runs it on every push. The checks on real data (parity with the Python research on 625 wallets, the live background worker, the bot end to end) need the research data, which is not in the repository; see [extension/README.md](extension/README.md#tests). `extension/test/fake-wallet.js` and `chrome-stub.js` are on the live site on purpose: [try.html](https://sophr.vercel.app/try.html) runs the card with them.
