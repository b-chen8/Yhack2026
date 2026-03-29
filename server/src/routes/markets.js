const express = require('express');
const router = express.Router();
const polymarket = require('../services/polymarket');

function normalizeMarket(m) {
  return {
    ...m,
    volume: parseFloat(m.volume) || 0,
    liquidity: parseFloat(m.liquidity) || 0,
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

// GET /count - Total number of active markets
router.get('/count', async (req, res, next) => {
  try {
    // Paginate through Gamma API to get an accurate count (up to 5 pages of 200)
    let total = 0;
    const pageSize = 200;
    for (let offset = 0; offset < 1000; offset += pageSize) {
      const data = await polymarket.getMarkets({ limit: pageSize, offset, active: true, closed: false, archived: false });
      const page = Array.isArray(data) ? data : data.markets || data.results || [];
      total += page.length;
      if (page.length < pageSize) break; // last page
    }
    res.json({ count: total });
  } catch (err) {
    next(err);
  }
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
    for (let offset = 0; offset < 2000; offset += pageSize) {
      const data = await polymarket.getMarkets({ limit: pageSize, offset, active: true, closed: false, archived: false });
      const page = Array.isArray(data) ? data : data.markets || data.results || [];

      for (const m of page) {
        if ((m.question || '').toLowerCase().includes(query)) {
          matched.push(normalizeMarket(m));
        }
      }

      // Stop if last page or enough results
      if (page.length < pageSize || matched.length >= parseInt(limit, 10) * 2) break;
    }

    res.json(matched.slice(0, parseInt(limit, 10)));
  } catch (err) {
    next(err);
  }
});

// GET /:id - Get a single market by condition ID
router.get('/:id', async (req, res, next) => {
  try {
    const market = await polymarket.getMarketById(req.params.id);
    res.json(market);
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

// GET /:id/trades - Get recent trades for a market outcome token
router.get('/:id/trades', async (req, res, next) => {
  try {
    const { tokenId, limit = 50 } = req.query;
    if (!tokenId) {
      return res.status(400).json({ error: 'tokenId query param is required' });
    }
    const trades = await polymarket.getTrades(tokenId, parseInt(limit, 10));
    res.json(trades);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
