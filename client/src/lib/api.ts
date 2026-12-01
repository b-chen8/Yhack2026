// Data access. The browser talks to Polymarket and Coinbase directly (all of these
// APIs allow cross-origin requests), so the app runs as a static site with no
// backend. The Express server in server/ offers the same data and analytics as an
// optional API.

import type { Market, BarrierEvent } from '../types';
import { HEDGE_ASSETS, isHedgeEvent, marketsFromSearch, normalizeMarket, toBarrierEvent, type HedgeAsset } from './gamma';

const GAMMA = 'https://gamma-api.polymarket.com';
const CLOB = 'https://clob.polymarket.com';
const COINBASE = 'https://api.coinbase.com/v2';

async function getJson<T = unknown>(url: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) u.searchParams.set(k, String(v));
  const res = await fetch(u, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${u.host} responded ${res.status}`);
  return res.json() as Promise<T>;
}

/** Open markets, most traded in the last 24h first. */
export async function fetchMarkets(params?: { limit?: number; offset?: number; category?: string }): Promise<Market[]> {
  const data = await getJson<unknown>(`${GAMMA}/markets`, {
    limit: params?.limit ?? 50, // Gamma caps pages at 100
    offset: params?.offset ?? 0,
    active: true,
    closed: false,
    archived: false,
    order: 'volume24hr',
    ascending: false,
    tag: params?.category,
  });
  return (Array.isArray(data) ? data : []).map(normalizeMarket);
}

/** Search all open markets via Gamma's search (matches questions and event titles). */
export async function searchMarkets(q: string, limit = 50): Promise<Market[]> {
  const data = await getJson<{ events?: Record<string, unknown>[] }>(`${GAMMA}/public-search`, {
    q,
    limit_per_type: 20,
    events_status: 'active',
  });
  return marketsFromSearch(data.events ?? [], q, limit);
}

/** Live USD spot price from Coinbase. */
export async function fetchSpot(asset: string): Promise<{ asset: string; price: number; asOf: string }> {
  const data = await getJson<{ data?: { amount?: string } }>(`${COINBASE}/prices/${asset}-USD/spot`);
  const price = parseFloat(data.data?.amount ?? '');
  if (!(price > 0)) throw new Error(`No spot price for ${asset}`);
  return { asset, price, asOf: new Date().toISOString() };
}

/** Open "What price will <asset> hit" events, each parsed into a barrier ladder, soonest expiry first. */
export async function fetchHedgeEvents(asset: HedgeAsset): Promise<BarrierEvent[]> {
  const search = await getJson<{ events?: Record<string, unknown>[] }>(`${GAMMA}/public-search`, {
    q: `what price will ${HEDGE_ASSETS[asset]} hit`,
    limit_per_type: 25,
    events_status: 'active',
  });
  const candidates = (search.events ?? []).filter((e) => isHedgeEvent(e, asset));
  // Search results can carry trimmed market objects, so read each event in full
  const full = await Promise.all(
    candidates.map((e) => getJson<Record<string, unknown>>(`${GAMMA}/events/${e.id}`).catch(() => null))
  );
  return full
    .map((e) => (e ? toBarrierEvent(e) : null))
    .filter((e): e is BarrierEvent => e !== null)
    .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());
}

/** Last trade price for each token (polling fallback when the WebSocket is down). */
export async function fetchLastTradePrices(tokenIds: string[]): Promise<Record<string, number>> {
  const results = await Promise.allSettled(
    tokenIds.map((id) =>
      getJson<{ price?: string }>(`${CLOB}/last-trade-price`, { token_id: id }).then((d) => [id, parseFloat(d.price ?? '')] as const)
    )
  );
  const prices: Record<string, number> = {};
  for (const r of results) {
    if (r.status === 'fulfilled' && Number.isFinite(r.value[1])) prices[r.value[0]] = r.value[1];
  }
  return prices;
}
