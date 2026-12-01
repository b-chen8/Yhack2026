import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ComposedChart,
  LineChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import { Shield, Info, Plus, Trash2, RefreshCw, Target } from 'lucide-react'
import { fetchHedgeEvents, fetchSpot } from '../lib/api'
import { formatCurrency } from '../lib/calculations'
import {
  hedgeCurve,
  hedgePnlAt,
  impliedVol,
  sharesToCover,
  touchProbability,
  yearsUntil,
  type CryptoPosition,
  type HedgeLegInput,
  type HedgePoint,
  type Side,
} from '../lib/barrier'
import type { BarrierEvent, BarrierMarket } from '../types'

type CryptoAsset = 'BTC' | 'ETH' | 'SOL'

const ASSETS: Record<CryptoAsset, string> = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }
const DEFAULT_VOL = 0.6
const MIN_DEFAULT_HORIZON_YEARS = 2 / 365 // prefer events with at least 2 days left

interface LegState {
  marketId: string
  side: Side
  shares: number
}

// ─── Small helpers ───────────────────────────────────────────────────────────

const fmtStrike = (v: number) =>
  `$${v.toLocaleString('en-US', { maximumFractionDigits: v < 100 ? 2 : 0 })}`

const fmtAxis = (v: number) => {
  const a = Math.abs(v)
  const body = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}K` : a.toFixed(a < 10 && a > 0 ? 2 : 0)
  return `${v < 0 ? '-' : ''}$${body}`
}

const fmtCompact = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${v.toFixed(2)}`)

const fmtCents =(p: number | null | undefined) =>
  p === null || p === undefined ? '—' : `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}¢`

const signed = (v: number) => `${v >= 0 ? '+' : ''}${formatCurrency(v)}`

function timeLeft(endDate: string) {
  const ms = new Date(endDate).getTime() - Date.now()
  const h = ms / 3_600_000
  if (h < 48) return `${Math.max(0, Math.round(h))}h left`
  return `${Math.round(h / 24)}d left`
}

/** Price paid per share: buy YES at the ask, buy NO at 1 − YES bid. */
function costOf(m: BarrierMarket, side: Side): number | null {
  if (side === 'YES') return m.bestAsk ?? m.yesPrice
  const bid = m.bestBid ?? m.yesPrice
  return bid === null ? null : 1 - bid
}

function median(xs: number[]) {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

// ─── Chart tooltip ───────────────────────────────────────────────────────────

function PayoffTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: HedgePoint }> }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const ranged = Math.abs(d.hedgedHigh - d.hedgedLow) > 0.005
  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs space-y-1">
      <p className="text-slate-400 font-medium mb-1">Price at expiry: {fmtStrike(d.price)}</p>
      <Row label="Unhedged" value={d.unhedged} color="#3b82f6" />
      <Row label="Hedged (expected)" value={d.hedged} color="#f59e0b" />
      {ranged && (
        <p className="text-slate-500 pt-1 border-t border-[#2e2e4e]">
          Hedged range: {signed(d.hedgedLow)} to {signed(d.hedgedHigh)}
          <br />
          <span className="text-slate-600">depends on whether barriers were touched on the way</span>
        </p>
      )}
    </div>
  )
}

function Row({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span style={{ color }}>{label}</span>
      <span className="font-mono" style={{ color }}>{signed(value)}</span>
    </div>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function HedgeTool() {
  const [asset, setAsset] = useState<CryptoAsset>('BTC')
  const [direction, setDirection] = useState<'long' | 'short'>('long')
  const [sizeUsd, setSizeUsd] = useState(10000)
  const [entryInput, setEntryInput] = useState<number | null>(null) // null = follow live spot
  const [eventId, setEventId] = useState<string | null>(null)
  const [legs, setLegs] = useState<LegState[]>([])
  const [volMode, setVolMode] = useState<'market' | 'custom'>('market')
  const [customVolPct, setCustomVolPct] = useState(60)

  const spotQ = useQuery({
    queryKey: ['spot', asset],
    queryFn: () => fetchSpot(asset),
    refetchInterval: 15_000,
  })
  const eventsQ = useQuery({
    queryKey: ['hedgeEvents', asset],
    queryFn: () => fetchHedgeEvents(asset),
    refetchInterval: 30_000,
  })

  const spot = spotQ.data?.price ?? null
  const events = eventsQ.data ?? []
  const event: BarrierEvent | undefined =
    events.find((e) => e.id === eventId) ??
    events.find((e) => yearsUntil(e.endDate) >= MIN_DEFAULT_HORIZON_YEARS) ??
    events[0]
  const years = event ? yearsUntil(event.endDate) : 0
  const entry = entryInput ?? spot ?? 0

  // Implied vol for every barrier in the ladder
  const ladder = useMemo(() => {
    if (!event || !spot) return []
    return event.legs.map((m) => ({
      market: m,
      iv: m.yesPrice !== null ? impliedVol(m.direction, m.yesPrice, spot, m.strike, years) : null,
      distance: m.strike / spot - 1,
    }))
  }, [event, spot, years])

  // Reference vol: the user's view, or the median implied vol of barriers within ±15% of spot
  const marketVol = useMemo(() => {
    const near = ladder.filter((r) => r.iv !== null && Math.abs(r.distance) <= 0.15).map((r) => r.iv as number)
    const all = ladder.filter((r) => r.iv !== null).map((r) => r.iv as number)
    return median(near.length ? near : all) ?? DEFAULT_VOL
  }, [ladder])
  const refVol = volMode === 'custom' ? customVolPct / 100 : marketVol

  const position: CryptoPosition = { direction, sizeUsd, entry }

  // Resolve leg state against current market data
  const legInputs = useMemo(() => {
    const out: Array<HedgeLegInput & { market: BarrierMarket; iv: number | null }> = []
    for (const l of legs) {
      const row = ladder.find((r) => r.market.marketId === l.marketId)
      if (!row) continue
      const cost = costOf(row.market, l.side)
      if (cost === null) continue
      out.push({
        id: `${l.marketId}:${l.side}`,
        direction: row.market.direction,
        strike: row.market.strike,
        side: l.side,
        shares: l.shares,
        cost,
        sigma: volMode === 'custom' ? refVol : row.iv ?? refVol,
        market: row.market,
        iv: row.iv,
      })
    }
    return out
  }, [legs, ladder, volMode, refVol])
  const droppedLegs = legs.length - legInputs.length

  // Suggest a starting hedge whenever the asset, horizon or direction changes:
  // the nearest protective barrier, sized so the position breaks even if the price ends there.
  const suggestedFor = useRef<string>('')
  useEffect(() => {
    if (!event || !spot || ladder.length === 0) return
    const key = `${asset}:${event.id}:${direction}`
    if (suggestedFor.current === key) return
    suggestedFor.current = key
    const protective = ladder
      .filter((r) => (direction === 'long' ? r.market.direction === 'down' : r.market.direction === 'up'))
      .filter((r) => r.iv !== null)
      .sort((a, b) => Math.abs(a.distance) - Math.abs(b.distance))[0]
    if (!protective) {
      setLegs([])
      return
    }
    const cost = costOf(protective.market, 'YES') ?? 0
    const leg: HedgeLegInput = {
      id: 'suggest',
      direction: protective.market.direction,
      strike: protective.market.strike,
      side: 'YES',
      shares: 0,
      cost,
      sigma: protective.iv ?? DEFAULT_VOL,
    }
    const shares = sharesToCover({ direction, sizeUsd, entry: entry || spot }, leg, [], spot, years)
    setLegs([{ marketId: protective.market.marketId, side: 'YES', shares: Math.max(1, shares) }])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset, event?.id, direction, spot !== null, ladder.length])

  // Chart range: ±3σ of the expiry distribution, widened to include barriers and entry
  const { priceMin, priceMax } = useMemo(() => {
    if (!spot) return { priceMin: 0, priceMax: 1 }
    const width = Math.max(0.1, 3 * refVol * Math.sqrt(Math.max(years, 1 / 365)))
    let lo = spot * Math.exp(-width)
    let hi = spot * Math.exp(width)
    for (const p of [entry, ...legInputs.map((l) => l.strike)]) {
      if (p > 0) {
        lo = Math.min(lo, p * 0.95)
        hi = Math.max(hi, p * 1.05)
      }
    }
    return { priceMin: Math.max(0, lo), priceMax: hi }
  }, [spot, refVol, years, entry, legInputs])

  const curve = useMemo(
    () => (spot ? hedgeCurve(position, legInputs, spot, years, priceMin, priceMax, 200) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spot, legInputs, years, priceMin, priceMax, direction, sizeUsd, entry]
  )

  // ─── Stats ───
  const premium = legInputs.reduce((s, l) => s + l.shares * l.cost, 0)
  const protective = legInputs.filter((l) =>
    direction === 'long' ? l.direction === 'down' && l.side === 'YES' : l.direction === 'up' && l.side === 'YES'
  )
  const stressPrice = protective.length
    ? direction === 'long'
      ? Math.min(...protective.map((l) => l.strike))
      : Math.max(...protective.map((l) => l.strike))
    : spot
      ? spot * (direction === 'long' ? 0.8 : 1.2)
      : 0
  const stress = spot ? hedgePnlAt(position, legInputs, spot, years, stressPrice) : null
  // Edge: model value of the legs minus what they cost. Each leg is valued at its own
  // sigma: its implied vol in market mode (value = mid, so edge = spread paid), or
  // the user's vol in "my view" mode.
  const edge = spot
    ? legInputs.reduce((s, l) => {
        const p = touchProbability(l.direction, spot, l.strike, l.sigma, years)
        return s + l.shares * ((l.side === 'YES' ? p : 1 - p) - l.cost)
      }, 0)
    : 0
  const breakevens: number[] = []
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]
    const b = curve[i]
    if ((a.hedged < 0) !== (b.hedged < 0)) {
      const x = a.price + ((0 - a.hedged) / (b.hedged - a.hedged)) * (b.price - a.price)
      // A leg sized to "cover" makes the curve graze zero at its barrier: count that as one breakeven
      const last = breakevens[breakevens.length - 1]
      if (last === undefined || Math.abs(x / last - 1) > 0.01) breakevens.push(x)
    }
  }

  // ─── Actions ───
  function chooseAsset(a: CryptoAsset) {
    if (a === asset) return
    setAsset(a)
    setEntryInput(null)
    setEventId(null)
    setLegs([])
  }

  function addLeg(m: BarrierMarket, side: Side) {
    setLegs((prev) => {
      if (prev.some((l) => l.marketId === m.marketId && l.side === side)) return prev
      return [...prev, { marketId: m.marketId, side, shares: 100 }]
    })
  }

  function updateShares(marketId: string, side: Side, shares: number) {
    setLegs((prev) => prev.map((l) => (l.marketId === marketId && l.side === side ? { ...l, shares } : l)))
  }

  function removeLeg(marketId: string, side: Side) {
    setLegs((prev) => prev.filter((l) => !(l.marketId === marketId && l.side === side)))
  }

  function coverLeg(leg: (typeof legInputs)[number]) {
    if (!spot) return
    const others = legInputs.filter((l) => l.id !== leg.id)
    const shares = sharesToCover(position, leg, others, spot, years)
    updateShares(leg.market.marketId, leg.side, Math.max(1, shares))
  }

  const smile = ladder
    .filter((r) => r.iv !== null)
    .map((r) => ({ strike: r.market.strike, iv: Math.round((r.iv as number) * 1000) / 10, dir: r.market.direction }))
    .sort((a, b) => a.strike - b.strike)

  // ─── Render ───
  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Hedge Tool</h1>
          <p className="text-slate-500 text-sm mt-1">
            Hedge a crypto position with Polymarket price-barrier markets, priced like one-touch options
          </p>
        </div>
        <button
          onClick={() => {
            spotQ.refetch()
            eventsQ.refetch()
          }}
          className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-300"
        >
          <RefreshCw size={13} className={spotQ.isFetching || eventsQ.isFetching ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-[360px_1fr] gap-6">
        {/* ─── Left Panel ─── */}
        <div className="space-y-4">
          {/* Crypto position */}
          <Card title="Crypto Position" dot="bg-blue-500">
            <div className="flex gap-2 mb-4">
              {(Object.keys(ASSETS) as CryptoAsset[]).map((a) => (
                <button
                  key={a}
                  onClick={() => chooseAsset(a)}
                  className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${
                    asset === a
                      ? 'bg-blue-600/30 text-blue-400 border border-blue-600/40'
                      : 'bg-[#09090f] text-slate-500 border border-[#1e1e2e] hover:text-slate-300'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>

            <div className="flex items-baseline justify-between mb-4">
              <span className="text-xs text-slate-500">{ASSETS[asset]} spot</span>
              <span className="font-mono text-white">
                {spot ? fmtStrike(spot) : spotQ.isError ? 'unavailable' : '…'}
              </span>
            </div>

            <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e] mb-4">
              {(['long', 'short'] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setDirection(d)}
                  className={`flex-1 py-2 text-sm font-semibold capitalize transition-all ${
                    direction === d
                      ? d === 'long'
                        ? 'bg-green-600/25 text-green-400'
                        : 'bg-red-600/25 text-red-400'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <Field label="Position size (USD)">
              <NumberInput value={sizeUsd} onChange={setSizeUsd} prefix="$" />
            </Field>

            <Field
              label="Entry price"
              aside={
                entryInput !== null && (
                  <button onClick={() => setEntryInput(null)} className="text-[11px] text-blue-400 hover:underline">
                    use spot
                  </button>
                )
              }
            >
              <NumberInput
                value={Math.round(entry * 100) / 100}
                onChange={(v) => setEntryInput(v)}
                prefix="$"
              />
            </Field>
          </Card>

          {/* Horizon */}
          <Card title="Hedge Horizon" dot="bg-violet-500">
            {eventsQ.isLoading && <p className="text-xs text-slate-500">Loading Polymarket barrier markets…</p>}
            {eventsQ.isError && <p className="text-xs text-red-400">Couldn't load Polymarket markets.</p>}
            {!eventsQ.isLoading && events.length === 0 && !eventsQ.isError && (
              <p className="text-xs text-slate-500">No open price-barrier markets for {ASSETS[asset]} right now.</p>
            )}
            <div className="space-y-1.5">
              {events.map((e) => (
                <button
                  key={e.id}
                  onClick={() => {
                    setEventId(e.id)
                    setLegs([])
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-all ${
                    event?.id === e.id
                      ? 'border-violet-600/50 bg-violet-600/10 text-violet-300'
                      : 'border-[#1e1e2e] bg-[#09090f] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="truncate">{e.title.replace(/^What price will \w+ hit\s*/i, '').replace(/\?$/, '') || e.title}</span>
                    <span className="text-slate-500 flex-shrink-0">{timeLeft(e.endDate)}</span>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {/* Legs */}
          <Card title={`Hedge Legs (${legInputs.length})`} dot="bg-amber-500">
            {legInputs.length === 0 && (
              <p className="text-xs text-slate-500">Add barriers from the ladder on the right.</p>
            )}
            {droppedLegs > 0 && (
              <p className="text-[11px] text-amber-400 mb-2">
                {droppedLegs} leg{droppedLegs > 1 ? 's' : ''} no longer tradable (barrier touched or market closed).
              </p>
            )}
            <div className="space-y-2">
              {legInputs.map((l) => (
                <div key={l.id} className="bg-[#09090f] border border-[#1e1e2e] rounded-lg p-3" title={l.market.question}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-slate-200">
                      {l.direction === 'down' ? '↓' : '↑'} {fmtStrike(l.strike)}{' '}
                      <span className={l.side === 'YES' ? 'text-green-400' : 'text-red-400'}>{l.side}</span>
                    </span>
                    <button onClick={() => removeLeg(l.market.marketId, l.side)} className="text-slate-600 hover:text-red-400">
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <NumberInput
                      value={l.shares}
                      onChange={(v) => updateShares(l.market.marketId, l.side, Math.round(v))}
                      small
                    />
                    <span className="text-[11px] text-slate-500 whitespace-nowrap">
                      sh @ {fmtCents(l.cost)} = {formatCurrency(l.shares * l.cost)}
                    </span>
                    <button
                      onClick={() => coverLeg(l)}
                      title="Size so the whole position breaks even if the price ends at this barrier"
                      className="ml-auto flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300 whitespace-nowrap"
                    >
                      <Target size={11} /> cover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Vol */}
          <Card title="Volatility" dot="bg-slate-500">
            <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e] mb-3">
              <button
                onClick={() => setVolMode('market')}
                className={`flex-1 py-1.5 text-xs font-semibold ${volMode === 'market' ? 'bg-white/10 text-white' : 'text-slate-500 hover:text-slate-300'}`}
              >
                Market-implied
              </button>
              <button
                onClick={() => setVolMode('custom')}
                className={`flex-1 py-1.5 text-xs font-semibold ${volMode === 'custom' ? 'bg-white/10 text-white' : 'text-slate-500 hover:text-slate-300'}`}
              >
                My view
              </button>
            </div>
            {volMode === 'custom' ? (
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={10}
                  max={200}
                  value={customVolPct}
                  onChange={(e) => setCustomVolPct(parseInt(e.target.value, 10))}
                  className="flex-1"
                />
                <span className="font-mono text-sm text-white w-12 text-right">{customVolPct}%</span>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Each barrier uses its own implied vol. Near-the-money median:{' '}
                <span className="text-white font-mono">{(marketVol * 100).toFixed(0)}%</span>
              </p>
            )}
            <p className="text-[11px] text-slate-600 mt-2">
              {volMode === 'custom'
                ? 'Edge compares each leg’s value at your vol with its price.'
                : 'Switch to “My view” to price the legs at your own vol and see the edge.'}
            </p>
          </Card>
        </div>

        {/* ─── Right Panel ─── */}
        <div className="space-y-4 min-w-0">
          <div className="grid grid-cols-4 gap-3">
            <Stat
              label="Hedge cost"
              value={formatCurrency(premium)}
              sub={sizeUsd > 0 ? `${((premium / sizeUsd) * 100).toFixed(2)}% of position` : undefined}
              tone="violet"
            />
            <Stat
              label={`If it ends at ${stressPrice ? fmtStrike(stressPrice) : '—'}`}
              value={stress ? signed(stress.hedged) : '—'}
              sub={stress ? `unhedged ${signed(stress.unhedged)}` : undefined}
              tone={stress && stress.hedged >= 0 ? 'green' : 'red'}
            />
            <Stat
              label={volMode === 'custom' ? `Edge @ ${customVolPct}% vol` : 'Edge vs market mid'}
              value={signed(edge)}
              sub={volMode === 'market' ? 'bid/ask spread paid' : 'model value − cost'}
              tone={edge >= 0 ? 'green' : 'red'}
            />
            <Stat
              label="Hedged breakeven"
              value={breakevens.length ? breakevens.slice(0, 3).map(fmtCompact).join(' / ') : '—'}
              sub={event ? `expiry ${new Date(event.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : undefined}
              tone="amber"
            />
          </div>

          {/* Payoff chart */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-slate-300">P&L at expiry vs {ASSETS[asset]} price</h2>
              {event && <span className="text-xs text-slate-500">{timeLeft(event.endDate)}</span>}
            </div>
            <p className="text-[11px] text-slate-600 mb-3">
              Shaded band: the hedge's payout depends on the path, not just where the price ends. The line is the
              expected value given the end price.
            </p>
            {curve.length > 0 ? (
              <ResponsiveContainer width="100%" height={340}>
                <ComposedChart data={curve} margin={{ top: 15, right: 20, left: 10, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" />
                  <XAxis
                    dataKey="price"
                    type="number"
                    domain={[priceMin, priceMax]}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickFormatter={fmtAxis}
                    label={{ value: `${ASSETS[asset]} price at expiry`, position: 'insideBottom', offset: -12, style: { fill: '#475569', fontSize: 11 } }}
                  />
                  <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={fmtAxis} />
                  <Tooltip content={<PayoffTooltip />} />
                  <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} formatter={(v) => <span style={{ color: '#94a3b8' }}>{v}</span>} />
                  <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />
                  {spot && (
                    <ReferenceLine x={spot} stroke="#3b82f6" strokeDasharray="4 4" label={{ value: 'Spot', position: 'top', style: { fill: '#3b82f6', fontSize: 10 } }} />
                  )}
                  {legInputs.map((l) => (
                    <ReferenceLine
                      key={l.id}
                      x={l.strike}
                      stroke="#7c3aed"
                      strokeDasharray="2 4"
                      label={{ value: `${l.direction === 'down' ? '↓' : '↑'}${fmtAxis(l.strike)}`, position: 'insideTopRight', style: { fill: '#a78bfa', fontSize: 10 } }}
                    />
                  ))}
                  <Area
                    dataKey={(d: HedgePoint) => [d.hedgedLow, d.hedgedHigh]}
                    name="Hedged range"
                    fill="#f59e0b"
                    fillOpacity={0.1}
                    stroke="none"
                    isAnimationActive={false}
                    activeDot={false}
                  />
                  <Line dataKey="unhedged" name="Unhedged" stroke="#3b82f6" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
                  <Line dataKey="hedged" name="Hedged (expected)" stroke="#f59e0b" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[340px] flex items-center justify-center text-slate-600 text-sm">
                {spotQ.isError ? 'Spot price unavailable' : 'Loading…'}
              </div>
            )}
          </div>

          {/* Barrier ladder */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Barrier Ladder{event ? ` · ${event.title}` : ''}
              </h3>
              <span className="text-[11px] text-slate-600">YES pays $1 if the price touches the level before expiry</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-[#1e1e2e]">
                    <th className="text-left pb-2 font-medium">Barrier</th>
                    <th className="text-right pb-2 font-medium">vs spot</th>
                    <th className="text-right pb-2 font-medium">YES bid / ask</th>
                    <th className="text-right pb-2 font-medium">Implied vol</th>
                    <th className="text-right pb-2 font-medium">Fair @ {(refVol * 100).toFixed(0)}%</th>
                    <th className="text-right pb-2 font-medium">Add</th>
                  </tr>
                </thead>
                <tbody>
                  {ladder.map(({ market: m, iv, distance }) => {
                    const fair = spot ? touchProbability(m.direction, spot, m.strike, refVol, years) : null
                    const protects = direction === 'long' ? m.direction === 'down' : m.direction === 'up'
                    const inUse = legs.some((l) => l.marketId === m.marketId)
                    return (
                      <tr key={m.marketId} className={`border-b border-[#1e1e2e] last:border-0 ${inUse ? 'bg-violet-600/5' : ''}`} title={m.question}>
                        <td className="py-1.5 font-mono text-slate-300">
                          {m.direction === 'down' ? '↓' : '↑'} {fmtStrike(m.strike)}
                          {protects && <span className="ml-2 text-[10px] text-violet-400 font-sans">protects</span>}
                        </td>
                        <td className="py-1.5 text-right font-mono text-slate-500">
                          {distance >= 0 ? '+' : ''}{(distance * 100).toFixed(1)}%
                        </td>
                        <td className="py-1.5 text-right font-mono text-slate-300">
                          {fmtCents(m.bestBid)} / {fmtCents(m.bestAsk)}
                        </td>
                        <td className="py-1.5 text-right font-mono text-slate-300">{iv !== null ? `${(iv * 100).toFixed(0)}%` : '—'}</td>
                        <td className="py-1.5 text-right font-mono text-slate-400">{fmtCents(fair)}</td>
                        <td className="py-1.5 text-right whitespace-nowrap">
                          {(['YES', 'NO'] as const).map((side) => (
                            <button
                              key={side}
                              onClick={() => addLeg(m, side)}
                              disabled={costOf(m, side) === null}
                              className={`ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold disabled:opacity-30 ${
                                side === 'YES' ? 'bg-green-500/10 text-green-400 hover:bg-green-500/20' : 'bg-red-500/10 text-red-400 hover:bg-red-500/20'
                              }`}
                            >
                              <Plus size={9} />
                              {side}
                            </button>
                          ))}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Vol smile + notes */}
          <div className="grid grid-cols-[1fr_300px] gap-4">
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Implied vol by barrier</h3>
              {smile.length > 1 ? (
                <ResponsiveContainer width="100%" height={160}>
                  <LineChart data={smile} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" />
                    <XAxis dataKey="strike" type="number" domain={['dataMin', 'dataMax']} scale="log" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={fmtAxis} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v) => `${v}%`} width={40} />
                    <Tooltip
                      contentStyle={{ background: '#1a1a2e', border: '1px solid #2e2e4e', fontSize: 12 }}
                      labelFormatter={(v) => fmtStrike(Number(v))}
                      formatter={(v) => [`${v}%`, 'Implied vol']}
                    />
                    {spot && <ReferenceLine x={spot} stroke="#3b82f6" strokeDasharray="4 4" />}
                    <Line dataKey="iv" stroke="#a78bfa" strokeWidth={2} dot={{ r: 2.5, fill: '#a78bfa' }} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-xs text-slate-600">Not enough priced barriers.</p>
              )}
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 text-[11px] text-slate-500 space-y-2">
              <div className="flex items-center gap-2 text-slate-400">
                <Info size={13} /> Model
              </div>
              <p>
                Driftless lognormal price with continuous monitoring. Implied vol is the vol at which a barrier's touch
                probability equals its YES mid price.
              </p>
              <p>
                Costs use executable prices: YES at the ask, NO at 1 − bid. These markets resolve on Binance
                1-minute candle lows/highs (USDT pair), so brief wicks count; spot here is Coinbase USD. Read each
                market's rules before trading.
              </p>
              <div className="flex items-start gap-2 text-violet-400/80">
                <Shield size={12} className="mt-0.5 flex-shrink-0" />
                <span>A one-touch hedge pays once and stops: below the barrier the position loses again.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Layout bits ─────────────────────────────────────────────────────────────

function Card({ title, dot, children }: { title: string; dot: string; children: ReactNode }) {
  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
      <h2 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
        <div className={`w-2 h-2 rounded-full ${dot}`} />
        {title}
      </h2>
      {children}
    </div>
  )
}

function Field({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-4 last:mb-0">
      <div className="flex items-center justify-between mb-2">
        <label className="text-xs text-slate-500">{label}</label>
        {aside}
      </div>
      {children}
    </div>
  )
}

function NumberInput({
  value,
  onChange,
  prefix,
  small,
}: {
  value: number
  onChange: (v: number) => void
  prefix?: string
  small?: boolean
}) {
  // Keep the raw text while typing so values like "0." or "" don't snap back
  const [text, setText] = useState(String(value))
  useEffect(() => {
    if (parseFloat(text) !== value) setText(String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <div className="flex items-center gap-2 flex-1">
      {prefix && <span className="text-slate-500 text-sm">{prefix}</span>}
      <input
        type="number"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const v = parseFloat(e.target.value)
          if (!isNaN(v) && v > 0) onChange(v)
        }}
        className={`w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg text-white font-mono focus:outline-none focus:border-blue-600/50 ${
          small ? 'px-2 py-1 text-xs' : 'px-3 py-2.5 text-sm'
        }`}
      />
    </div>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: 'green' | 'red' | 'violet' | 'amber' }) {
  const color = { green: 'text-green-400', red: 'text-red-400', violet: 'text-violet-400', amber: 'text-amber-400' }[tone]
  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 min-w-0">
      <p className="text-xs text-slate-500 mb-1 truncate">{label}</p>
      <p className={`text-lg font-mono font-bold truncate ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-slate-600 mt-0.5 truncate">{sub}</p>}
    </div>
  )
}
