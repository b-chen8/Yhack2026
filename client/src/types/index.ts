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
  volume24hr?: number;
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

export interface Position {
  id: string;
  marketId: string;
  marketQuestion: string;
  shares: number;
  entryPrice: number;
  side: 'YES' | 'NO';
  currentPrice?: number;
}
