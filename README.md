# PolyLens: Polymarket Trading Analytics

[![CI](https://github.com/b-chen8/Yhack2026/actions/workflows/ci.yml/badge.svg)](https://github.com/b-chen8/Yhack2026/actions/workflows/ci.yml)

A TradFi-style analytics suite for Polymarket prediction markets. Originally built for YHack 2026.

### ▶ [Live demo: b-chen8.github.io/Yhack2026](https://b-chen8.github.io/Yhack2026/)

Runs entirely in your browser on live Polymarket data. No sign-up and no backend.

PolyLens gives prediction-market traders the kind of tooling that exists for options and futures: payoff curves, hedging with implied volatility, and probability-weighted portfolio risk. It uses live Polymarket data throughout.

## Tools

**Markets Browser**
Live Polymarket markets with real-time prices over WebSocket (`● LIVE`), sortable by volume, liquidity, probability and end date. "Analyze" opens the market in the P&L Calculator.

**P&L Calculator**
Payoff curve for a single YES/NO position across every probability: max profit/loss, risk/reward and a scenario table.

**Hedge Tool**
Hedge a long or short BTC, ETH or SOL position with Polymarket's crypto price-barrier markets ("Will Bitcoin dip to $55,000 by December 31?").
- Pulls every open "What price will X hit" ladder (weekly, monthly, yearly) and the live spot price.
- Prices each barrier as a **one-touch option**: YES pays $1 if the price trades at the level at any time before the deadline. Each market's price is converted to an **implied volatility**, and the vol-by-barrier curve is plotted.
- Charts P&L at expiry against the asset's price. Because a one-touch payout depends on the path, not just the end price, the chart shows the expected hedged P&L plus a band for the full range.
- Suggests a starting hedge, sizes any leg to break even at its barrier ("cover"), and compares each leg's price with its value at your own vol ("edge").
- Costs use executable prices: YES at the ask, NO at 1 − bid.

**Scenario Analysis**
How a position performs over time if the probability drifts to 5% (bear), stays flat (base) or drifts to 95% (bull).

**Portfolio Builder**
Add positions by searching Polymarket (or manually) and see the distribution of P&L at resolution.
- **Linked outcomes are respected.** Markets in the same multi-outcome event (for example every candidate in "Democratic Presidential Nominee 2028") can have at most one winner, and positions on the same market resolve together. You can also name your own one-winner groups.
- **Probability-weighted.** Current prices are used as probabilities, so it reports expected P&L, chance of profit, worst/best case and the 5% tail, not an unweighted average over combinations.
- Exact for large portfolios (the distribution is convolved, not enumerated), with live prices and browser persistence.
- Different events are treated as independent. Best and worst case don't depend on that, but the probabilities in between do.

## Architecture

```
PolyLens/
├── client/              React + TypeScript app (Vite): the whole UI, runs on its own
│   └── src/lib/
│       ├── api.ts         fetches from Polymarket and Coinbase directly
│       ├── gamma.ts       parses Gamma responses (markets, search, barrier ladders)
│       ├── barrier.ts     one-touch pricing, implied vol, hedge payoff
│       └── portfolio.ts   outcome groups, P&L distribution
├── server/              Optional Express API (same data and analytics over HTTP)
│   ├── scripts/sync-math.js   copies client/src/lib code into the server
│   └── src/utils/shared/      generated: do not edit
└── .github/workflows/pages.yml   deploys the client to GitHub Pages
```

**Frontend:** React 18, TypeScript, Tailwind CSS, Recharts, React Query, React Router
**Backend (optional):** Express.js, Axios, Mongoose

The app is a **static site**. Every API it uses allows cross-origin requests, so the browser fetches live data directly and does all the analytics itself; no backend is needed. The Express server is an optional HTTP API over the **same code**: `client/src/lib/gamma.ts`, `barrier.ts` and `portfolio.ts` are the source of truth, and `npm run sync-math` (in `server/`) transpiles them into `server/src/utils/shared/`. Run it after changing any of them.

**Data sources** (no API keys needed):
- [Gamma API](https://gamma-api.polymarket.com): markets, events, prices, volume
- [CLOB API](https://clob.polymarket.com): order books, last trade prices
- [Data API v2](https://docs.polymarket.com/api-reference/data-api/overview): public trade history
- [Polymarket market WebSocket](https://docs.polymarket.com) (`wss://ws-subscriptions-clob.polymarket.com/ws/market`): live price updates
- [Coinbase spot prices](https://api.coinbase.com/v2/prices/BTC-USD/spot): crypto spot for the Hedge Tool

## Run locally

Requires Node.js 18+.

```bash
cd client
npm install
npm run dev
```

Open **http://localhost:3000**. That's the whole app; it needs no server.

### Optional: the API server

```bash
cd server
npm install
cp .env.example .env
npm start            # http://localhost:5000
```

```bash
# server/.env
MONGODB_URI=mongodb://localhost:27017/polymarket   # optional: only stores simulated orders
PORT=5000
POLYMARKET_API_KEY=   # not needed: all data used here is public
```

## Tests

```bash
cd client
npm test              # or: npm run test:watch
```

Unit tests (Vitest) cover the code the numbers depend on:

- **`barrier.test.ts`:** the closed-form touch probability against a seeded Monte Carlo simulation (with the Broadie–Glasserman–Kou continuity correction; agreement within 0.002), implied-vol round trips, the Brownian-bridge formula averaging back to the touch probability, and hedge payoffs and cover sizing.
- **`portfolio.test.ts`:** one-winner groups and shared markets, odds normalisation, expected P&L = mark-to-market, and the convolved distribution against brute-force enumeration of every scenario (exact to the cent), including the bucketed path for large portfolios.
- **`gamma.test.ts`:** parsing of Gamma responses: JSON-string fields, search matching and event tagging, barrier ladders.

CI (`.github/workflows/ci.yml`) runs the tests and a full type-checked build on every push and pull request. It also fails if `server/src/utils/shared/` is out of date with the client code it's generated from. The Pages deploy runs the tests first and won't publish if they fail.

## Deploying the demo

`.github/workflows/pages.yml` tests and builds `client/` and publishes it to GitHub Pages on every push to `main` (or run it by hand from the Actions tab). One-time setup: **Settings → Pages → Source: GitHub Actions**.

The build uses relative asset paths and hash URLs (`/#/hedge`), so it works under any subpath and deep links survive a reload. To host it elsewhere, run `npm run build` in `client/` and serve `client/dist/` as static files.

## API (optional server)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/markets` | Active markets (paginated). `outcomes`, `outcomePrices` and `clobTokenIds` are returned as arrays |
| GET | `/api/markets/search?q=` | Search all open markets (every word must match the question, group label or event title), each tagged with its event |
| GET | `/api/markets/count` | Number of active markets, counted in the background and cached (`null` until the first count finishes, which takes a few minutes) |
| GET | `/api/markets/prices?tokenIds=` | Last-trade prices for up to 50 token IDs |
| GET | `/api/markets/:id` | One market, by Gamma ID or condition ID (`0x…`) |
| GET | `/api/markets/:id/orderbook?tokenId=` | Order book |
| GET | `/api/markets/:id/trades?tokenId=&limit=` | Recent public trades, optionally for one outcome token (max 200; trader identities removed) |
| GET | `/api/hedge/spot?asset=BTC` | Crypto spot price (BTC, ETH, SOL; cached 15s) |
| GET | `/api/hedge/events?asset=BTC` | Open "What price will X hit" events, each parsed into barrier legs (direction, strike, bid/ask, token IDs) |
| POST | `/api/analytics/pnl` | P&L curve for one position |
| POST | `/api/analytics/scenario` | Bear/base/bull scenario paths over time |
| POST | `/api/analytics/hedge` | Crypto position + barrier legs: payoff curve, implied vols, fair values, edge, cover sizes, breakevens |
| POST | `/api/analytics/portfolio` | Outcome groups, expected P&L, chance of profit, worst/best/5% tail, histogram, scenarios |
| GET/POST/DELETE | `/api/orders` | Simulated order records in MongoDB (never sent to Polymarket) |

Example hedge request (spot is looked up when only `asset` is given):

```json
POST /api/analytics/hedge
{
  "asset": "BTC",
  "position": { "direction": "long", "sizeUsd": 10000 },
  "expiry": "2026-12-07T05:00:00Z",
  "legs": [
    { "direction": "down", "strike": 56000, "side": "YES", "shares": 1000, "cost": 0.26, "marketPrice": 0.255 }
  ]
}
```

Example portfolio request. Positions sharing a `group` can't both resolve YES; prices are YES prices from 0 to 1:

```json
POST /api/analytics/portfolio
{
  "positions": [
    { "marketQuestion": "Will Gavin Newsom win…?", "side": "YES", "shares": 100, "entryPrice": 0.11, "currentPrice": 0.116, "group": "dem-2028" },
    { "marketQuestion": "Will AOC win…?", "side": "YES", "shares": 100, "entryPrice": 0.17, "currentPrice": 0.17, "group": "dem-2028" }
  ]
}
```

## Real-time prices

1. **WebSocket:** subscribes to Polymarket's market channel for the YES tokens on screen. The displayed price follows Polymarket's rule: the bid/ask midpoint, or the last trade when the spread is wider than 10¢. The connection is kept alive with a `PING` every 10s and reconnects automatically.
2. **Polling fallback:** while the WebSocket is down, last-trade prices are polled from the CLOB API every 12 seconds.

React Query also refetches market lists every 15–20 seconds.

## The math

**Binary positions.** Entry prices are YES prices; a NO position costs `1 − p` per share.

| Position | Cost | Resolves YES | Resolves NO | Sold at YES price q |
|----------|------|--------------|-------------|---------------------|
| Buy YES at p | `n × p` | `+n × (1 − p)` | `−n × p` | `n × (q − p)` |
| Buy NO at p | `n × (1 − p)` | `−n × (1 − p)` | `+n × p` | `n × (p − q)` |

**One-touch barriers (Hedge Tool).** The asset follows driftless geometric Brownian motion (volatility σ, time to expiry T, barrier K, spot S), monitored continuously. With `b = ln(K/S)` and `s = σ√T`:

- Touch probability, down barrier: `N((b + s²/2)/s) + (S/K)·N((b − s²/2)/s)`
- Touch probability, up barrier: `N((−b − s²/2)/s) + (S/K)·N((−b + s²/2)/s)`
- **Implied vol** solves touch probability = YES mid price (bisection; the probability rises with σ).
- Given an end price `S_T` on the far side of the barrier from the start, the chance the path touched K anyway is `exp(−2·ln(K/S)·ln(K/S_T) / (σ²T))` (Brownian bridge). This gives the expected hedged P&L at each end price. Averaged over all end prices it reproduces the touch probability exactly.

These closed forms agree with Monte Carlo simulation to within about 2%; discrete simulation slightly undercounts touches. The real markets resolve on **Binance 1-minute candle lows/highs** for the USDT pair, so brief wicks count, while spot here comes from Coinbase USD. Always read a market's rules before trading.

**Portfolio.** Each one-winner group has outcomes "market i wins" with probability `p_i` (scaled down if the prices sum above 1) plus "none of these" with `1 − Σp_i`. An independent market has YES/NO. The total P&L distribution is the convolution of the groups' distributions. Worst and best case are the sums of each group's worst and best.

## Known limitations

- The Hedge Tool supports BTC, ETH and SOL, and the "What price will X hit" markets only.
- The portfolio treats different events as independent.
- Browsing pages through the most active markets; Gamma caps paging at about 2,000 markets (search covers all of them).
