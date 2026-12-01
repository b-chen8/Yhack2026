import axios from 'axios';
import type { Market, ScenarioPoint, PortfolioScenario, BarrierEvent, HedgePoint } from '../types';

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

export async function fetchMarketCount(): Promise<number | null> {
  const res = await api.get('/markets/count');
  return res.data.count;
}

export async function searchMarkets(q: string, limit = 50): Promise<Market[]> {
  const res = await api.get('/markets/search', { params: { q, limit } });
  return res.data;
}

export async function fetchSpot(asset: string): Promise<{ asset: string; price: number; asOf: string }> {
  const res = await api.get('/hedge/spot', { params: { asset } });
  return res.data;
}

export async function fetchHedgeEvents(asset: string): Promise<BarrierEvent[]> {
  const res = await api.get('/hedge/events', { params: { asset } });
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

/** Server-side version of the Hedge Tool's math (the page itself computes locally). */
export async function calculateHedge(params: {
  asset?: 'BTC' | 'ETH' | 'SOL';
  spot?: number;
  position: { direction: 'long' | 'short'; sizeUsd: number; entry?: number };
  expiry: string;
  legs: Array<{
    direction: 'up' | 'down';
    strike: number;
    side: 'YES' | 'NO';
    shares: number;
    cost: number;
    marketPrice?: number;
    sigma?: number;
  }>;
  vol?: number;
  priceRange?: { min: number; max: number };
  steps?: number;
}): Promise<{
  spot: number;
  years: number;
  refVol: number;
  legs: Array<{
    direction: 'up' | 'down';
    strike: number;
    side: 'YES' | 'NO';
    shares: number;
    cost: number;
    sigma: number;
    impliedVol: number | null;
    fairValue: number;
    edge: number;
    sharesToCover: number;
  }>;
  curve: HedgePoint[];
  stats: { premium: number; edge: number; breakevens: number[] };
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

/** Server-side version of the Portfolio Builder's math (the page itself computes locally). */
export async function calculatePortfolio(params: {
  positions: Array<{
    marketQuestion: string;
    side: 'YES' | 'NO';
    shares: number;
    entryPrice: number;
    currentPrice: number;
    marketId?: string;
    group?: string | null;
    groupLabel?: string | null;
  }>;
}): Promise<{
  summary: {
    expected: number;
    markToMarket: number;
    worstCase: number;
    bestCase: number;
    chanceOfProfit: number;
    tail5: number;
    scenarioCount: number;
    approximate: boolean;
  };
  groups: Array<{
    label: string;
    exclusive: boolean;
    positions: string[];
    expected: number;
    worstCase: number;
    bestCase: number;
    priceSum: number;
    outcomes: Array<{ label: string; prob: number; pnl: number }>;
  }>;
  histogram: Array<{ from: number; to: number; prob: number }>;
  scenarios: PortfolioScenario[] | null;
}> {
  const res = await api.post('/analytics/portfolio', params);
  return res.data;
}
