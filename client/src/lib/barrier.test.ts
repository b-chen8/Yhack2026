import { describe, expect, it } from 'vitest'
import {
  cryptoPnl,
  hedgeCurve,
  hedgePnlAt,
  impliedVol,
  legPayout,
  normCdf,
  sharesToCover,
  touchGivenTerminal,
  touchProbability,
  yearsUntil,
  type BarrierDirection,
  type CryptoPosition,
  type HedgeLegInput,
} from './barrier'

/** Deterministic PRNG (mulberry32) so the Monte Carlo test gives the same answer every run. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Monte Carlo touch probability under the same model (driftless GBM). Checking only at
 * discrete steps misses touches between them, which acts like a barrier further from
 * spot. The Broadie–Glasserman–Kou correction (β ≈ 0.5826) moves the simulated barrier
 * toward spot by exp(βσ√dt) to recover continuous monitoring.
 */
function monteCarloTouch(dir: BarrierDirection, spot: number, strike: number, sigma: number, years: number) {
  const paths = 20000
  const steps = 250
  const dt = years / steps
  const drift = -0.5 * sigma * sigma * dt
  const sd = sigma * Math.sqrt(dt)
  const shift = Math.exp((dir === 'down' ? 1 : -1) * 0.5826 * sd)
  const barrier = Math.log(strike * shift)
  const rand = rng(42)
  let hits = 0
  for (let p = 0; p < paths; p++) {
    let x = Math.log(spot)
    for (let i = 0; i < steps; i++) {
      const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
      x += drift + sd * z
      if (dir === 'down' ? x <= barrier : x >= barrier) {
        hits++
        break
      }
    }
  }
  return hits / paths
}

describe('normCdf', () => {
  it('matches standard values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7)
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 6)
    expect(normCdf(-1)).toBeCloseTo(0.158655, 6)
    expect(normCdf(Infinity)).toBe(1)
    expect(normCdf(-Infinity)).toBe(0)
  })

  it('is symmetric', () => {
    for (const x of [0.1, 0.7, 1.5, 3]) expect(normCdf(x) + normCdf(-x)).toBeCloseTo(1, 7)
  })
})

describe('touchProbability', () => {
  it('is 1 when the barrier is already touched, 0 with no vol or no time', () => {
    expect(touchProbability('down', 50, 60, 0.5, 0.1)).toBe(1)
    expect(touchProbability('up', 70, 60, 0.5, 0.1)).toBe(1)
    expect(touchProbability('down', 60, 50, 0, 0.1)).toBe(0)
    expect(touchProbability('up', 60, 70, 0.5, 0)).toBe(0)
  })

  it('rises with vol and time, falls with distance', () => {
    const p = (sigma: number, years: number, strike: number) => touchProbability('down', 60000, strike, sigma, years)
    expect(p(0.8, 0.1, 55000)).toBeGreaterThan(p(0.5, 0.1, 55000))
    expect(p(0.5, 0.2, 55000)).toBeGreaterThan(p(0.5, 0.1, 55000))
    expect(p(0.5, 0.1, 50000)).toBeLessThan(p(0.5, 0.1, 55000))
  })

  it('tends to 1 as the barrier approaches spot', () => {
    expect(touchProbability('down', 60000, 59999.99, 0.5, 0.1)).toBeGreaterThan(0.999)
    expect(touchProbability('up', 60000, 60000.01, 0.5, 0.1)).toBeGreaterThan(0.999)
  })

  it.each([
    ['down', 55000, 0.6, 30 / 365],
    ['up', 66000, 0.6, 30 / 365],
    ['down', 45000, 0.6, 30 / 365],
    ['up', 75000, 0.9, 0.25],
  ] as const)('agrees with Monte Carlo: %s barrier at %d', (dir, strike, sigma, years) => {
    const closed = touchProbability(dir, 60000, strike, sigma, years)
    expect(Math.abs(closed - monteCarloTouch(dir, 60000, strike, sigma, years))).toBeLessThan(0.01)
  })
})

describe('impliedVol', () => {
  it.each([
    ['down', 50000, 0.73, 0.1],
    ['up', 66000, 0.45, 6 / 365],
    ['down', 30000, 1.2, 1],
    ['up', 61000, 0.3, 1 / 365],
  ] as const)('round-trips %s %d at vol %f', (dir, strike, sigma, years) => {
    const price = touchProbability(dir, 60000, strike, sigma, years)
    expect(impliedVol(dir, price, 60000, strike, years)).toBeCloseTo(sigma, 6)
  })

  it('returns null when no vol can produce the price', () => {
    expect(impliedVol('down', 0, 60000, 50000, 0.1)).toBeNull()
    expect(impliedVol('down', 1, 60000, 50000, 0.1)).toBeNull()
    expect(impliedVol('down', 0.3, 60000, 50000, 0)).toBeNull()
    expect(impliedVol('down', 0.3, 45000, 50000, 0.1)).toBeNull() // already touched
  })
})

describe('touchGivenTerminal', () => {
  it('is certain when the price ends past the barrier', () => {
    expect(touchGivenTerminal('down', 60000, 55000, 54000, 0.5, 0.1)).toBe(1)
    expect(touchGivenTerminal('up', 60000, 66000, 70000, 0.5, 0.1)).toBe(1)
  })

  it('is a probability, smaller the further the end price is from the barrier', () => {
    const near = touchGivenTerminal('down', 60000, 55000, 56000, 0.5, 0.1)
    const far = touchGivenTerminal('down', 60000, 55000, 70000, 0.5, 0.1)
    expect(near).toBeGreaterThan(far)
    expect(near).toBeLessThan(1)
    expect(far).toBeGreaterThan(0)
  })

  it.each([
    ['down', 55000],
    ['up', 66000],
    ['down', 40000],
  ] as const)('averages over the end-price distribution to the touch probability (%s %d)', (dir, strike) => {
    const spot = 60000
    const sigma = 0.6
    const years = 30 / 365
    const s = sigma * Math.sqrt(years)
    let acc = 0
    let weight = 0
    for (let z = -8; z <= 8; z += 0.002) {
      const w = Math.exp((-z * z) / 2)
      acc += w * touchGivenTerminal(dir, spot, strike, spot * Math.exp(-(s * s) / 2 + s * z), sigma, years)
      weight += w
    }
    expect(acc / weight).toBeCloseTo(touchProbability(dir, spot, strike, sigma, years), 4)
  })
})

describe('hedge position', () => {
  const long: CryptoPosition = { direction: 'long', sizeUsd: 10000, entry: 60000 }
  const dip: HedgeLegInput = { id: 'a', direction: 'down', strike: 56000, side: 'YES', shares: 1000, cost: 0.26, sigma: 0.5 }
  const years = 6 / 365

  it('computes crypto P&L for long and short', () => {
    expect(cryptoPnl(long, 66000)).toBeCloseTo(1000, 6)
    expect(cryptoPnl({ ...long, direction: 'short' }, 66000)).toBeCloseTo(-1000, 6)
  })

  it('pays a YES leg in full when the price ends below a down barrier', () => {
    const p = legPayout(dip, 60000, 50000, years)
    expect(p).toEqual({ expected: 1, min: 1, max: 1 })
    const at = hedgePnlAt(long, [dip], 60000, years, 50000)
    expect(at.hedged).toBeCloseTo(cryptoPnl(long, 50000) + 1000 * (1 - 0.26), 6)
  })

  it('gives a NO leg the opposite payout', () => {
    const no = { ...dip, side: 'NO' as const, cost: 0.75 }
    expect(legPayout(no, 60000, 50000, years).expected).toBe(0)
    const yes = legPayout(dip, 60000, 62000, years).expected
    expect(legPayout(no, 60000, 62000, years).expected).toBeCloseTo(1 - yes, 12)
  })

  it('shows a payout range only when the outcome depends on the path', () => {
    const above = hedgePnlAt(long, [dip], 60000, years, 62000)
    expect(above.hedgedLow).toBeLessThan(above.hedged)
    expect(above.hedgedHigh).toBeGreaterThan(above.hedged)
    const below = hedgePnlAt(long, [dip], 60000, years, 50000)
    expect(below.hedgedLow).toBe(below.hedgedHigh)
  })

  it('sizes a cover so the position breaks even at the barrier', () => {
    const shares = sharesToCover(long, dip, [], 60000, years)
    const atBarrier = (n: number) => hedgePnlAt(long, [{ ...dip, shares: n }], 60000, years, 56000).hedged
    expect(atBarrier(shares)).toBeGreaterThanOrEqual(0)
    expect(atBarrier(shares - 1)).toBeLessThan(0)
  })

  it('needs no cover when the position is already profitable at the barrier', () => {
    const short: CryptoPosition = { ...long, direction: 'short' }
    expect(sharesToCover(short, dip, [], 60000, years)).toBe(0)
  })

  it('builds a sorted curve that includes each barrier exactly', () => {
    const curve = hedgeCurve(long, [dip], 60000, years, 45000, 75000, 50)
    expect(curve.some((p) => p.price === 56000)).toBe(true)
    for (let i = 1; i < curve.length; i++) expect(curve[i].price).toBeGreaterThan(curve[i - 1].price)
  })
})

describe('yearsUntil', () => {
  it('measures time to a date and never goes negative', () => {
    const now = Date.parse('2026-01-01T00:00:00Z')
    expect(yearsUntil('2026-07-02T15:00:00Z', now)).toBeCloseTo(0.5, 3)
    expect(yearsUntil('2025-01-01T00:00:00Z', now)).toBe(0)
  })
})
