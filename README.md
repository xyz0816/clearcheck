# ClearCheck

**Know before you swap on Solana.** ClearCheck turns raw Solana on-chain telemetry and Coingecko market data into a plain-English pre-swap safety sheet that anyone new to crypto can understand in three seconds.

- **Live Demo:** https://clearcheck.jingqi-horror-site.workers.dev
- **GitHub Repository:** https://github.com/xyz0816/clearcheck
- **Solana Blink Endpoint:** `https://clearcheck.jingqi-horror-site.workers.dev/api/actions/check/<SOLANA_MINT>`
- **Demo Video:** *(3-minute walkthrough — added before Superteam Earn submission)*
- **Track:** Long Tail Hackathon (Coingecko API × Superteam) — Consumer Apps

---

## Screenshots

| Token Safety Sheet | Side-by-Side Compare |
| --- | --- |
| ![ClearCheck Safety Sheet](docs/screenshots/desktop-safety-sheet.png) | ![ClearCheck Compare](docs/screenshots/desktop-compare.png) |

| Wallet Airdrop Scanner | Mobile View |
| --- | --- |
| ![ClearCheck Wallet Scanner](docs/screenshots/desktop-wallet-scan.png) | ![ClearCheck Mobile](docs/screenshots/mobile-safety-sheet.png) |

---

## What ClearCheck Does

1. **Six Plain-English Safety Checks:** Instead of burying newcomers in jargon and ten-tab pro terminals, ClearCheck answers six direct questions for any Solana token (DeFi, memecoins, stablecoins, or tokenized stocks like `NVDAx` / `GOOGLx`):
   - Can creators print more tokens? (Mint authority, with regulated RWA/stablecoin context)
   - Can creators freeze your tokens? (Freeze authority)
   - Is there enough liquidity to exit cleanly? (Pool reserve depth and pool age)
   - Are a few wallets holding most of the supply? (Top-10 holder concentration and wallet count)
   - Are traders buying or dumping right now? (Live buy vs. sell USD ratio across recent DEX trades)
   - Does Coingecko trust this token's track record? (GT Score breakdown and honeypot telemetry)
2. **Live Jupiter Quote vs. Coingecko Spot Check:** Enter any USD amount (for example `$250` or `$2,500`) to query a live Solana DEX quote via Jupiter (`USDC -> Token`), compare the real execution price against Coingecko's spot price, inspect the DEX route hops and price impact, and flag dangerous quote gaps before swapping.
3. **Chrome Extension Companion (`extension/`):** Load the unpacked Manifest V3 Chrome extension to right-click any Solana mint address on X, Discord, or Solscan ("Inspect Solana token with ClearCheck") or open the instant popup check without leaving your tab.
4. **Shareable Solana Actions / Blinks:** Every inspected token gets a compliant `/api/actions/check/:address` Solana Action endpoint and a copyable `dial.to` Blink link so friends can preview the live safety verdict right inside wallets or social feeds.
5. **Side-by-Side Token Compare:** Compare any two Solana mints across score, liquidity, authorities, holder spread, and live order flow.
6. **Wallet Airdrop Scanner:** Connect Phantom / Solflare or paste any Solana wallet address to classify SPL and Token-2022 balances into **Liquid**, **Thin pool**, and **Spam risk** airdrops (catching real spoofed `USDC` phishing airdrops with near-zero liquidity).

---

## How Coingecko API Is Used

All market, pool, security, OHLCV, and trade data is proxied server-side through the Cloudflare Worker (`src/worker/coingecko.ts`) so API keys are never exposed in client bundles:

- **Dual-Mode Support:** Automatically uses **Coingecko Analyst / Pro API** (`https://pro-api.coingecko.com/api/v3/onchain/...` with `x-cg-pro-api-key`) whenever `COINGECKO_API_KEY` is configured, and gracefully falls back to Coingecko's public GeckoTerminal on-chain endpoints (`https://api.geckoterminal.com/api/v2/...`) for zero-config local evaluation.
- **Endpoints Used:**
  - `GET /networks/solana/tokens/{address}?include=top_pools` — Live USD price, FDV, market cap, total liquidity reserve, 24h volume, and pool creation timestamps.
  - `GET /networks/solana/tokens/{address}/info` — Coingecko GT Score + 5-factor breakdown (`pool`, `transaction`, `creation`, `info`, `holders`), top-10/11-20/21-40 holder distribution, honeypot flag, categories, and verification metadata.
  - `GET /networks/solana/pools/{pool}/ohlcv/hour?aggregate=4&limit=42` — Real 7-day 4-hour price history for the interactive sparkline chart.
  - `GET /networks/solana/pools/{pool}/trades` — Live DEX trade tape aggregated into buy vs. sell USD volume and unique buyer/seller counts.
  - `GET /networks/solana/trending_pools` & `/new_pools` — Live discovery feed for 1-click testing of trending and brand-new Solana pools.
  - `GET /search/pools?network=solana` — Instant token search by symbol, name, or mint address.
  - `GET /networks/solana/tokens/multi/{addresses}` — Batch pricing and liquidity lookup for the Wallet Airdrop Scanner.
- **Built-in Single-Flight Caching:** Deduplicates concurrent requests and caches responses in the Worker isolate to stay fast and respectful of rate limits.

*Market and on-chain data powered by [Coingecko API](https://www.coingecko.com/en/api/?utm_source=clearcheck&utm_medium=referral) and [GeckoTerminal](https://www.geckoterminal.com/?utm_source=clearcheck&utm_medium=referral).*

---

## How Solana Is Used

1. **Direct Solana Mainnet RPC Authority Verification (`src/worker/solana.ts`):** Calls `getAccountInfo` (`jsonParsed`) directly against Solana mainnet on every token mint to confirm live `mintAuthority` and `freezeAuthority` status straight from the blockchain — even for pools launched minutes ago.
2. **SPL & Token-2022 Wallet Scanner:** Connects native browser wallets (Phantom / Solflare) or inspects any Solana address via `getBalance` and `getTokenAccountsByOwner` across both the classic SPL Token program (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`, supporting tokenized stocks like xStocks).
3. **Solana Actions & Blinks (`/actions.json` + `/api/actions/check/:address`):** Implements the Solana Actions v2.1.3 specification with CORS and `X-Blockchain-Ids` headers so any ClearCheck report can be shared as an interactive Blink.

---

## Run Locally

### Prerequisites
- Node.js 20+ (`node -v`)
- Optional: A Coingecko Analyst / Pro API key (free for hackathon builders via Coingecko)

### Setup & Start

```bash
git clone https://github.com/xyz0816/clearcheck.git
cd clearcheck
npm install
cp .env.example .dev.vars
# Optional: paste your COINGECKO_API_KEY inside .dev.vars (never commit .dev.vars!)
npm run dev
```

Open `http://localhost:5173` in your browser. Both the React frontend and the Cloudflare Worker API (`/api/*` and `/actions.json`) start together on the same local origin.

### Build & Deploy to Cloudflare Workers

```bash
npm run build
npx wrangler secret put COINGECKO_API_KEY   # recommended for 500 RPM Analyst access
npx wrangler deploy
```

---

## Project Structure

```text
clearcheck/
├── src/
│   ├── shared/types.ts                  # Shared TypeScript contracts
│   ├── worker/
│   │   ├── index.ts                     # Hono API routes + Solana Actions/Blinks
│   │   ├── coingecko.ts                 # Dual-mode Coingecko Analyst/Public client + cache
│   │   ├── solana.ts                    # Direct Solana Mainnet RPC mint & wallet queries
│   │   └── scoring.ts                   # Deterministic 6-check plain-English scoring engine
│   └── client/
│       ├── App.tsx                      # Workspace shell, live search, trending/new pools
│       ├── styles.css                   # Architectural paper-and-ink design system
│       └── components/
│           ├── SafetySheet.tsx          # 6-check sheet, holder/order-flow bars, simulator, Blink
│           ├── PriceChart.tsx           # Interactive 7-day SVG OHLCV chart
│           ├── CompareView.tsx          # Side-by-side token comparison
│           └── WalletScanner.tsx        # Phantom / address airdrop safety scanner
├── .env.example
├── wrangler.jsonc
└── LICENSE
```

---

## Disclaimer

ClearCheck provides informational on-chain and market checks computed from Coingecko API and Solana Mainnet RPC data. Scores and verdicts are not financial advice.
