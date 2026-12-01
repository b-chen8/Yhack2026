export interface Market {
  id: string;
  conditionId: string;
  question: string;
  slug: string;
  description?: string;
  image?: string;
  icon?: string;
  category?: string;
  tags?: string[];
  volume: number;
  liquidity: number;
  endDate?: string;
  active: boolean;
  outcomePrices?: string[];
  outcomes?: string[];
  tokens?: Array<{ token_id: string; outcome: string; price?: number }>;
  clobTokenIds?: string[] | string; // Gamma returns this as a JSON string
  bestBid?: number;
  bestAsk?: number;
  lastTradePrice?: number;
  negRisk?: boolean; // part of an event where exactly one market resolves YES
  events?: Array<{ id: string; title: string; negRisk?: boolean }>;
}

/** One barrier market from a "What price will X hit" event. */
export interface BarrierMarket {
  marketId: string;
  conditionId: string;
  question: string;
  direction: 'up' | 'down';
  strike: number;
  yesPrice: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  yesTokenId: string | null;
  noTokenId: string | null;
  liquidity: number;
}

export interface BarrierEvent {
  id: string;
  slug: string;
  title: string;
  endDate: string;
  resolutionSource: string | null;
  legs: BarrierMarket[];
}

export interface PayoffPoint {
  probability: number;
  pnl: number;
  percentReturn: number;
}

/** P&L at expiry for one terminal price (from /api/analytics/hedge). */
export interface HedgePoint {
  price: number;
  unhedged: number;
  /** Expected hedged P&L given the price ends here. */
  hedged: number;
  /** Range of hedged P&L depending on whether barriers were touched along the way. */
  hedgedLow: number;
  hedgedHigh: number;
}

export interface ScenarioPoint {
  date: string;
  daysRemaining: number;
  bearPnl: number;
  basePnl: number;
  bullPnl: number;
  currentProbPnl: number;
}

/** One combination of outcomes (from /api/analytics/portfolio). */
export interface PortfolioScenario {
  prob: number;
  pnl: number;
  /** One outcome label per group, in the order of `groups`. */
  outcomes: string[];
}

export interface Position {
  id: string;
  marketId: string;
  marketQuestion: string;
  shares: number;
  entryPrice: number;
  side: 'YES' | 'NO';
  currentPrice?: number;
}
