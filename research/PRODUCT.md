# Tilt: product context

## What it is
Tilt is a Chrome extension for Solana memecoin traders. Before you sign a buy, it warns you if that buy adds to a token you already hold at a price more than 10% above your first entry ("chasing your own winner"). In the research, this was the one tilt habit that lost money out-of-sample. On embedded-wallet platforms such as Axiom, a watcher sends a notification seconds after such a buy lands.

## Who uses it
- **Traders.** Active Solana memecoin traders using Jupiter, Axiom, Photon and other dApps. They often trade late at night on a dark trading terminal, decide in seconds, and are fluent in charts, PnL and position language.
- **Judges.** Hackathon judges (Superteam Earn × Coingecko "Long Tail: Trading"). They ask: are the numbers right, and is the risk handled? They open the replay first.

## Surfaces
- **Warning card.** An in-page interrupt shown before the wallet popup. It must be readable in two seconds. Cancel is the default; overriding takes a typed reason.
- **Popup.** Shows status, recent alerts, the override record and one research fact.
- **Settings.** API key, wallet and protection toggles.
- **Replay.** Plays back a wallet's 90 days against the honest baseline ("just trade smaller", same capital).

## Truth constraints
- Every number shown comes from the research outputs (`results/`, `ui/stats.js`) or from live Coingecko data. No invented claims.
- Show the miss case as prominently as the win case.
- No wallet addresses in demo data.
- Tilt is read-only. It never signs and never holds keys.

## Brand commitments
- Name: **Tilt**. The mark is a tilted rounded square.
- Dark trading-terminal aesthetic, pinned by the user: modern trading UI in the style of the Dribbble "trading UI" canon.
- Color meaning:
  - Tilt's signal color = "with Tilt" and primary actions;
  - amber = pyramid add-on;
  - red = add-on far above entry in a thin market.
