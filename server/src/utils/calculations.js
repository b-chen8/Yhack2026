/**
 * Binary prediction market calculation utilities.
 *
 * Market mechanics:
 *   Buy YES at price p:
 *     cost = shares * p
 *     profit if YES resolves = shares * (1 - p)
 *     loss if NO resolves   = -shares * p
 *     mid-sale at price q   = shares * (q - p)
 *
 *   Buy NO at price (1-p):
 *     cost = shares * (1 - p)
 *     profit if NO resolves  = shares * p
 *     loss if YES resolves   = -shares * (1 - p)
 *     mid-sale at price q_no = shares * (q_no - (1-p))
 *       where q_no = 1 - probability_YES
 */

/**
 * Generate a 101-point P&L curve across probability 0%–100%.
 * @param {number} shares       - Number of shares purchased
 * @param {number} entryPrice   - Entry price in [0,1]
 * @param {'YES'|'NO'} side
 * @returns {Array<{probability: number, pnl: number, percentReturn: number}>}
 */
function generatePayoffCurve(shares, entryPrice, side) {
  const points = [];

  for (let i = 0; i <= 100; i++) {
    const prob = i / 100; // probability YES resolves

    let pnl;
    let cost;

    if (side === 'YES') {
      // YES share: bought at entryPrice, current market price tracks YES prob
      cost = shares * entryPrice;
      pnl = shares * (prob - entryPrice);
    } else {
      // NO share: bought at (1-entryPrice), current market price = (1 - prob)
      cost = shares * (1 - entryPrice);
      pnl = shares * ((1 - prob) - (1 - entryPrice));
    }

    const percentReturn = cost > 0 ? (pnl / cost) * 100 : 0;

    points.push({
      probability: i,
      pnl: Math.round(pnl * 1000) / 1000,
      percentReturn: Math.round(percentReturn * 10) / 10,
    });
  }

  return points;
}

/**
 * Calculate the breakeven probability (always equals entry price for prediction markets).
 * @param {number} shares
 * @param {number} entryPrice
 * @param {'YES'|'NO'} side
 * @returns {number} probability at which PnL = 0, expressed as a value in [0,1]
 */
function calculateBreakeven(shares, entryPrice, side) {
  // For YES: pnl = shares*(prob - entryPrice) = 0 → prob = entryPrice
  // For NO:  pnl = shares*((1-prob) - (1-entryPrice)) = shares*(entryPrice - prob) = 0 → prob = entryPrice
  return entryPrice;
}

/**
 * Compute summary statistics for a position.
 * @param {number} shares
 * @param {number} entryPrice
 * @param {'YES'|'NO'} side
 * @returns {{ cost, maxProfit, maxLoss, breakeven, riskReward }}
 */
function getPositionStats(shares, entryPrice, side) {
  let cost, maxProfit, maxLoss;

  if (side === 'YES') {
    cost = shares * entryPrice;
    maxProfit = shares * (1 - entryPrice); // resolves YES (prob=1)
    maxLoss = -shares * entryPrice;         // resolves NO  (prob=0)
  } else {
    cost = shares * (1 - entryPrice);
    maxProfit = shares * entryPrice;        // resolves NO  (prob=0)
    maxLoss = -shares * (1 - entryPrice);   // resolves YES (prob=1)
  }

  const breakeven = calculateBreakeven(shares, entryPrice, side);
  const riskReward = maxLoss !== 0 ? Math.abs(maxProfit / maxLoss) : Infinity;

  return { cost, maxProfit, maxLoss, breakeven, riskReward };
}

/**
 * Generate time-based scenario analysis.
 * Produces P&L for three probability paths over time remaining until resolution.
 *
 * @param {number} shares
 * @param {number} entryPrice
 * @param {'YES'|'NO'} side
 * @param {number} currentProb   - Current market probability in [0,1]
 * @param {string} resolutionDate - ISO date string
 * @returns {Array<{date, daysRemaining, bearPnl, basePnl, bullPnl, currentProbPnl}>}
 */
function generateScenarioAnalysis(shares, entryPrice, side, currentProb, resolutionDate) {
  const now = new Date();
  const end = new Date(resolutionDate);
  const totalDays = Math.max(1, Math.round((end - now) / 86400000));

  const scenarios = [];
  const steps = Math.min(totalDays, 20);

  for (let i = 0; i <= steps; i++) {
    const fraction = i / steps; // 0 = now, 1 = resolution
    const daysRemaining = Math.round(totalDays * (1 - fraction));
    const date = new Date(now.getTime() + fraction * (end - now)).toISOString().split('T')[0];

    // Probability paths
    const bearProb = currentProb * (1 - fraction) + 0.05 * fraction; // drifts to 5%
    const baseProbVal = currentProb; // stays constant
    const bullProb = currentProb * (1 - fraction) + 0.95 * fraction; // drifts to 95%

    const calcPnl = (prob) => {
      if (side === 'YES') {
        return shares * (prob - entryPrice);
      } else {
        return shares * ((1 - prob) - (1 - entryPrice));
      }
    };

    scenarios.push({
      date,
      daysRemaining,
      bearPnl: Math.round(calcPnl(bearProb) * 100) / 100,
      basePnl: Math.round(calcPnl(baseProbVal) * 100) / 100,
      bullPnl: Math.round(calcPnl(bullProb) * 100) / 100,
      currentProbPnl: Math.round(calcPnl(currentProb) * 100) / 100,
    });
  }

  return scenarios;
}

module.exports = {
  generatePayoffCurve,
  calculateBreakeven,
  getPositionStats,
  generateScenarioAnalysis,
};
