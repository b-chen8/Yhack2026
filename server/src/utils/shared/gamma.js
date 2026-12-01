// GENERATED from client/src/lib/gamma.ts by server/scripts/sync-math.js. Do not edit;
// change the client file and run `npm run sync-math` in server/.
"use strict";
// Parsing for Polymarket Gamma API responses. Pure functions (no fetching), shared
// with the server via server/scripts/sync-math.js so both read the data the same way.
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIN_HEDGE_TIME_LEFT_MS = exports.HEDGE_ASSETS = void 0;
exports.parseJsonArray = parseJsonArray;
exports.normalizeMarket = normalizeMarket;
exports.marketsFromSearch = marketsFromSearch;
exports.isHedgeEvent = isHedgeEvent;
exports.parseBarrierLeg = parseBarrierLeg;
exports.toBarrierEvent = toBarrierEvent;
/** Gamma sends some array fields as JSON strings, e.g. outcomePrices: '["0.4", "0.6"]'. */
function parseJsonArray(v) {
    if (Array.isArray(v))
        return v;
    if (typeof v !== 'string')
        return undefined;
    try {
        const parsed = JSON.parse(v);
        return Array.isArray(parsed) ? parsed : undefined;
    }
    catch {
        return undefined;
    }
}
function num(v) {
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : null;
}
function normalizeMarket(m) {
    return {
        ...m,
        volume: parseFloat(m.volume) || 0,
        liquidity: parseFloat(m.liquidity) || 0,
        outcomes: parseJsonArray(m.outcomes),
        outcomePrices: parseJsonArray(m.outcomePrices),
        clobTokenIds: parseJsonArray(m.clobTokenIds),
    };
}
/**
 * Flatten /public-search events into open markets matching every word of the query.
 * Words may match the market's question, its group label or its event's title, so
 * "nomination" finds every candidate while "newsom" picks one out of a big event.
 * Each market carries its event (id, title, negRisk) for grouping.
 */
function marketsFromSearch(events, query, limit = 50) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    const seen = new Set();
    for (const e of events) {
        if (e.closed)
            continue;
        for (const m of e.markets || []) {
            if (m.closed || m.active === false || seen.has(String(m.id)))
                continue;
            const text = `${m.question || ''} ${m.groupItemTitle || ''} ${e.title || ''}`.toLowerCase();
            if (!words.every((w) => text.includes(w)))
                continue;
            seen.add(String(m.id));
            out.push(normalizeMarket({
                ...m,
                events: m.events ?? [{ id: String(e.id), title: e.title, negRisk: !!e.negRisk }],
            }));
        }
    }
    return out.sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, limit);
}
// ─── Crypto price-barrier events ("What price will Bitcoin hit …") ───────────
exports.HEDGE_ASSETS = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
/** Skip events about to expire: they're effectively settled, and T → 0 breaks the vol math. */
exports.MIN_HEDGE_TIME_LEFT_MS = 60 * 60 * 1000;
function isHedgeEvent(e, asset, now = Date.now()) {
    // Only "What price will <Asset> hit …" events; skips e.g. ETH/BTC and volatility-index events
    const titleRe = new RegExp(`^What price will ${exports.HEDGE_ASSETS[asset]} hit\\b`, 'i');
    return titleRe.test(e.title || '') && !e.closed && new Date(e.endDate).getTime() > now + exports.MIN_HEDGE_TIME_LEFT_MS;
}
/**
 * One market from a "What price will X hit" event as a barrier leg. These are
 * one-touch markets: YES pays $1 if the price trades at the level at any time
 * before the deadline. Returns null for markets that can't be parsed.
 */
function parseBarrierLeg(m) {
    const title = m.groupItemTitle || '';
    const q = m.question || '';
    let direction = null;
    if (title.includes('↓') || /\bdip\b|\bfall\b|\bdrop\b/i.test(q))
        direction = 'down';
    else if (title.includes('↑') || /\breach\b|\bhit\b|\brise\b/i.test(q))
        direction = 'up';
    if (!direction)
        return null;
    const strikeText = (title.match(/[\d,.]+/) || q.match(/\$([\d,.]+)/) || [])[0];
    const strike = strikeText ? parseFloat(strikeText.replace(/[$,]/g, '')) : NaN;
    if (!(strike > 0))
        return null;
    const tokens = parseJsonArray(m.clobTokenIds) ?? [];
    const outcomePrices = (parseJsonArray(m.outcomePrices) ?? []).map(Number);
    const bestBid = num(m.bestBid);
    const bestAsk = num(m.bestAsk);
    const mid = bestBid !== null && bestAsk !== null && bestAsk > bestBid && bestAsk - bestBid <= 0.1
        ? (bestBid + bestAsk) / 2
        : num(outcomePrices[0]) ?? num(m.lastTradePrice);
    return {
        marketId: String(m.id),
        conditionId: m.conditionId,
        question: q,
        direction,
        strike,
        yesPrice: mid === null ? null : Math.round(mid * 10000) / 10000,
        bestBid,
        bestAsk,
        yesTokenId: tokens[0] || null,
        noTokenId: tokens[1] || null,
        liquidity: num(m.liquidityNum ?? m.liquidity) || 0,
    };
}
/** A full Gamma event as a barrier ladder (open legs only, highest strike first), or null if empty. */
function toBarrierEvent(e) {
    const legs = (e.markets || [])
        .filter((m) => !m.closed && m.active !== false)
        .map(parseBarrierLeg)
        .filter((l) => l !== null)
        .sort((a, b) => b.strike - a.strike);
    if (legs.length === 0)
        return null;
    return {
        id: String(e.id),
        slug: e.slug,
        title: e.title,
        endDate: e.endDate,
        resolutionSource: e.resolutionSource || null,
        legs,
    };
}
