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
}

export interface PayoffPoint {
  probability: number;
  pnl: number;
  percentReturn: number;
}

export interface HedgePoint {
  assetPrice: number;
  cryptoPnl: number;
  hedgePnl: number;
  totalPnl: number;
}

export interface ScenarioPoint {
  date: string;
  daysRemaining: number;
  bearPnl: number;
  basePnl: number;
  bullPnl: number;
  currentProbPnl: number;
}

export interface PortfolioScenario {
  label: string;
  totalPnl: number;
  breakdown: Array<{ market: string; outcome: string; pnl: number }>;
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
