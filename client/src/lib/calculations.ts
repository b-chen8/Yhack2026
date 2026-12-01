// Local calculations for real-time UI updates without API calls

export function generatePayoffCurve(shares: number, entryPrice: number, side: 'YES' | 'NO') {
  const points = [];
  for (let i = 0; i <= 100; i++) {
    const prob = i / 100;
    let pnl: number;
    let cost: number;

    if (side === 'YES') {
      cost = shares * entryPrice;
      pnl = shares * (prob - entryPrice);
    } else {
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

export function calculatePositionStats(shares: number, entryPrice: number, side: 'YES' | 'NO') {
  let cost: number, maxProfit: number, maxLoss: number;

  if (side === 'YES') {
    cost = shares * entryPrice;
    maxProfit = shares * (1 - entryPrice);
    maxLoss = -shares * entryPrice;
  } else {
    cost = shares * (1 - entryPrice);
    maxProfit = shares * entryPrice;
    maxLoss = -shares * (1 - entryPrice);
  }

  const breakeven = entryPrice; // always equals entry price for prediction markets
  const riskReward = maxLoss !== 0 ? Math.abs(maxProfit / maxLoss) : Infinity;
  return { cost, maxProfit, maxLoss, breakeven, riskReward };
}

export function formatCurrency(value: number, compact = false): string {
  if (compact) {
    if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
    if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatPercent(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`;
}
