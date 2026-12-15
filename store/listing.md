# Chrome Web Store submission

Everything needed to submit Sophr to the Chrome Web Store. Each section matches a tab or field in the developer dashboard (https://chrome.google.com/webstore/devconsole), so the text can be copied as it is.

## 0. Before you start (once)

1. Sign in to the developer dashboard with the Google account that should own Sophr, and pay the one-time registration fee.
2. Turn on 2-step verification for that Google account. The dashboard does not let you publish without it.
3. **Account tab:** set the publisher name (for example `Sophr`) and verify the contact email. Without a verified email you cannot submit.
4. **Trader status (EU):** declare whether you are a trader. A free hobby or hackathon project that earns nothing is usually "non-trader". If you declare trader, your address and phone number are shown on the listing.

## 1. Build the package

```bash
sh scripts/pack.sh
```

This writes `dist/sophr-webstore-<version>.zip`, with `manifest.json` at the zip's root, which is what the store wants. It also writes `site/download/sophr-extension.zip`, the folder-style zip for the site. The script refuses to pack if it finds something that looks like an API key. For every new upload, raise `version` in `extension/manifest.json` first.

Dashboard: **Items › New item › upload** `dist/sophr-webstore-0.1.10.zip`.

## 2. Store listing tab

**Name** (from the manifest)
Sophr: your worst habits, caught before the trade

**Summary** (from the manifest, at most 132 characters)
Reads your trading history, learns your bad habits, and catches them before you sign. Read-only.

**Category:** Tools
**Language:** English

**Description**
```
Sophr is for Solana memecoin traders who decide in seconds and know their PnL better than their habits.

Sophr reads your trading history, learns your bad habits, and catches them as they happen. Chasing a winner, revenge after a loss, overtrading: you see what each one has cost you. Chasing a winner is stopped before your wallet opens; the rest get a notice. When Sophr stops a buy, Cancel is the default. To buy anyway, you say why.

WHY ADDING TO A WINNER IS STOPPED
On independent wallets we never trained on, add-ons above 1.1× the first entry returned a median −53%. All other buys returned −6%. The further above the first buy, the worse: a median −29% between 1.1× and 1.5×, −83% above 2×. Over thirty habits were tested this way; only this one earned a block. The pre-registrations, scripts and results are public.

WHAT YOU GET
• The card. When a buy matches a habit you set to block, it opens before your wallet does and shows what that habit has cost you.
• Your game. Sizing up after a loss, jumping straight back in, long sessions, overtrading and more, each with your own record. For every habit you choose off, notice or block and set your own threshold (each starts at the recommended value), or take Sophr's suggestions based on what each habit cost you.
• Notices. A short note in the corner while your buy goes through, for habits you want to see but not stop.
• The Sophr log. For every time Sophr stepped in, it shows what the token did after you cancelled, and what your buy did when you went ahead. When Sophr was wrong, the log says so.
• The replay. It plays back a real, anonymized wallet's 90 days, with and without Sophr.
• Trading bots and platforms (such as Axiom). These trade without a wallet popup. Paste the wallet address they give you, and a watcher notifies you after a buy that looks like tilt: within a minute while you trade, within 10 minutes otherwise.

READ-ONLY
Sophr never signs, never sees private keys and never changes a transaction. If it cannot decide within 8 seconds, your transaction goes through as normal. Your settings and log stay in your browser. No account, no analytics, no ads.

Works with Phantom, Solflare, Backpack and other Wallet Standard wallets, on Jupiter, Raydium, pump.fun and other Solana dApps. On your phone, the Sophr Telegram bot runs the same check.

Code and research: https://github.com/thomasdevving/sophr
Powered by Coingecko API. Not financial advice.
```

**Images** (in `store/images/`, built by `sh store/make_images.sh`; all 24-bit PNG without alpha, as the dashboard asks, except the icon)
- Store icon 128×128: `store/images/icon-128.png` (the mark on 96×96, with the 16 px transparent border Google asks for)
- Screenshots 1280×800, in this order:
  1. `1-stop.png`: the card stopping an add-on buy.
  2. `2-notice.png`: a notice while the buy goes through.
  3. `3-replay.png`
  4. `4-your-game.png`
  5. `5-log.png`

  Shots 1 and 2 are the real card and notice on a made-up trading screen (`extension/test/trade-screen.html`), with the record of an anonymized research wallet. Shots 3 and 4 use anonymized research wallets, and shot 5 uses sample entries and says so in the image.
- Small promo tile 440×280: `promo-small.png`
- Marquee 1400×560 (optional): `promo-marquee.png`
- Promo video (optional): a YouTube link to `store/sophr-promo.mp4`, if you upload it there.

**Official URL / homepage:** https://sophr.vercel.app
**Support URL:** https://github.com/thomasdevving/sophr/issues

## 3. Privacy tab

**Single purpose**
```
Sophr helps Solana traders catch their own costly trading habits before they trade. It reads the wallet's public trade history, learns which habits have cost the user money (such as adding to a token far above the first entry, buying back in right after a loss, or overtrading), and checks each buy against them before the wallet asks the user to sign. Depending on the user's settings, it shows a notice or holds the buy until the user decides. It is read-only: it never signs, never sees private keys and never changes a transaction.
```

**Permission justifications** (the dashboard has one field for host permissions: paste the host permission and the content scripts rows together, as in the reply below)

| Permission | Justification to paste |
|---|---|
| `storage` | Keeps the user's settings, wallet address, a cache of their public trade history and the Sophr log on their own device, so checks are fast and the log survives restarts. |
| `unlimitedStorage` | The cached trade history of an active trader (90 days, often thousands of trades) plus the Sophr log can grow past the default 10 MB limit. Without it the cache is dropped and every check has to download the history again, which makes the check before signing too slow. All data stays on the device. |
| `alarms` | Wakes the trade watcher once a minute; it fetches new trades every minute while the user trades on a site, and every 10 minutes otherwise. On trading bots and platforms without a wallet popup (such as Axiom), there is no signing popup to intercept, so Sophr notifies the user right after a costly buy lands. |
| `notifications` | Shows the trade watcher's alert right after a buy that matches one of the user's costly habits lands, on trading bots and platforms (such as Axiom) where Sophr cannot show its card before signing. Only habits the user has not turned off send an alert. |
| `sidePanel` | Opens Sophr's settings in Chrome's side panel, next to the dApp the user trades on, so they can change a habit's setting and see the effect at the next buy without leaving the page. It opens only when the user asks for it from Sophr's popup. |
| Host permission `https://sophr.vercel.app/*` | Sophr's read-only proxy to the Coingecko on-chain API, so users need no API key. It returns public trade history and token prices as JSON. |
| Content scripts on `https://*/*` | Solana dApps live on many domains, and new ones appear daily. To check a buy before the wallet popup opens, Sophr must wrap the signing methods of the wallet the page uses (Wallet Standard and window.solana) on whichever site the user trades. It wraps only those functions, where the wallet keeps them: the wallet object the dApp sees stays the same. That script runs in the page's main world, because the wallet objects live there; it talks to the extension over a private message channel. It runs in all frames because many dApps load their swap widget in an iframe. The script changes no transaction: it either lets the wallet's own popup open, or stops it when the user presses Cancel. On sites without a Solana wallet it does nothing. |
| Web accessible resources (fonts) | The warning card is drawn inside a closed shadow root on the dApp page and loads Sophr's two fonts from the extension. |

**Remote code:** No, I am not using remote code. All JavaScript ships in the package. The proxy returns only JSON data.

**Data usage.** Tick these:
- **Financial and payment information:** the user's public wallet address, their public on-chain trade history, and the transaction they are about to sign.
- **Website content:** the token address in the page URL on trading sites, used to start the price lookup early.
- **User activity:** the label of a clicked button ("Buy", "Sell"), read to tell a sale from a buy. It stays in memory for 15 seconds and is never stored or sent.

Then certify all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://sophr.vercel.app/privacy.html

## 4. Test instructions tab (for the reviewer)

Username and password: leave empty (Sophr has no accounts).

Additional instructions:
```
No account or API key is needed.

1. After install, the settings page opens. The Replay and Your game tabs work right away with anonymized research wallets (no wallet needed).
2. To see your own data, paste any public Solana wallet address that has made swaps in the last 90 days into "Your wallet" and save. Your game then shows that wallet's habits, and the suggestions button sets off / notice / block per habit.
3. The warning card appears when a connected wallet that already holds a token is asked to sign a buy of that token far above its first entry. Sophr never signs or sends anything itself, so this needs a real wallet and a real trade; the card can be cancelled without any transaction being sent.
4. If Sophr cannot decide within 8 seconds, or the network is down, the wallet opens as normal.

Source code, including a local test page with a fake wallet (extension/test/harness.html), is public at https://github.com/thomasdevving/sophr
```

## 5. Distribution tab
- Visibility: Public, or Unlisted for a first review round.
- Regions: all.
- Pricing: free.

## 6. Submit
- Press **Submit for review**. Leave "publish automatically after review" on, or turn it off to publish by hand.
- Expect an in-depth review that can take longer than a few days: content scripts on all sites, plus a script in the page's main world, always get one. The justifications above are written for that review.
- If the review asks questions, answer in the dashboard; do not upload a new version while a review is running unless they ask for one.
