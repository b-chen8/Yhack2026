const express = require('express');
const axios = require('axios');
const { getSpot } = require('../services/crypto');

const router = express.Router();

const gamma = axios.create({ baseURL: 'https://gamma-api.polymarket.com', timeout: 15000 });

const ASSET_NAMES = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
const EVENTS_CACHE_MS = 30 * 1000;
const MIN_TIME_LEFT_MS = 60 * 60 * 1000;
const eventsCache = new Map(); // asset -> { at, data }

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Turn one Gamma market from a "What price will X hit" event into a barrier leg.
 * These are one-touch markets: YES pays $1 if the price trades at the level at
 * any time before the deadline. Returns null for markets we can't parse.
 */
function parseLeg(m) {
  const title = m.groupItemTitle || '';
  const q = m.question || '';
  let direction = null;
  if (title.includes('↓') || /\bdip\b|\bfall\b|\bdrop\b/i.test(q)) direction = 'down';
  else if (title.includes('↑') || /\breach\b|\bhit\b|\brise\b/i.test(q)) direction = 'up';
  if (!direction) return null;

  const strikeText = (title.match(/[\d,.]+/) || q.match(/\$([\d,.]+)/) || [])[0];
  const strike = strikeText ? parseFloat(strikeText.replace(/[$,]/g, '')) : NaN;
  if (!(strike > 0)) return null;

  let tokens = [];
  try { tokens = JSON.parse(m.clobTokenIds || '[]'); } catch { /* ignore */ }
  let outcomePrices = [];
  try { outcomePrices = JSON.parse(m.outcomePrices || '[]').map(Number); } catch { /* ignore */ }

  const bestBid = num(m.bestBid);
  const bestAsk = num(m.bestAsk);
  const mid = bestBid !== null && bestAsk !== null && bestAsk > bestBid && bestAsk - bestBid <= 0.1
    ? (bestBid + bestAsk) / 2
    : num(outcomePrices[0]) ?? num(m.lastTradePrice);
  const round4 = (v) => (v === null ? null : Math.round(v * 10000) / 10000);

  return {
    marketId: m.id,
    conditionId: m.conditionId,
    question: q,
    direction,
    strike,
    yesPrice: round4(mid),
    bestBid,
    bestAsk,
    yesTokenId: tokens[0] || null,
    noTokenId: tokens[1] || null,
    liquidity: num(m.liquidityNum ?? m.liquidity) || 0,
  };
}

async function findHedgeEvents(asset) {
  const name = ASSET_NAMES[asset];
  const search = await gamma.get('/public-search', {
    params: { q: `what price will ${name} hit`, limit_per_type: 25, events_status: 'active' },
  });
  // Only "What price will <Asset> hit ..." events; skips e.g. ETH/BTC and volatility-index events
  const titleRe = new RegExp(`^What price will ${name} hit\\b`, 'i');
  // Skip events about to expire: they're effectively settled, and T → 0 breaks the vol math
  const cutoff = Date.now() + MIN_TIME_LEFT_MS;
  const candidates = (search.data?.events || []).filter(
    (e) => titleRe.test(e.title || '') && !e.closed && new Date(e.endDate).getTime() > cutoff
  );

  // Search results can carry trimmed market objects, so read each event in full
  const full = await Promise.all(
    candidates.map((e) => gamma.get(`/events/${e.id}`).then((r) => r.data).catch(() => null))
  );

  return full
    .filter(Boolean)
    .map((e) => {
      const legs = (e.markets || [])
        .filter((m) => !m.closed && m.active !== false)
        .map(parseLeg)
        .filter(Boolean)
        .sort((a, b) => b.strike - a.strike);
      return {
        id: e.id,
        slug: e.slug,
        title: e.title,
        endDate: e.endDate,
        resolutionSource: e.resolutionSource || null,
        legs,
      };
    })
    .filter((e) => e.legs.length > 0)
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
    if (!ASSET_NAMES[asset]) {
      return res.status(400).json({ error: `asset must be one of ${Object.keys(ASSET_NAMES).join(', ')}` });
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
