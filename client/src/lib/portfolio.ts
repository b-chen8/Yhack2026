// Portfolio of binary prediction-market positions, valued at resolution.
//
// Positions are grouped into "outcome groups" whose resolutions are linked:
//  - two positions on the same market resolve together (one outcome, not two);
//  - markets in the same exclusive group (a negRisk event such as "Democratic
//    nominee 2028", or a group the user labels) can have at most one YES.
// Distinct groups are treated as independent. Current market prices are used as
// probabilities, so the expected P&L equals mark-to-market value (up to
// normalisation inside over-priced groups).

export type Side = 'YES' | 'NO'

export interface PortfolioPosition {
  id: string
  marketQuestion: string
  side: Side
  shares: number
  /** YES price at entry, 0–1. A NO position's cost per share is 1 − entryPrice. */
  entryPrice: number
  /** Current YES price, 0–1. */
  currentPrice: number
  marketId?: string
  yesTokenId?: string
  /** Positions with the same group key are mutually exclusive (at most one YES). */
  group?: string | null
  /** Display name for the group (e.g. the Polymarket event title). */
  groupLabel?: string | null
}

export function positionPnl(pos: PortfolioPosition, resolvesYes: boolean): number {
  const payout = pos.side === 'YES' ? (resolvesYes ? 1 : 0) : resolvesYes ? 0 : 1
  const cost = pos.side === 'YES' ? pos.entryPrice : 1 - pos.entryPrice
  return pos.shares * (payout - cost)
}

export function markToMarket(pos: PortfolioPosition): number {
  const value = pos.side === 'YES' ? pos.currentPrice : 1 - pos.currentPrice
  const cost = pos.side === 'YES' ? pos.entryPrice : 1 - pos.entryPrice
  return pos.shares * (value - cost)
}

/** Same market ⇒ same outcome. Linked positions use the market id, manual ones their question text. */
export function marketKey(pos: PortfolioPosition): string {
  return pos.marketId ? `m:${pos.marketId}` : `q:${pos.marketQuestion.trim().toLowerCase()}`
}

export interface GroupOutcome {
  /** Market key that resolves YES, or null when none of the group's markets do. */
  winner: string | null
  label: string
  prob: number
  pnl: number
}

export interface OutcomeGroup {
  key: string
  label: string
  exclusive: boolean
  markets: Array<{ key: string; question: string; price: number }>
  positions: PortfolioPosition[]
  outcomes: GroupOutcome[]
  expected: number
  worst: number
  best: number
  /** Sum of YES prices in an exclusive group; > 1 means the prices were normalised. */
  priceSum: number
}

export function buildGroups(positions: PortfolioPosition[]): OutcomeGroup[] {
  // Bucket positions: exclusive groups by group key, everything else by market
  const buckets = new Map<string, { exclusive: boolean; label: string; positions: PortfolioPosition[] }>()
  for (const pos of positions) {
    const exclusive = !!pos.group
    const key = exclusive ? `g:${pos.group}` : marketKey(pos)
    const b = buckets.get(key) ?? {
      exclusive,
      label: exclusive ? pos.groupLabel || String(pos.group) : pos.marketQuestion || 'Untitled market',
      positions: [],
    }
    b.positions.push(pos)
    buckets.set(key, b)
  }

  const groups: OutcomeGroup[] = []
  for (const [key, b] of buckets) {
    // Distinct markets in the bucket (first position's price represents the market)
    const markets = new Map<string, { key: string; question: string; price: number }>()
    for (const p of b.positions) {
      const k = marketKey(p)
      if (!markets.has(k)) markets.set(k, { key: k, question: p.marketQuestion, price: clamp01(p.currentPrice) })
    }
    const mkts = [...markets.values()]
    const pnlIf = (winner: string | null) =>
      b.positions.reduce((s, p) => s + positionPnl(p, marketKey(p) === winner), 0)

    let outcomes: GroupOutcome[]
    let priceSum = 1
    if (b.exclusive && mkts.length > 0) {
      priceSum = mkts.reduce((s, m) => s + m.price, 0)
      const scale = priceSum > 1 ? 1 / priceSum : 1
      outcomes = mkts.map((m) => ({
        winner: m.key,
        label: `${shortName(m.question)} wins`,
        prob: m.price * scale,
        pnl: pnlIf(m.key),
      }))
      const rest = 1 - priceSum
      // "None of these" is always possible unless the prices already account for every outcome
      if (rest > 1e-9) outcomes.push({ winner: null, label: 'none of these', prob: rest, pnl: pnlIf(null) })
    } else {
      const m = mkts[0]
      outcomes = [
        { winner: m.key, label: 'YES', prob: m.price, pnl: pnlIf(m.key) },
        { winner: null, label: 'NO', prob: 1 - m.price, pnl: pnlIf(null) },
      ]
    }

    const pnls = outcomes.map((o) => o.pnl)
    groups.push({
      key,
      label: b.label,
      exclusive: b.exclusive,
      markets: mkts,
      positions: b.positions,
      outcomes,
      expected: outcomes.reduce((s, o) => s + o.prob * o.pnl, 0),
      worst: Math.min(...pnls),
      best: Math.max(...pnls),
      priceSum,
    })
  }
  return groups
}

// ─── Distribution of total P&L ───────────────────────────────────────────────

export interface Distribution {
  /** Sorted ascending by pnl. */
  points: Array<{ pnl: number; prob: number }>
  approximate: boolean
}

const MAX_POINTS = 4000
const REBIN_TO = 1000

type Point = { pnl: number; prob: number }

/** Merge points into buckets, keeping each bucket's probability-weighted mean P&L. */
function mergeInto(acc: Map<number, { sum: number; prob: number }>, key: number, pnl: number, prob: number) {
  const a = acc.get(key)
  if (a) {
    a.sum += pnl * prob
    a.prob += prob
  } else {
    acc.set(key, { sum: pnl * prob, prob })
  }
}

function fromBuckets(acc: Map<number, { sum: number; prob: number }>): Point[] {
  return [...acc.values()].map((a) => ({ pnl: a.sum / a.prob, prob: a.prob }))
}

/**
 * Distribution of total P&L: an exact convolution across independent groups. Totals
 * that agree to a millionth of a dollar are merged (that only absorbs floating-point
 * noise; rounding to cents at each step would let errors build up). If the number of
 * distinct totals grows past MAX_POINTS it is re-binned, which keeps total probability
 * and the mean but makes the shape approximate.
 */
export function pnlDistribution(groups: OutcomeGroup[]): Distribution {
  let dist: Point[] = [{ pnl: 0, prob: 1 }]
  let approximate = false
  for (const g of groups) {
    const next = new Map<number, { sum: number; prob: number }>()
    for (const d of dist) {
      for (const o of g.outcomes) {
        if (o.prob <= 0) continue
        const v = d.pnl + o.pnl
        mergeInto(next, Math.round(v * 1e6), v, d.prob * o.prob)
      }
    }
    dist = fromBuckets(next)
    if (dist.length > MAX_POINTS) {
      dist = rebin(dist, REBIN_TO)
      approximate = true
    }
  }
  return { points: dist.sort((a, b) => a.pnl - b.pnl), approximate }
}

function rebin(dist: Point[], bins: number): Point[] {
  let lo = Infinity
  let hi = -Infinity
  for (const d of dist) {
    lo = Math.min(lo, d.pnl)
    hi = Math.max(hi, d.pnl)
  }
  const w = (hi - lo) / bins || 1
  const acc = new Map<number, { sum: number; prob: number }>()
  for (const d of dist) {
    // Buckets are anchored at 0, so none mixes gains with losses
    const i = d.pnl > 0 ? Math.ceil(d.pnl / w) : Math.floor(d.pnl / w)
    mergeInto(acc, i, d.pnl, d.prob)
  }
  return fromBuckets(acc)
}

export function probWhere(d: Distribution, pred: (pnl: number) => boolean) {
  return d.points.reduce((s, p) => s + (pred(p.pnl) ? p.prob : 0), 0)
}

/** P&L at the q-quantile (e.g. 0.05 → 5% of outcomes are at or below this). */
export function quantile(d: Distribution, q: number): number {
  let cum = 0
  for (const p of d.points) {
    cum += p.prob
    if (cum >= q - 1e-12) return p.pnl
  }
  return d.points.length ? d.points[d.points.length - 1].pnl : 0
}

/** Histogram for display: each distinct outcome if there are few, otherwise equal-width buckets. */
export function histogram(d: Distribution, maxBars = 30) {
  if (d.points.length <= maxBars) {
    return d.points.map((p) => ({ from: p.pnl, to: p.pnl, mid: p.pnl, prob: p.prob }))
  }
  const lo = d.points[0].pnl
  const hi = d.points[d.points.length - 1].pnl
  const w = (hi - lo) / maxBars || 1
  const bars = Array.from({ length: maxBars }, (_, i) => ({ from: lo + i * w, to: lo + (i + 1) * w, mid: lo + (i + 0.5) * w, prob: 0 }))
  for (const p of d.points) bars[Math.min(maxBars - 1, Math.floor((p.pnl - lo) / w))].prob += p.prob
  return bars
}

// ─── Full scenario list (small portfolios only) ──────────────────────────────

export interface Scenario {
  prob: number
  pnl: number
  /** One outcome label per group, in group order. */
  outcomes: string[]
}

export function scenarioCount(groups: OutcomeGroup[]): number {
  return groups.reduce((n, g) => n * g.outcomes.length, 1)
}

export function enumerateScenarios(groups: OutcomeGroup[], limit = 256): Scenario[] | null {
  if (groups.length === 0 || scenarioCount(groups) > limit) return null
  let acc: Scenario[] = [{ prob: 1, pnl: 0, outcomes: [] }]
  for (const g of groups) {
    acc = acc.flatMap((s) =>
      g.outcomes.map((o) => ({ prob: s.prob * o.prob, pnl: s.pnl + o.pnl, outcomes: [...s.outcomes, o.label] }))
    )
  }
  return acc.sort((a, b) => b.pnl - a.pnl)
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function clamp01(x: number) {
  return Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0))
}

/** "Will Gavin Newsom win the 2028 Democratic…?" → "Gavin Newsom" where possible. */
export function shortName(question: string): string {
  const m = question.match(/^Will (.+?) (?:win|be|become|reach|dip|hit|get|finish)\b/i)
  const s = (m ? m[1] : question).replace(/\?$/, '')
  return s.length > 28 ? s.slice(0, 27) + '…' : s
}
