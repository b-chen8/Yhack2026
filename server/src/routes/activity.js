const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const polymarket = require('../services/polymarket');

// GET / - Return recent activity (combines recent orders + market data)
router.get('/', async (req, res, next) => {
  try {
    const { limit = 20 } = req.query;
    const activities = [];

    // Try fetching recent orders from MongoDB
    let recentOrders = [];
    try {
      recentOrders = await Order.find({})
        .sort({ createdAt: -1 })
        .limit(parseInt(limit, 10));
    } catch (dbErr) {
      // DB unavailable — skip
    }

    for (const order of recentOrders) {
      activities.push({
        type: 'order',
        id: order._id.toString(),
        marketId: order.marketId,
        side: order.side,
        price: order.price,
        size: order.size,
        outcome: order.outcome,
        status: order.status,
        timestamp: order.createdAt || order.timestamp,
      });
    }

    // Try fetching some recent Polymarket markets for context
    let recentMarkets = [];
    try {
      const data = await polymarket.getMarkets({ limit: 5, active: true });
      recentMarkets = Array.isArray(data) ? data : data.markets || data.results || [];
    } catch (apiErr) {
      // API unavailable — skip
    }

    for (const market of recentMarkets) {
      activities.push({
        type: 'market',
        id: market.id || market.conditionId,
        question: market.question,
        volume: market.volume,
        liquidity: market.liquidity,
        outcomePrices: market.outcomePrices,
        timestamp: market.createdAt || new Date().toISOString(),
      });
    }

    // Sort combined activity by timestamp descending
    activities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.json(activities.slice(0, parseInt(limit, 10)));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
