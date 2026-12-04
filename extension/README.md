# Tilt browser extension

Tilt warns you **before you sign** a buy that adds to a Solana token you already hold, at a price more than 10% above your first entry. That habit is "chasing your own winner". It is the one tilt state that held up out-of-sample in our research: on 612 independent holdout wallets, blocking these buys beat simply trading smaller in 67% of them (see `../RESULTS.md`).

## Install (unpacked)
1. Open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked**, and pick this `extension/` folder.
2. The settings page opens. Paste a Coingecko API key (Analyst plan or higher) and click **Test**.
3. Connect your wallet on any Solana dApp (Jupiter, Raydium, …). Tilt picks up the address. For Axiom, paste the wallet address Axiom shows you into the settings.
4. Click the Tilt icon, then **Open replay**, to see the demo.

## How it works
| Where you trade | What Tilt does |
|---|---|
| dApps that ask your wallet to sign (Phantom, Solflare, Backpack via Wallet Standard, or legacy `window.solana`) | `src/inject.js` wraps the wallet's sign methods. Before the wallet popup opens, Tilt reads which tokens the transaction touches (from the page URL and the transaction's account keys) and checks your history. If it is an add-on above your entry, a card appears. **Cancel buy** is the default; **Buy anyway** needs a typed reason and is logged. |
| Axiom and other embedded-wallet platforms (they sign through Turnkey, with no wallet popup) | The **trade watcher** (`background.js`) polls your wallet's trades every minute. It sends a system notification right after a pyramid buy lands, so you are warned before the *next* one. An **experimental click guard** on axiom.trade intercepts Buy buttons; it depends on Axiom's page layout and has not been tested on the live site. |
| Anywhere | **Replay** (`ui/replay.html`) plays back 90 days of a wallet: two anonymized holdout wallets, or your own via Coingecko. It shows every buy Tilt would have caught and three equity curves: actual, "just trade smaller" at the same capital, and with Tilt. |

**Alert levels.** Both come from the frozen research recipes.
- **Amber:** the price is more than 1.1× your first entry in the current holding.
- **Red:** the price is more than 1.65× your first entry, in a pool with under $1.55M of 24-hour volume. If the volume is unknown, red means more than 2× your entry.

**Data (Coingecko Pro on-chain API).**
- `/onchain/networks/solana/wallets/{addr}/trades`: your history.
- `/onchain/wallets/{addr}/pnl`: replay outcomes.
- `/onchain/networks/solana/tokens/{mint}/pools`: current price and 24-hour volume.
- `/onchain/simple/networks/solana/token_price`: price fallback.
- `/onchain/networks/solana/pools/{pool}`: pair URL to token.

## Privacy and safety
- **Read-only.** Tilt never signs, never sees private keys, and never changes a transaction. It can only let your wallet's own popup open, or stop it when you press Cancel.
- **Fails open.** If Tilt can't decide within 8 seconds, or anything errors, your transaction goes through as normal.
- **Your key stays local.** The API key and your Tilt log stay in `chrome.storage.local`. Tilt talks only to `pro-api.coingecko.com`.

## Tests
From the repo root:
```bash
node extension/test/parity.js data/tilt/parity_expected.json     # JS core == Python research, wallet by wallet (625/625)
node extension/test/bg-live.js data/tilt/w2/<wallet>.json         # background worker against the live Coingecko API
python3 -m http.server 8765 --directory extension                 # then open /test/harness.html
```
- `parity.js` and `bg-live.js` need the local research data (`data/` is not committed) and `.env`.
- `test/harness.html` runs the real `inject.js` and `content.js` against a fake Wallet Standard wallet, a fake legacy provider and a fake dApp. It covers cancel, a normal buy with no card, and override with a reason.

## Known limits
- Not yet tested in Chrome with a real wallet extension. The page hook is tested against fake wallets that follow the Wallet Standard and legacy interfaces.
- Token detection uses the page URL and the transaction's *static* account keys. A token referenced only through an address lookup table can be missed, and Tilt then fails open.
- Tilt cannot shrink a transaction a dApp has already built. "Half size" exists in the replay as a simulation; live, the choices are cancel or proceed.
- The Coingecko key lives in the browser. A public release would put a small proxy in front of the API.
- Regenerate the demo data after a new research run with `python extension/tools/select_demo.py && node extension/tools/export_demo.js`.
