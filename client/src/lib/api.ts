import axios from 'axios';
import type { Market, ScenarioPoint, PortfolioScenario } from '../types';

const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

export async function fetchMarkets(params?: {
  limit?: number;
  offset?: number;
  search?: string;
  category?: string;
  active?: boolean;
}): Promise<Market[]> {
  const res = await api.get('/markets', { params });
  return res.data;
}

export async function fetchMarketCount(): Promise<number> {
  const res = await api.get('/markets/count');
  return res.data.count;
}

export async function searchMarkets(q: string, limit = 50): Promise<Market[]> {
  const res = await api.get('/markets/search', { params: { q, limit } });
  return res.data;
}

export async function fetchMarket(id: string): Promise<Market> {
  const res = await api.get(`/markets/${id}`);
  return res.data;
}

export async function calculatePnL(params: {
  shares: number;
  entryPrice: number;
  side: 'YES' | 'NO';
  marketQuestion?: string;
}): Promise<{
  curve: Array<{ probability: number; pnl: number; percentReturn: number }>;
  maxProfit: number;
  maxLoss: number;
  breakeven: number;
  cost: number;
  riskReward: number;
}> {
  const res = await api.post('/analytics/pnl', params);
  return res.data;
}

export async function calculateHedge(params: {
  cryptoSize: number;
  cryptoEntryPrice: number;
  cryptoAsset: string;
  hedgeShares: number;
  hedgeEntryPrice: number;
  hedgeSide: 'YES' | 'NO';
  hedgeMarketQuestion?: string;
  priceRange: { min: number; max: number };
}): Promise<{
  curve: Array<{ assetPrice: number; cryptoPnl: number; hedgePnl: number; totalPnl: number }>;
  stats: { maxProfit: number; maxLoss: number; breakeven: number | null; hedgeRatio: number };
}> {
  const res = await api.post('/analytics/hedge', params);
  return res.data;
}

export async function calculateScenario(params: {
  shares: number;
  entryPrice: number;
  side: 'YES' | 'NO';
  currentProb: number;
  resolutionDate: string;
}): Promise<ScenarioPoint[]> {
  const res = await api.post('/analytics/scenario', params);
  return res.data;
}

export async function calculatePortfolio(params: {
  positions: Array<{
    shares: number;
    entryPrice: number;
    side: 'YES' | 'NO';
    marketQuestion: string;
    currentPrice: number;
  }>;
}): Promise<{
  curve: PortfolioScenario[];
  summary: {
    bestCase: number;
    worstCase: number;
    avgCase: number;
    positiveScenariosCount: number;
    totalScenarios: number;
  };
}> {
  const res = await api.post('/analytics/portfolio', params);
  return res.data;
}
