const express = require('express');
const router = express.Router();
const polymarket = require('../services/polymarket');

// Gamma sends some array fields as JSON strings, e.g. outcomePrices: '["0.4", "0.6"]'
function parseJsonArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return undefined;
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function normalizeMarket(m) {
  return {
    ...m,
    volume: parseFloat(m.volume) || 0,
    liquidity: parseFloat(m.liquidity) || 0,
    outcomes: parseJsonArray(m.outcomes),
    outcomePrices: parseJsonArray(m.outcomePrices),
    clobTokenIds: parseJsonArray(m.clobTokenIds),
  };
}

// GET / - List markets with optional filters
router.get('/', async (req, res, next) => {
  try {
    const { limit = 50, offset = 0, search, category, active = true } = req.query;

    const params = {
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
      active: active === 'false' ? false : true,
      closed: false,
      archived: false,
    };

    if (category) params.tag = category;

    const data = await polymarket.getMarkets(params);

    // Normalize: Gamma API returns array or { markets: [] }
    let markets = Array.isArray(data) ? data : data.markets || data.results || [];

    // Gamma returns volume/liquidity as strings — coerce to numbers
    markets = markets.map(normalizeMarket);

    // Client-side search filter if Gamma doesn't support it
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      markets = markets.filter(
        (m) =>
          (m.question || '').toLowerCase().includes(q) ||
          (m.description || '').toLowerCase().includes(q)
      );
    }

    res.json(markets);
  } catch (err) {
    next(err);
  }
});

// GET /prices - Bulk mid-prices for a list of token IDs (comma-separated)
// e.g. GET /api/markets/prices?tokenIds=abc,def
router.get('/prices', async (req, res, next) => {
  try {
    const { tokenIds } = req.query;
    if (!tokenIds) return res.json({});

    const ids = String(tokenIds).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);

    const results = await Promise.allSettled(
      ids.map((id) => polymarket.getMidPrice(id).then((data) => ({ id, price: data?.price ?? null })))
    );

    const prices = {};
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value.price !== null) {
        prices[r.value.id] = parseFloat(r.value.price);
      }
    }

    res.json(prices);
  } catch (err) {
    next(err);
  }
});

// ─── Active market count ─────────────────────────────────────────────────────
// Gamma has no count endpoint, rejects offsets past ~2000, and lists 100k+ open
// markets, so a full count takes minutes. Count in the background via keyset
// pagination and serve the cached value.
const COUNT_REFRESH_MS = 30 * 60 * 1000;
const COUNT_MAX_PAGES = 5000; // safety cap (500k markets)
const countCache = { count: null, updatedAt: null, refreshing: false };

async function refreshMarketCount() {
  if (countCache.refreshing) return;
  countCache.refreshing = true;
  try {
    let total = 0;
    let cursor;
    for (let pages = 0; pages < COUNT_MAX_PAGES; pages++) {
      const data = await polymarket.getMarketsKeyset({ active: true, closed: false, archived: false }, cursor);
      const page = data.markets || [];
      total += page.length;
      if (!page.length || !data.next_cursor || data.next_cursor === cursor) break;
      cursor = data.next_cursor;
    }
    countCache.count = total;
    countCache.updatedAt = new Date().toISOString();
    console.log(`[count] ${total} active markets`);
  } catch (err) {
    console.error('[count] refresh failed, keeping previous value:', err.message);
  } finally {
    countCache.refreshing = false;
  }
}

refreshMarketCount();
setInterval(refreshMarketCount, COUNT_REFRESH_MS).unref();

// GET /count - Total number of active markets (null until the first count finishes)
router.get('/count', (req, res) => {
  res.json({ count: countCache.count, updatedAt: countCache.updatedAt });
});

// GET /search - Search across all active markets by question text
router.get('/search', async (req, res, next) => {
  try {
    const { q, limit = 50 } = req.query;
    if (!q || !q.trim()) return res.json([]);

    const query = q.trim().toLowerCase();
    const pageSize = 200;
    const matched = [];

    // Page through Gamma API until we have enough results or exhaust markets
    // Gamma caps page size server-side (currently 100), so advance by what it actually returned
    for (let offset = 0; offset < 2000; ) {
      const data = await polymarket.getMarkets({ limit: pageSize, offset, active: true, closed: false, archived: false });
      const page = Array.isArray(data) ? data : data.markets || data.results || [];

      for (const m of page) {
        if ((m.question || '').toLowerCase().includes(query)) {
          matched.push(normalizeMarket(m));
        }
      }

      // Stop if last page or enough results
      if (page.length === 0 || matched.length >= parseInt(limit, 10) * 2) break;
      offset += page.length;
    }

    res.json(matched.slice(0, parseInt(limit, 10)));
  } catch (err) {
    next(err);
  }
});

// GET /:id - Get a single market by Gamma ID or condition ID (0x…)
router.get('/:id', async (req, res, next) => {
  try {
    const market = await polymarket.getMarketById(req.params.id);
    if (!market) return res.status(404).json({ error: 'Market not found' });
    res.json(normalizeMarket(market));
  } catch (err) {
    next(err);
  }
});

// GET /:id/orderbook - Get orderbook for a market outcome token
router.get('/:id/orderbook', async (req, res, next) => {
  try {
    const { tokenId } = req.query;
    if (!tokenId) {
      return res.status(400).json({ error: 'tokenId query param is required' });
    }
    const book = await polymarket.getOrderBook(tokenId);
    res.json(book);
  } catch (err) {
    next(err);
  }
});

// GET /:id/trades - Recent public trades for a market (Gamma ID or condition ID),
// optionally only one outcome token: ?tokenId=…&limit=50 (max 200)
router.get('/:id/trades', async (req, res, next) => {
  try {
    const { tokenId, limit = 50 } = req.query;
    let conditionId = req.params.id;
    if (!/^0x[0-9a-f]+$/i.test(conditionId)) {
      const market = await polymarket.getMarketById(conditionId);
      if (!market) return res.status(404).json({ error: 'Market not found' });
      conditionId = market.conditionId;
    }
    const trades = await polymarket.getTrades(conditionId, {
      tokenId: tokenId ? String(tokenId) : undefined,
      limit: parseInt(limit, 10) || 50,
    });
    res.json(trades);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
