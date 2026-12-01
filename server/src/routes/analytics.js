const express = require('express');
const router = express.Router();
const {
  generatePayoffCurve,
  getPositionStats,
  generateScenarioAnalysis,
} = require('../utils/calculations');
// Same math as the client pages (generated from client/src/lib; see scripts/sync-math.js)
const barrier = require('../utils/shared/barrier');
const portfolio = require('../utils/shared/portfolio');
const { getSpot } = require('../services/crypto');

const round2 = (v) => (v === null || v === undefined ? v : Math.round(v * 100) / 100);
const round4 = (v) => (v === null || v === undefined ? v : Math.round(v * 10000) / 10000);

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function positiveNumber(v, name) {
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n <= 0) throw badRequest(`${name} must be a positive number`);
  return n;
}

function price01(v, name) {
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw badRequest(`${name} must be between 0 and 1`);
  return n;
}

function oneOf(v, allowed, name) {
  if (!allowed.includes(v)) throw badRequest(`${name} must be one of ${allowed.join(', ')}`);
  return v;
}

/**
 * POST /api/analytics/pnl
 * Calculate P&L curve for a single prediction market position.
 *
 * Body: { shares, entryPrice, side: 'YES'|'NO', marketQuestion? }
 */
router.post('/pnl', (req, res, next) => {
  try {
    const { shares, entryPrice, side, marketQuestion } = req.body;

    if (!shares || entryPrice === undefined || !side) {
      return res.status(400).json({ error: 'shares, entryPrice, and side are required' });
    }

    if (!['YES', 'NO'].includes(side)) {
      return res.status(400).json({ error: 'side must be YES or NO' });
    }

    const n = parseFloat(shares);
    const p = parseFloat(entryPrice);

    if (isNaN(n) || n <= 0) return res.status(400).json({ error: 'shares must be a positive number' });
    if (isNaN(p) || p < 0 || p > 1) return res.status(400).json({ error: 'entryPrice must be between 0 and 1' });

    const curve = generatePayoffCurve(n, p, side);
    const stats = getPositionStats(n, p, side);

    res.json({
      marketQuestion: marketQuestion || null,
      side,
      shares: n,
      entryPrice: p,
      curve,
      maxProfit: Math.round(stats.maxProfit * 100) / 100,
      maxLoss: Math.round(stats.maxLoss * 100) / 100,
      breakeven: stats.breakeven,
      cost: Math.round(stats.cost * 100) / 100,
      riskReward: Math.round(stats.riskReward * 100) / 100,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/analytics/hedge
 * A crypto position hedged with one-touch barrier markets
 * ("Will BTC dip to $55,000 by …?"), valued at expiry.
 *
 * Body: {
 *   asset?: 'BTC'|'ETH'|'SOL',          // used to look up spot when spot is omitted
 *   spot?: number,
 *   position: { direction: 'long'|'short', sizeUsd, entry? },   // entry defaults to spot
 *   expiry: ISO date,                    // the barrier markets' deadline
 *   legs: [{ direction: 'up'|'down', strike, side: 'YES'|'NO', shares,
 *            cost,                       // price paid per share of `side`, 0–1
 *            marketPrice?,               // YES mid, used to back out implied vol
 *            sigma? }],                  // vol override for this leg
 *   vol?: number,                        // your vol view (e.g. 0.6), applied to every leg.
 *                                        // Omit to value each leg at its own implied vol
 *                                        // (then edge = spread paid vs the mid)
 *   priceRange?: { min, max }, steps?: number
 * }
 */
router.post('/hedge', async (req, res, next) => {
  try {
    const { asset, position = {}, expiry, legs = [], priceRange } = req.body;

    let spot = req.body.spot !== undefined ? positiveNumber(req.body.spot, 'spot') : null;
    if (spot === null) {
      if (!asset) throw badRequest('give spot, or asset so spot can be looked up');
      spot = (await getSpot(asset)).price;
    }

    const pos = {
      direction: oneOf(position.direction ?? 'long', ['long', 'short'], 'position.direction'),
      sizeUsd: positiveNumber(position.sizeUsd, 'position.sizeUsd'),
      entry: position.entry !== undefined ? positiveNumber(position.entry, 'position.entry') : spot,
    };

    if (!expiry || Number.isNaN(new Date(expiry).getTime())) throw badRequest('expiry must be an ISO date');
    const years = barrier.yearsUntil(expiry);
    if (years <= 0) throw badRequest('expiry must be in the future');

    if (!Array.isArray(legs)) throw badRequest('legs must be an array');
    const parsed = legs.map((l, i) => {
      const leg = {
        id: String(l.id ?? i),
        direction: oneOf(l.direction, ['up', 'down'], `legs[${i}].direction`),
        strike: positiveNumber(l.strike, `legs[${i}].strike`),
        side: oneOf(l.side ?? 'YES', ['YES', 'NO'], `legs[${i}].side`),
        shares: positiveNumber(l.shares, `legs[${i}].shares`),
        cost: price01(l.cost, `legs[${i}].cost`),
      };
      const marketPrice = l.marketPrice !== undefined ? price01(l.marketPrice, `legs[${i}].marketPrice`) : null;
      const iv = marketPrice !== null ? barrier.impliedVol(leg.direction, marketPrice, spot, leg.strike, years) : null;
      return { leg, iv, sigmaOverride: l.sigma !== undefined ? positiveNumber(l.sigma, `legs[${i}].sigma`) : null };
    });

    const ivs = parsed.map((p) => p.iv).filter((v) => v !== null).sort((a, b) => a - b);
    const medianIv = ivs.length ? ivs[Math.floor((ivs.length - 1) / 2)] : null;
    const refVol = req.body.vol !== undefined ? positiveNumber(req.body.vol, 'vol') : medianIv ?? 0.6;

    // Same modes as the Hedge Tool: your vol for every leg, or each leg's own implied vol
    const userVol = req.body.vol !== undefined;
    const legInputs = parsed.map((p) => ({
      ...p.leg,
      sigma: p.sigmaOverride ?? (userVol ? refVol : p.iv ?? refVol),
    }));

    // Default range: ±3σ of the expiry distribution, widened to include barriers and entry
    let min;
    let max;
    if (priceRange) {
      min = positiveNumber(priceRange.min, 'priceRange.min');
      max = positiveNumber(priceRange.max, 'priceRange.max');
      if (max <= min) throw badRequest('priceRange.max must exceed priceRange.min');
    } else {
      const width = Math.max(0.1, 3 * refVol * Math.sqrt(Math.max(years, 1 / 365)));
      min = spot * Math.exp(-width);
      max = spot * Math.exp(width);
      for (const p of [pos.entry, ...legInputs.map((l) => l.strike)]) {
        min = Math.min(min, p * 0.95);
        max = Math.max(max, p * 1.05);
      }
    }
    const steps = Math.min(1000, Math.max(10, parseInt(req.body.steps, 10) || 200));

    const curve = barrier.hedgeCurve(pos, legInputs, spot, years, min, max, steps);

    const breakevens = [];
    for (let i = 1; i < curve.length; i++) {
      const a = curve[i - 1];
      const b = curve[i];
      if ((a.hedged < 0) !== (b.hedged < 0)) {
        const x = a.price + ((0 - a.hedged) / (b.hedged - a.hedged)) * (b.price - a.price);
        const last = breakevens[breakevens.length - 1];
        if (last === undefined || Math.abs(x / last - 1) > 0.01) breakevens.push(x);
      }
    }

    const legsOut = legInputs.map((l, i) => {
      const touch = barrier.touchProbability(l.direction, spot, l.strike, l.sigma, years);
      const fair = l.side === 'YES' ? touch : 1 - touch;
      return {
        ...l,
        impliedVol: round4(parsed[i].iv),
        fairValue: round4(fair),
        edge: round2(l.shares * (fair - l.cost)),
        sharesToCover: barrier.sharesToCover(pos, l, legInputs.filter((o) => o !== l), spot, years),
      };
    });

    res.json({
      spot,
      years: round4(years),
      refVol: round4(refVol),
      position: pos,
      legs: legsOut,
      curve: curve.map((p) => ({
        price: round2(p.price),
        unhedged: round2(p.unhedged),
        hedged: round2(p.hedged),
        hedgedLow: round2(p.hedgedLow),
        hedgedHigh: round2(p.hedgedHigh),
      })),
      stats: {
        premium: round2(legInputs.reduce((s, l) => s + l.shares * l.cost, 0)),
        edge: round2(legsOut.reduce((s, l) => s + l.edge, 0)),
        breakevens: breakevens.map(round2),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/analytics/scenario
 * Time-based scenario analysis for a prediction market position.
 *
 * Body: { shares, entryPrice, side, currentProb, resolutionDate }
 */
router.post('/scenario', (req, res, next) => {
  try {
    const { shares, entryPrice, side, currentProb, resolutionDate } = req.body;

    if (!shares || entryPrice === undefined || !side || currentProb === undefined || !resolutionDate) {
      return res.status(400).json({
        error: 'shares, entryPrice, side, currentProb, and resolutionDate are required',
      });
    }

    const scenarios = generateScenarioAnalysis(
      parseFloat(shares),
      parseFloat(entryPrice),
      side,
      parseFloat(currentProb),
      resolutionDate
    );

    res.json(scenarios);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/analytics/portfolio
 * Probability-weighted outcomes at resolution for a set of positions.
 * Positions on the same market resolve together; positions sharing a `group`
 * (e.g. a Polymarket negRisk event) can have at most one YES. Current prices are
 * used as probabilities; different groups are treated as independent.
 *
 * Body: {
 *   positions: [{ marketQuestion, side: 'YES'|'NO', shares,
 *                 entryPrice, currentPrice,     // YES prices, 0–1
 *                 marketId?, group?, groupLabel? }]
 * }
 */
router.post('/portfolio', (req, res, next) => {
  try {
    const { positions } = req.body;
    if (!Array.isArray(positions) || positions.length === 0) {
      throw badRequest('positions must be a non-empty array');
    }

    const parsed = positions.map((p, i) => ({
      id: String(p.id ?? i),
      marketQuestion: String(p.marketQuestion || `Market ${i + 1}`),
      side: oneOf(p.side, ['YES', 'NO'], `positions[${i}].side`),
      shares: positiveNumber(p.shares, `positions[${i}].shares`),
      entryPrice: price01(p.entryPrice, `positions[${i}].entryPrice`),
      currentPrice: price01(p.currentPrice ?? p.entryPrice, `positions[${i}].currentPrice`),
      marketId: p.marketId ? String(p.marketId) : undefined,
      group: p.group ? String(p.group) : null,
      groupLabel: p.groupLabel ? String(p.groupLabel) : null,
    }));

    const groups = portfolio.buildGroups(parsed);
    const dist = portfolio.pnlDistribution(groups);
    const scenarios = portfolio.enumerateScenarios(groups, 256);

    res.json({
      summary: {
        expected: round2(groups.reduce((s, g) => s + g.expected, 0)),
        markToMarket: round2(parsed.reduce((s, p) => s + portfolio.markToMarket(p), 0)),
        worstCase: round2(groups.reduce((s, g) => s + g.worst, 0)),
        bestCase: round2(groups.reduce((s, g) => s + g.best, 0)),
        chanceOfProfit: round4(portfolio.probWhere(dist, (v) => v > 0.005)),
        tail5: round2(portfolio.quantile(dist, 0.05)),
        scenarioCount: portfolio.scenarioCount(groups),
        approximate: dist.approximate,
      },
      groups: groups.map((g) => ({
        label: g.label,
        exclusive: g.exclusive,
        positions: g.positions.map((p) => p.id),
        expected: round2(g.expected),
        worstCase: round2(g.worst),
        bestCase: round2(g.best),
        priceSum: round4(g.priceSum),
        outcomes: g.outcomes.map((o) => ({ label: o.label, prob: round4(o.prob), pnl: round2(o.pnl) })),
      })),
      histogram: portfolio.histogram(dist, 30).map((b) => ({
        from: round2(b.from),
        to: round2(b.to),
        prob: round4(b.prob),
      })),
      // Every combination, best first; null when there are more than 256
      scenarios: scenarios && scenarios.map((s) => ({ prob: round4(s.prob), pnl: round2(s.pnl), outcomes: s.outcomes })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
