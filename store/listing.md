# Chrome Web Store listing

These are the texts and answers for the Chrome Web Store developer dashboard. Each section matches a field in the dashboard, so it can be copied as it is. Upload `site/download/sophr-extension.zip` (built by `scripts/pack.sh`). The images are in `store/images/`, built by `store/make_images.sh`.

## Store listing tab

**Name** (from the manifest, at most 75 characters)
Sophr: stop chasing your own winners

**Summary** (from the manifest, at most 132 characters)
Stops a Solana buy before you sign when it adds to a token you already hold, far above your first entry. Read-only.

**Category:** Productivity › Tools
**Language:** English

**Description**
```
Sophr is for Solana memecoin traders who decide in seconds and give it back on the add-on.

Before your wallet asks you to sign a buy, Sophr checks it against your own trading history. If you are about to add to a token you already hold, far above your first entry, Sophr stops you first. Cancel is the default. To buy anyway, you type the reason.

WHY THIS HABIT
On independent wallets we never trained on, add-ons above 1.1× the first entry returned a median −53%. All other buys returned −6%. A rule that blocked those add-ons beat just trading smaller for 67% of 612 wallets, and for 67% of 778 fresh wallets checked later. The pre-registrations, scripts and results are public.

WHAT YOU GET
• The card. It shows how far above your entry you are, what add-ons at that level did, and how your own add-ons went.
• Your game. It shows sizing up after a loss, jumping straight back in, long sessions and overtrading, each with your own record. For each habit you choose off, notice or block.
• The Sophr log. For every time Sophr stepped in, it shows what the token did 24 hours after you cancelled, and what your buy did when you went ahead. When Sophr was wrong, the log says so.
• The replay. It plays back a real, anonymized wallet's 90 days, with and without Sophr.
• Axiom and other embedded wallets. A watcher notifies you seconds after a buy lands.

READ-ONLY
Sophr never signs, never sees private keys and never changes a transaction. If it cannot decide within 8 seconds, your transaction goes through as normal. Your settings and log stay in your browser. No account, no analytics, no ads.

Works with Phantom, Solflare, Backpack and other Wallet Standard wallets, on Jupiter, Raydium, pump.fun and other Solana dApps.

Code and research: https://github.com/thomasdevving/sophr
Not financial advice.
```

**Images** (in `store/images/`)
- Store icon 128×128: `extension/icons/128.png`
- Screenshots 1280×800: `1-card.png`, `2-replay.png`, `3-your-game.png`, `4-log.png`. The log shot uses sample entries and says so in the image. The other shots use the anonymized research wallets.
- Small promo tile 440×280: `promo-small.png`
- Marquee 1400×560 (optional): `promo-marquee.png`

**Official URL / homepage:** https://sophr.vercel.app
**Support URL:** https://github.com/thomasdevving/sophr/issues

## Privacy tab

**Single purpose**
```
Sophr warns Solana traders before they sign a buy that matches a costly trading habit, mainly adding to a token they already hold far above their first entry. It does this by checking the transaction against the wallet's public trade history.
```

**Permission justifications**

| Permission | Justification to paste |
|---|---|
| `storage` | Keeps the user's settings, wallet address, a cache of their public trade history and the Sophr log on their own device, so checks are fast and the log survives restarts. |
| `alarms` | Runs the trade watcher once a minute. On platforms with embedded wallets (such as Axiom), there is no signing popup to intercept, so Sophr notifies the user right after a costly buy lands. |
| `notifications` | Shows the trade watcher's alert after such a buy, and notices the user turned on. |
| Host permission `https://pro-api.coingecko.com/*` | Used only when the user adds their own Coingecko API key: it fetches their public trade history and token prices directly from Coingecko. |
| Host permission `https://sophr.vercel.app/*` | Sophr's read-only proxy to the Coingecko on-chain API, so users need no API key. It returns public trade history and token prices. |
| Content scripts on `https://*/*` | Solana dApps live on many domains, and new ones appear daily. To check a buy before the wallet popup opens, Sophr must wrap the signing methods of the wallet the page uses (Wallet Standard and `window.solana`) on whichever site the user trades. The script changes no transaction. It either lets the wallet's own popup open, or stops it when the user presses Cancel. On sites without a Solana wallet it does nothing. |
| Web accessible resources (fonts) | The warning card is drawn inside a shadow root on the dApp page and loads Sophr's two fonts from the extension. |

**Remote code:** No, I am not using remote code. All JavaScript ships in the package. The proxy returns only JSON data.

**Data usage.** Tick these:
- **Financial and payment information:** the user's public wallet address, their public on-chain trade history, and the transaction they are about to sign.
- **Website content:** the token address in the page URL on trading sites, used to start the price lookup early.

Then certify all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://sophr.vercel.app/privacy.html

## Distribution tab
- Visibility: Public, or Unlisted for a first review round.
- Regions: all.
- Pricing: free.

## Before submitting
- Register a Chrome Web Store developer account (one-time fee) and verify the contact email.
- Bump `version` in `extension/manifest.json` for every new upload.
- Expect a longer review. Content scripts on all sites, plus a script in the page's main world, trigger an in-depth review. The justifications above are written for that review.
