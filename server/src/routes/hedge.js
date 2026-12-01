const express = require('express');
const { getSpot } = require('../services/crypto');
const polymarket = require('../services/polymarket');
// Same parsing as the client (generated from client/src/lib/gamma.ts; see scripts/sync-math.js)
const { HEDGE_ASSETS, isHedgeEvent, toBarrierEvent } = require('../utils/shared/gamma');

const router = express.Router();

const EVENTS_CACHE_MS = 30 * 1000;
const eventsCache = new Map(); // asset -> { at, data }

async function findHedgeEvents(asset) {
  const found = await polymarket.searchEvents(`what price will ${HEDGE_ASSETS[asset]} hit`, 25);
  const candidates = found.filter((e) => isHedgeEvent(e, asset));
  // Search results can carry trimmed market objects, so read each event in full
  const full = await Promise.all(candidates.map((e) => polymarket.getEventById(e.id).catch(() => null)));
  return full
    .map((e) => (e ? toBarrierEvent(e) : null))
    .filter(Boolean)
    .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
}

// GET /api/hedge/spot?asset=BTC — live spot price
router.get('/spot', async (req, res, next) => {
  try {
    const { asset = 'BTC' } = req.query;
    const spot = await getSpot(asset);
    res.json({ asset: spot.asset, price: spot.price, asOf: new Date(spot.at).toISOString() });
  } catch (err) {
    next(err);
  }
});

// GET /api/hedge/events?asset=BTC — open barrier ("What price will X hit") events with parsed legs
router.get('/events', async (req, res, next) => {
  try {
    const asset = String(req.query.asset || 'BTC').toUpperCase();
    if (!HEDGE_ASSETS[asset]) {
      return res.status(400).json({ error: `asset must be one of ${Object.keys(HEDGE_ASSETS).join(', ')}` });
    }
    const hit = eventsCache.get(asset);
    if (hit && Date.now() - hit.at < EVENTS_CACHE_MS) return res.json(hit.data);

    const data = await findHedgeEvents(asset);
    eventsCache.set(asset, { at: Date.now(), data });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
