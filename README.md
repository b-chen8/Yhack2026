# PolyLens — Advanced Polymarket Trading Analytics

A TradFi-style analytics suite for Polymarket prediction markets. Built for YHack 2026.

## What It Does

PolyLens gives traders professional-grade tools to understand, visualize, and manage risk on Polymarket — the kind of tooling that exists for options and futures, but built for prediction markets.

### Tools

**P&L Calculator**
Model payoff curves for any prediction market position. Enter a market, direction (YES/NO), entry price, and position size — see an interactive payoff curve across all probability outcomes, max profit/loss, risk/reward ratio, and a scenario return table. Updates in real time as you adjust inputs.

**Hedge Tool**
Combine a crypto spot or perp position (ETH, BTC, SOL) with a Polymarket hedge. Visualizes three payoff curves — crypto only, hedge only, and combined — across a range of asset prices. Useful for modeling how a prediction market can cap downside or add convexity to a directional trade.

**Scenario Analysis**
Shows how a position performs over time across three probability paths: bear (drifts to 5%), base (stays flat), and bull (drifts to 95%). Helps traders understand the time-value tradeoff of holding vs. selling early.

**Portfolio Builder**
Add multiple Polymarket positions and see the combined P&L across every resolution scenario (all YES/NO combinations). Identifies best-case, worst-case, and average outcomes.

**Markets Browser**
Browse live Polymarket markets with real-time price updates via WebSocket. Sortable by volume, liquidity, YES probability, and resolution date. One-click "Analyze" routes directly to the P&L Calculator pre-filled with that market's data.

## Architecture

```
Yhack2026/
├── client/          # React + TypeScript frontend (Vite)
└── server/          # Express.js backend
```

**Frontend:** React 18, TypeScript, Tailwind CSS, Recharts, React Query, React Router

**Backend:** Express.js, Axios

**Data:**
- [Gamma API](https://gamma-api.polymarket.com) — market metadata, prices, volume
- [CLOB API](https://clob.polymarket.com) — order books, last trade prices
- [Polymarket WebSocket](wss://ws-subscriptions-clob.polymarket.com/ws/) — live price streaming

## Setup

### Prerequisites
- Node.js 18+
- MongoDB (optional — only needed for order storage)

### 1. Clone and install

```bash
# Install server dependencies
cd server && npm install

# Install client dependencies
cd ../client && npm install
```

### 2. Configure environment

```bash
# server/.env
MONGODB_URI=mongodb://localhost:27017/polymarket
PORT=5000
POLYMARKET_API_KEY=your_key_here   # optional for read-only use
```

Get a builder API key at [polymarket.com/settings?tab=builder](https://polymarket.com/settings?tab=builder). The key is only required for placing orders — all analytics and market data work without it.

### 3. Run

```bash
# Terminal 1 — backend (port 5000)
cd server && npm start

# Terminal 2 — frontend (port 3000)
cd client && npm run dev
```

Open **http://localhost:3000**

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/markets` | List active markets (paginated) |
| GET | `/api/markets/search?q=` | Search markets by question |
| GET | `/api/markets/prices?tokenIds=` | Bulk last-trade prices for token IDs |
| GET | `/api/markets/:id` | Single market by condition ID |
| GET | `/api/markets/:id/orderbook?tokenId=` | Order book |
| GET | `/api/markets/:id/trades?tokenId=` | Recent trades |
| POST | `/api/analytics/pnl` | P&L curve for a position |
| POST | `/api/analytics/hedge` | Combined crypto + prediction market payoff |
| POST | `/api/analytics/scenario` | Time-based scenario analysis |
| POST | `/api/analytics/portfolio` | Multi-market portfolio payoff |

## Real-Time Data

Prices update via two layers:

1. **WebSocket** — connects to Polymarket's CLOB WebSocket and streams live price events. Shows a `● LIVE` indicator when connected.
2. **Polling fallback** — if WebSocket is unavailable, polls `/api/markets/prices` every 12 seconds using the CLOB `/last-trade-price` endpoint.

React Query also refetches the full market list every 15–20 seconds.

## Prediction Market Math

All P&L calculations use standard binary prediction market mechanics:

| Position | Cost | Profit (resolves YES) | Loss (resolves NO) | Mid-sale at price q |
|----------|------|----------------------|--------------------|---------------------|
| Buy YES at p | `n × p` | `n × (1 - p)` | `-n × p` | `n × (q - p)` |
| Buy NO at p | `n × (1 - p)` | `n × p` | `-n × (1 - p)` | `n × ((1-q) - (1-p))` |

Breakeven always equals entry price. Risk/reward = max profit / max loss.
