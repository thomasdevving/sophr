# Tilt

Tilt is a Chrome extension for Solana traders. It checks every buy before your wallet asks you to sign, and stops you when you are about to add to a token you already hold, far above your first entry.

On 612 independent holdout wallets, blocking those buys beat simply trading smaller in 67% of them. On 778 fresh wallets fetched later, it was 67% again.

Tilt also shows the rest of your game: how you trade after a loss, sizing up to win it back, long sessions, overtrading. By default it gives a notice for these instead of blocking them, because blocking them did not beat trading smaller on either wallet set. Every warning is the user's choice: off, notice or block.

- `extension/`: the extension (Manifest V3). Install steps and how it works: [extension/README.md](extension/README.md).
- `site/`: the landing page, hosted on Vercel. `scripts/build.sh` copies the extension's UI into `site/app/` so the page and the replay demo run the same code as the extension.
- `scripts/pack.sh`: builds `site/download/tilt-extension.zip`, the download on the site.
- `api/cg.js`: a small Vercel function that forwards the few read-only Coingecko endpoints Tilt uses, so users need no API key. The key lives only in the Vercel environment (`COINGECKO_API_KEY`).
- `research/`: the study behind every number: pre-registrations, scripts and aggregate results. Wallet data is not committed; results are per anonymized wallet id or aggregates.

## Run the site locally
```bash
sh scripts/build.sh && python3 -m http.server 8080 --directory site
```

## Data
Prices, trades and PnL come from the Coingecko on-chain API. The research behind the figures is in `research/`. Tilt is read-only: it never signs and never holds keys. Not financial advice.
