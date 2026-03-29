const express = require('express');
const router = express.Router();
const Order = require('../models/Order');

// GET / - List all stored orders
router.get('/', async (req, res, next) => {
  try {
    const { limit = 50, offset = 0, status, marketId } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (marketId) filter.marketId = marketId;

    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(parseInt(offset, 10))
      .limit(parseInt(limit, 10));

    const total = await Order.countDocuments(filter);
    res.json({ orders, total });
  } catch (err) {
    // MongoDB might not be available; return empty list gracefully
    if (err.name === 'MongoNotConnectedError' || err.name === 'MongoServerError') {
      return res.json({ orders: [], total: 0 });
    }
    next(err);
  }
});

// POST / - Store a new simulated order record
router.post('/', async (req, res, next) => {
  try {
    const { marketId, side, price, size, outcome } = req.body;

    if (!marketId || !side || price === undefined || size === undefined) {
      return res.status(400).json({
        error: 'marketId, side, price, and size are required',
      });
    }

    if (!['BUY', 'SELL'].includes(side)) {
      return res.status(400).json({ error: 'side must be BUY or SELL' });
    }

    if (price < 0 || price > 1) {
      return res.status(400).json({ error: 'price must be between 0 and 1' });
    }

    const order = new Order({
      marketId,
      side,
      price,
      size,
      outcome: outcome || 'YES',
      status: 'OPEN',
      timestamp: new Date(),
    });

    await order.save();
    res.status(201).json(order);
  } catch (err) {
    if (err.name === 'MongoNotConnectedError') {
      return res.status(503).json({ error: 'Database unavailable' });
    }
    next(err);
  }
});

// DELETE /:id - Cancel/delete an order
router.delete('/:id', async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    order.status = 'CANCELLED';
    await order.save();
    res.json({ success: true, order });
  } catch (err) {
    if (err.name === 'MongoNotConnectedError') {
      return res.status(503).json({ error: 'Database unavailable' });
    }
    next(err);
  }
});

module.exports = router;
