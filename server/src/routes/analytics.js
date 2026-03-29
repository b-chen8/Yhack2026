const express = require('express');
const router = express.Router();
const {
  generatePayoffCurve,
  getPositionStats,
  generateHedgePayoff,
  generateScenarioAnalysis,
} = require('../utils/calculations');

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
 * Calculate combined payoff for crypto + prediction market hedge.
 *
 * Body: {
 *   cryptoSize, cryptoEntryPrice, cryptoAsset,
 *   hedgeShares, hedgeEntryPrice, hedgeSide,
 *   hedgeMarketQuestion?,
 *   priceRange: { min, max }
 * }
 */
router.post('/hedge', (req, res, next) => {
  try {
    const {
      cryptoSize,
      cryptoEntryPrice,
      cryptoAsset,
      hedgeShares,
      hedgeEntryPrice,
      hedgeSide,
      hedgeMarketQuestion,
      priceRange,
    } = req.body;

    const required = { cryptoSize, cryptoEntryPrice, hedgeShares, hedgeEntryPrice, hedgeSide };
    for (const [key, val] of Object.entries(required)) {
      if (val === undefined || val === null) {
        return res.status(400).json({ error: `${key} is required` });
      }
    }

    if (!['YES', 'NO'].includes(hedgeSide)) {
      return res.status(400).json({ error: 'hedgeSide must be YES or NO' });
    }

    const min = parseFloat(priceRange?.min ?? cryptoEntryPrice * 0.5);
    const max = parseFloat(priceRange?.max ?? cryptoEntryPrice * 1.5);
    const steps = 100;

    const pricePoints = Array.from({ length: steps + 1 }, (_, i) => min + (i / steps) * (max - min));

    const curve = generateHedgePayoff(
      parseFloat(cryptoSize),
      parseFloat(cryptoEntryPrice),
      parseFloat(hedgeShares),
      parseFloat(hedgeEntryPrice),
      hedgeSide,
      pricePoints
    );

    const totalPnls = curve.map((p) => p.totalPnl);
    const maxProfit = Math.max(...totalPnls);
    const maxLoss = Math.min(...totalPnls);

    // Find approx breakeven price
    let breakeven = null;
    for (let i = 1; i < curve.length; i++) {
      if ((curve[i - 1].totalPnl < 0 && curve[i].totalPnl >= 0) ||
          (curve[i - 1].totalPnl >= 0 && curve[i].totalPnl < 0)) {
        breakeven = (curve[i - 1].assetPrice + curve[i].assetPrice) / 2;
        break;
      }
    }

    res.json({
      cryptoAsset: cryptoAsset || 'CRYPTO',
      hedgeMarketQuestion: hedgeMarketQuestion || null,
      curve,
      stats: {
        maxProfit: Math.round(maxProfit * 100) / 100,
        maxLoss: Math.round(maxLoss * 100) / 100,
        breakeven: breakeven !== null ? Math.round(breakeven * 100) / 100 : null,
        hedgeRatio: Math.round((parseFloat(hedgeShares) * parseFloat(hedgeEntryPrice) / parseFloat(cryptoSize)) * 100) / 100,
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
 * Combined portfolio payoff across multiple prediction market positions.
 *
 * Body: {
 *   positions: [{ shares, entryPrice, side, marketQuestion, currentPrice }]
 * }
 */
router.post('/portfolio', (req, res, next) => {
  try {
    const { positions } = req.body;

    if (!Array.isArray(positions) || positions.length === 0) {
      return res.status(400).json({ error: 'positions must be a non-empty array' });
    }

    // Build scenario labels: all combinations of YES/NO for each market
    const n = positions.length;
    const totalScenarios = Math.pow(2, n);
    const curve = [];

    for (let mask = 0; mask < totalScenarios; mask++) {
      let label = '';
      let totalPnl = 0;
      const breakdown = [];

      positions.forEach((pos, idx) => {
        const shares = parseFloat(pos.shares);
        const entryPrice = parseFloat(pos.entryPrice);
        const { side, marketQuestion } = pos;

        // Bit `idx` of mask tells us whether market idx resolves YES
        const resolvesYes = (mask >> idx) & 1;
        const resolutionProb = resolvesYes ? 1 : 0;

        let pnl;
        if (side === 'YES') {
          pnl = shares * (resolutionProb - entryPrice);
        } else {
          pnl = shares * ((1 - resolutionProb) - (1 - entryPrice));
        }

        const outcomeLabel = resolvesYes ? 'YES' : 'NO';
        label += (idx > 0 ? ' / ' : '') + `${marketQuestion?.slice(0, 20) || `M${idx + 1}`}:${outcomeLabel}`;
        totalPnl += pnl;
        breakdown.push({
          market: marketQuestion || `Market ${idx + 1}`,
          outcome: outcomeLabel,
          pnl: Math.round(pnl * 100) / 100,
        });
      });

      curve.push({
        label,
        totalPnl: Math.round(totalPnl * 100) / 100,
        breakdown,
      });
    }

    // Sort by totalPnl descending
    curve.sort((a, b) => b.totalPnl - a.totalPnl);

    const pnls = curve.map((c) => c.totalPnl);
    res.json({
      curve,
      summary: {
        bestCase: Math.max(...pnls),
        worstCase: Math.min(...pnls),
        avgCase: Math.round((pnls.reduce((a, b) => a + b, 0) / pnls.length) * 100) / 100,
        positiveScenariosCount: pnls.filter((p) => p > 0).length,
        totalScenarios,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
