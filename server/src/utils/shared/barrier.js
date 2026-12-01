// GENERATED from client/src/lib/barrier.ts by server/scripts/sync-math.js. Do not edit;
// change the client file and run `npm run sync-math` in server/.
"use strict";
// One-touch barrier math for Polymarket "What price will X hit" markets.
//
// These markets are one-touch binaries: YES pays $1 if the asset trades at the
// level at ANY time before the deadline, even if it recovers afterwards. We model
// the asset as a driftless geometric Brownian motion (zero rates, no carry), the
// standard quick model for short-dated crypto options, with continuous monitoring.
Object.defineProperty(exports, "__esModule", { value: true });
exports.yearsUntil = yearsUntil;
exports.normCdf = normCdf;
exports.touchProbability = touchProbability;
exports.impliedVol = impliedVol;
exports.touchGivenTerminal = touchGivenTerminal;
exports.cryptoPnl = cryptoPnl;
exports.legPayout = legPayout;
exports.hedgePnlAt = hedgePnlAt;
exports.hedgeCurve = hedgeCurve;
exports.sharesToCover = sharesToCover;
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
function yearsUntil(date, now = Date.now()) {
    return Math.max(0, (new Date(date).getTime() - now) / YEAR_MS);
}
/** Standard normal CDF (Abramowitz & Stegun 26.2.17, |error| < 7.5e-8). */
function normCdf(x) {
    if (x === Infinity)
        return 1;
    if (x === -Infinity)
        return 0;
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    const tail = 0.3989422804014327 * Math.exp((-x * x) / 2) * poly;
    return x >= 0 ? 1 - tail : tail;
}
function alreadyTouched(direction, spot, strike) {
    return direction === 'down' ? spot <= strike : spot >= strike;
}
/**
 * Probability the price touches `strike` before expiry, starting from `spot`,
 * with annualised volatility `sigma` and `years` to expiry.
 * Closed form for the running min/max of Brownian motion with drift -σ²/2.
 */
function touchProbability(direction, spot, strike, sigma, years) {
    if (alreadyTouched(direction, spot, strike))
        return 1;
    if (!(sigma > 0) || !(years > 0))
        return 0;
    const s = sigma * Math.sqrt(years);
    const b = Math.log(strike / spot); // < 0 for down barriers, > 0 for up
    const ratio = spot / strike;
    const p = direction === 'down'
        ? normCdf((b + (s * s) / 2) / s) + ratio * normCdf((b - (s * s) / 2) / s)
        : normCdf((-b - (s * s) / 2) / s) + ratio * normCdf((-b + (s * s) / 2) / s);
    return Math.min(1, Math.max(0, p));
}
/**
 * Volatility that makes the model touch probability equal the market's YES price.
 * Touch probability rises monotonically with vol, so bisection is safe.
 * Returns null when the price is outside what any vol in [1%, 1000%] can produce.
 */
function impliedVol(direction, price, spot, strike, years) {
    if (!(price > 0 && price < 1) || !(years > 0) || alreadyTouched(direction, spot, strike))
        return null;
    let lo = 0.01;
    let hi = 10;
    if (touchProbability(direction, spot, strike, lo, years) > price)
        return null;
    if (touchProbability(direction, spot, strike, hi, years) < price)
        return null;
    for (let i = 0; i < 80; i++) {
        const mid = (lo + hi) / 2;
        if (touchProbability(direction, spot, strike, mid, years) < price)
            lo = mid;
        else
            hi = mid;
    }
    return (lo + hi) / 2;
}
/**
 * Probability the barrier was touched at some point, given the price ends at
 * `terminal` (Brownian-bridge result; the drift drops out once the endpoint is fixed).
 */
function touchGivenTerminal(direction, spot, strike, terminal, sigma, years) {
    if (alreadyTouched(direction, spot, strike) || alreadyTouched(direction, terminal, strike))
        return 1;
    if (!(sigma > 0) || !(years > 0))
        return 0;
    return Math.exp((-2 * Math.log(strike / spot) * Math.log(strike / terminal)) / (sigma * sigma * years));
}
function cryptoPnl(pos, price) {
    const sign = pos.direction === 'long' ? 1 : -1;
    return sign * pos.sizeUsd * (price / pos.entry - 1);
}
/** Payout per share of a leg when the price ends at `terminal`: expected, and the range over paths. */
function legPayout(leg, spot, terminal, years) {
    const q = touchGivenTerminal(leg.direction, spot, leg.strike, terminal, leg.sigma, years);
    const expected = leg.side === 'YES' ? q : 1 - q;
    // Once the terminal price is past the barrier, the outcome is certain
    const certain = q >= 1;
    return {
        expected,
        min: certain ? expected : 0,
        max: certain ? expected : 1,
    };
}
function hedgePnlAt(pos, legs, spot, years, terminal) {
    const base = cryptoPnl(pos, terminal);
    let exp = 0;
    let lo = 0;
    let hi = 0;
    for (const leg of legs) {
        const p = legPayout(leg, spot, terminal, years);
        exp += leg.shares * (p.expected - leg.cost);
        lo += leg.shares * (p.min - leg.cost);
        hi += leg.shares * (p.max - leg.cost);
    }
    return {
        price: terminal,
        unhedged: base,
        hedged: base + exp,
        hedgedLow: base + lo,
        hedgedHigh: base + hi,
        hedge: exp,
    };
}
function hedgeCurve(pos, legs, spot, years, priceMin, priceMax, steps = 200) {
    const prices = new Set();
    for (let i = 0; i <= steps; i++)
        prices.add(priceMin + (i / steps) * (priceMax - priceMin));
    // Include each barrier exactly so the kink there is drawn sharply
    for (const leg of legs)
        if (leg.strike > priceMin && leg.strike < priceMax)
            prices.add(leg.strike);
    return [...prices].sort((a, b) => a - b).map((p) => hedgePnlAt(pos, legs, spot, years, p));
}
/**
 * Shares of `leg` needed so that, if the price ends exactly at its barrier, the
 * whole position (crypto + other legs + this leg net of premium) breaks even.
 */
function sharesToCover(pos, leg, otherLegs, spot, years) {
    const atBarrier = hedgePnlAt(pos, otherLegs, spot, years, leg.strike).hedged;
    if (atBarrier >= 0)
        return 0;
    const payoutAtBarrier = leg.side === 'YES' ? 1 : 0; // the barrier is certainly touched there
    const netPerShare = payoutAtBarrier - leg.cost;
    if (netPerShare <= 0)
        return 0;
    return Math.ceil(-atBarrier / netPerShare);
}
