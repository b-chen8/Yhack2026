import { describe, expect, it } from 'vitest'
import {
  buildGroups,
  enumerateScenarios,
  histogram,
  markToMarket,
  pnlDistribution,
  positionPnl,
  probWhere,
  quantile,
  scenarioCount,
  shortName,
  type PortfolioPosition,
} from './portfolio'

let nextId = 0
const pos = (p: Partial<PortfolioPosition>): PortfolioPosition => ({
  id: String(nextId++),
  marketQuestion: 'Q',
  side: 'YES',
  shares: 100,
  entryPrice: 0.5,
  currentPrice: 0.5,
  ...p,
})

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const totals = (ps: PortfolioPosition[]) => {
  const groups = buildGroups(ps)
  return {
    groups,
    expected: sum(groups.map((g) => g.expected)),
    worst: sum(groups.map((g) => g.worst)),
    best: sum(groups.map((g) => g.best)),
  }
}

/** Deterministic PRNG for generated portfolios. */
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

describe('positionPnl', () => {
  it.each([
    ['YES', true, 60],
    ['YES', false, -40],
    ['NO', true, -60],
    ['NO', false, 40],
  ] as const)('%s position, resolves YES=%s → %d', (side, yes, expected) => {
    expect(positionPnl(pos({ side, entryPrice: 0.4 }), yes)).toBeCloseTo(expected, 9)
  })

  it('marks to market at the current price', () => {
    expect(markToMarket(pos({ entryPrice: 0.4, currentPrice: 0.5 }))).toBeCloseTo(10, 9)
    expect(markToMarket(pos({ side: 'NO', entryPrice: 0.4, currentPrice: 0.5 }))).toBeCloseTo(-10, 9)
  })
})

describe('outcome groups', () => {
  const dem = { group: 'event:30829', groupLabel: 'Democratic Nominee 2028' }
  const newsom = pos({ marketId: 'newsom', marketQuestion: 'Will Gavin Newsom win the nomination?', entryPrice: 0.11, currentPrice: 0.116, ...dem })
  const aoc = pos({ marketId: 'aoc', marketQuestion: 'Will AOC win the nomination?', entryPrice: 0.17, currentPrice: 0.1705, ...dem })

  it('lets at most one market in an exclusive event win', () => {
    const { groups, best, worst } = totals([newsom, aoc])
    expect(groups).toHaveLength(1)
    expect(groups[0].outcomes.map((o) => o.label)).toEqual(['Gavin Newsom wins', 'AOC wins', 'none of these'])
    // Independent markets would allow both to win (+172); exclusive ones can't
    expect(best).toBeCloseTo(72, 9)
    expect(worst).toBeCloseTo(-28, 9)
  })

  it('treats the same two markets as independent without a group', () => {
    const { groups, best } = totals([{ ...newsom, group: null }, { ...aoc, group: null }])
    expect(groups).toHaveLength(2)
    expect(best).toBeCloseTo(172, 9)
  })

  it('resolves positions on the same market together', () => {
    const yes = pos({ marketId: 'x', entryPrice: 0.4 })
    const no = pos({ marketId: 'x', side: 'NO', entryPrice: 0.4 })
    const { groups, best, worst } = totals([yes, no])
    expect(groups).toHaveLength(1)
    expect(best).toBeCloseTo(0, 9)
    expect(worst).toBeCloseTo(0, 9)
  })

  it('matches manual positions on the same question, ignoring case and spaces', () => {
    const groups = buildGroups([pos({ marketQuestion: 'Will X happen?' }), pos({ marketQuestion: '  will x happen? ' })])
    expect(groups).toHaveLength(1)
  })

  it('scales down odds in a group priced above 100%', () => {
    const a = pos({ marketId: 'a', currentPrice: 0.6, group: 'g' })
    const b = pos({ marketId: 'b', currentPrice: 0.5, group: 'g' })
    const [g] = buildGroups([a, b])
    expect(g.priceSum).toBeCloseTo(1.1, 9)
    expect(g.outcomes.map((o) => o.label)).not.toContain('none of these')
    expect(sum(g.outcomes.map((o) => o.prob))).toBeCloseTo(1, 12)
    expect(g.outcomes[0].prob).toBeCloseTo(0.6 / 1.1, 12)
  })

  it('values the portfolio at mark-to-market when odds need no scaling', () => {
    const r = rng(7)
    const ps = Array.from({ length: 12 }, (_, i) =>
      pos({
        marketId: `m${i}`,
        side: r() < 0.5 ? 'YES' : 'NO',
        shares: Math.round(10 + r() * 500),
        entryPrice: 0.05 + r() * 0.9,
        currentPrice: 0.02 + r() * 0.15, // small, so each 3-market group sums below 1
        group: i % 3 === 0 ? null : `g${i % 4}`,
      })
    )
    expect(totals(ps).expected).toBeCloseTo(sum(ps.map(markToMarket)), 6)
  })
})

describe('P&L distribution', () => {
  /** Random portfolio mixing exclusive groups, shared markets and independent markets. */
  function randomPortfolio(seed: number, n: number) {
    const r = rng(seed)
    return Array.from({ length: n }, (_, i) =>
      pos({
        marketId: `m${Math.floor(r() * n * 0.8)}`, // some positions share a market
        side: r() < 0.5 ? 'YES' : 'NO',
        shares: Math.round(5 + r() * 300),
        entryPrice: Math.round((0.02 + r() * 0.96) * 1000) / 1000,
        currentPrice: Math.round((0.01 + r() * 0.3) * 1000) / 1000,
        group: i % 4 === 0 ? 'race-a' : i % 5 === 0 ? 'race-b' : null,
      })
    )
  }

  it.each([1, 2, 3])('equals brute-force enumeration exactly (seed %i)', (seed) => {
    const groups = buildGroups(randomPortfolio(seed, 9))
    const dist = pnlDistribution(groups)
    const scenarios = enumerateScenarios(groups, 100_000)!
    expect(dist.approximate).toBe(false)
    expect(scenarios).toHaveLength(scenarioCount(groups))

    // Compare probability per cent of P&L, rounding only the final totals
    const byCent = (pts: Array<{ pnl: number; prob: number }>) => {
      const m = new Map<number, number>()
      for (const p of pts) {
        const k = Math.round(p.pnl * 100)
        m.set(k, (m.get(k) ?? 0) + p.prob)
      }
      return m
    }
    const brute = byCent(scenarios)
    const fast = byCent(dist.points)
    expect([...fast.keys()].sort()).toEqual([...brute.keys()].sort())
    for (const [k, p] of brute) expect(fast.get(k)).toBeCloseTo(p, 12)
    expect(sum(dist.points.map((p) => p.prob * p.pnl))).toBeCloseTo(sum(scenarios.map((s) => s.prob * s.pnl)), 9)
  })

  it('keeps total probability and the mean, and stays close on chance of profit, when bucketing', () => {
    // Irregular sizes make almost every combination a distinct P&L, forcing re-binning
    const r = rng(11)
    const ps = Array.from({ length: 16 }, (_, i) =>
      pos({ marketId: `m${i}`, shares: 100 + Math.round(r() * 9000) / 7, entryPrice: 0.3 + r() * 0.4, currentPrice: 0.2 + r() * 0.6 })
    )
    const groups = buildGroups(ps)
    const dist = pnlDistribution(groups)
    expect(dist.approximate).toBe(true)
    expect(sum(dist.points.map((p) => p.prob))).toBeCloseTo(1, 10)

    const exact = enumerateScenarios(groups, 70_000)! // 2^16 = 65,536
    const exactMean = sum(exact.map((s) => s.prob * s.pnl))
    expect(sum(dist.points.map((p) => p.prob * p.pnl))).toBeCloseTo(exactMean, 6)
    // Bucketing happens partway through, so outcomes near zero can land on either
    // side: the chance of profit is close, not exact
    const exactProfit = sum(exact.filter((s) => s.pnl > 0).map((s) => s.prob))
    expect(Math.abs(probWhere(dist, (v) => v > 0) - exactProfit)).toBeLessThan(0.002)
  })

  it('handles portfolios far too large to enumerate', () => {
    const ps = Array.from({ length: 40 }, (_, i) =>
      pos({ marketId: `m${i}`, shares: 50 + i * 7, entryPrice: 0.3 + (i % 5) * 0.1, currentPrice: 0.35 + (i % 4) * 0.1 })
    )
    const groups = buildGroups(ps)
    expect(scenarioCount(groups)).toBe(2 ** 40)
    expect(enumerateScenarios(groups)).toBeNull()
    const dist = pnlDistribution(groups)
    expect(sum(dist.points.map((p) => p.prob))).toBeCloseTo(1, 10)
    const { worst, best } = totals(ps)
    expect(dist.points[0].pnl).toBeGreaterThanOrEqual(worst - 0.01)
    expect(dist.points[dist.points.length - 1].pnl).toBeLessThanOrEqual(best + 0.01)
  })

  it('reads quantiles from the cumulative distribution', () => {
    const dist = { points: [{ pnl: -100, prob: 0.04 }, { pnl: -10, prob: 0.5 }, { pnl: 50, prob: 0.46 }], approximate: false }
    expect(quantile(dist, 0.03)).toBe(-100)
    expect(quantile(dist, 0.05)).toBe(-10)
    expect(quantile(dist, 0.99)).toBe(50)
    expect(probWhere(dist, (v) => v > 0)).toBeCloseTo(0.46, 12)
  })

  it('draws one bar per outcome when there are few, equal buckets otherwise', () => {
    const few = { points: [{ pnl: -5, prob: 0.5 }, { pnl: 5, prob: 0.5 }], approximate: false }
    expect(histogram(few, 30)).toHaveLength(2)
    const many = pnlDistribution(buildGroups(Array.from({ length: 10 }, (_, i) => pos({ marketId: `m${i}`, shares: 10 + i * 3 }))))
    const bars = histogram(many, 30)
    expect(bars).toHaveLength(30)
    expect(sum(bars.map((b) => b.prob))).toBeCloseTo(1, 10)
  })
})

describe('shortName', () => {
  it('extracts the subject of a "Will X win…" question', () => {
    expect(shortName('Will Gavin Newsom win the 2028 Democratic presidential nomination?')).toBe('Gavin Newsom')
    expect(shortName('Will Bitcoin dip to $55,000 by December 31, 2026?')).toBe('Bitcoin')
  })

  it('truncates long text', () => {
    expect(shortName('Fed decision in December: rates unchanged after the meeting?').length).toBeLessThanOrEqual(28)
  })
})
