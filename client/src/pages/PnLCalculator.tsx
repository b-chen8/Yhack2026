import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from 'recharts'
import { TrendingUp, TrendingDown, Info } from 'lucide-react'
import { generatePayoffCurve, calculatePositionStats, formatCurrency } from '../lib/calculations'

type Side = 'YES' | 'NO'

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ value: number; name: string; color: string }>
  label?: number
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const pnl = payload.find((p) => p.name === 'pnl')?.value ?? 0
  const ret = payload.find((p) => p.name === 'percentReturn')?.value ?? 0
  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs">
      <p className="text-slate-400 mb-2 font-medium">Probability: {label}%</p>
      <div className="space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">P&L</span>
          <span className={`font-mono font-bold ${pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
            {formatCurrency(pnl)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Return</span>
          <span className={`font-mono ${ret >= 0 ? 'text-green-400' : 'text-red-400'}`}>
            {ret >= 0 ? '+' : ''}{ret.toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  )
}

export default function PnLCalculator() {
  const [searchParams] = useSearchParams()

  const [marketQuestion, setMarketQuestion] = useState(
    searchParams.get('market') || ''
  )
  const [side, setSide] = useState<Side>('YES')
  const [entryPricePct, setEntryPricePct] = useState(() => {
    const p = searchParams.get('price')
    return p ? Math.round(parseFloat(p) * 100) : 65
  })
  const [positionSizeUsd, setPositionSizeUsd] = useState(100)

  // Keep entry price in sync if URL param changes
  useEffect(() => {
    const p = searchParams.get('price')
    if (p) setEntryPricePct(Math.round(parseFloat(p) * 100))
    const m = searchParams.get('market')
    if (m) setMarketQuestion(m)
  }, [searchParams])

  const entryPrice = entryPricePct / 100

  // Shares auto-calculated from position size
  const costPerShare = side === 'YES' ? entryPrice : (1 - entryPrice)
  const shares = costPerShare > 0 ? positionSizeUsd / costPerShare : 0

  // Live payoff curve (101 data points)
  const curve = useMemo(
    () => generatePayoffCurve(shares, entryPrice, side),
    [shares, entryPrice, side]
  )

  const stats = useMemo(
    () => calculatePositionStats(shares, entryPrice, side),
    [shares, entryPrice, side]
  )

  const breakevenPct = Math.round(stats.breakeven * 100)

  // Split curve into positive/negative for shaded areas
  const chartData = curve.map((point) => ({
    ...point,
    pnlPositive: point.pnl >= 0 ? point.pnl : 0,
    pnlNegative: point.pnl < 0 ? point.pnl : 0,
  }))

  const yDomain = useMemo(() => {
    const vals = curve.map((p) => p.pnl)
    const min = Math.min(...vals)
    const max = Math.max(...vals)
    const pad = Math.max(Math.abs(min), Math.abs(max)) * 0.1
    return [min - pad, max + pad]
  }, [curve])

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">P&L Calculator</h1>
        <p className="text-slate-500 text-sm mt-1">
          Model payoff curves and risk/reward for prediction market positions
        </p>
      </div>

      <div className="grid grid-cols-[340px_1fr] gap-6">
        {/* ─── Left Panel: Position Builder ─── */}
        <div className="space-y-4">
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-300 mb-4">Position Builder</h2>

            {/* Market Question */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Market Question</label>
              <textarea
                value={marketQuestion}
                onChange={(e) => setMarketQuestion(e.target.value)}
                placeholder="e.g. Will Bitcoin exceed $100K by end of 2025?"
                rows={3}
                className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-700 focus:outline-none focus:border-violet-600/50 resize-none transition-colors"
              />
            </div>

            {/* Direction Toggle */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Direction</label>
              <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e]">
                <button
                  onClick={() => setSide('YES')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    side === 'YES'
                      ? 'bg-green-600/30 text-green-400 border-green-600/40'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  YES
                </button>
                <button
                  onClick={() => setSide('NO')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    side === 'NO'
                      ? 'bg-red-600/30 text-red-400 border-red-600/40'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  NO
                </button>
              </div>
            </div>

            {/* Entry Price Slider */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs text-slate-500">Entry Price</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={entryPricePct}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10)
                      if (!isNaN(v)) setEntryPricePct(Math.max(1, Math.min(99, v)))
                    }}
                    className="w-14 bg-[#09090f] border border-[#1e1e2e] rounded px-2 py-1 text-sm text-white font-mono text-center focus:outline-none focus:border-violet-600/50"
                  />
                  <span className="text-xs text-slate-500">%</span>
                </div>
              </div>
              <input
                type="range"
                min={1}
                max={99}
                value={entryPricePct}
                onChange={(e) => setEntryPricePct(parseInt(e.target.value))}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, #7c3aed ${entryPricePct}%, #1e1e2e ${entryPricePct}%)`,
                }}
              />
              <div className="flex justify-between text-[10px] text-slate-700 mt-1">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

            {/* Position Size */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Position Size (USD)</label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500 text-sm">$</span>
                <input
                  type="number"
                  min={1}
                  value={positionSizeUsd}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (!isNaN(v) && v > 0) setPositionSizeUsd(v)
                  }}
                  className="flex-1 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-violet-600/50"
                />
              </div>
              <div className="flex gap-2 mt-2">
                {[50, 100, 500, 1000].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setPositionSizeUsd(amt)}
                    className={`flex-1 text-xs py-1.5 rounded-lg transition-colors ${
                      positionSizeUsd === amt
                        ? 'bg-violet-600/30 text-violet-400'
                        : 'bg-[#1e1e2e] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    ${amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Computed shares display */}
            <div className="bg-[#09090f] border border-[#1e1e2e] rounded-lg p-3">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-500">Shares purchased</span>
                <span className="font-mono text-slate-300">{shares.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-500">Cost per share</span>
                <span className="font-mono text-slate-300">${costPerShare.toFixed(4)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Total cost</span>
                <span className="font-mono text-white font-medium">{formatCurrency(stats.cost)}</span>
              </div>
            </div>
          </div>

          {/* Info box */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
            <div className="flex items-start gap-2">
              <Info size={14} className="text-violet-400 mt-0.5 flex-shrink-0" />
              <div className="text-xs text-slate-500 space-y-1">
                {side === 'YES' ? (
                  <>
                    <p>Buy YES at <span className="text-violet-400">{entryPricePct}¢</span> per share.</p>
                    <p>Profit if resolves YES: <span className="text-green-400">+{formatCurrency(stats.maxProfit)}</span></p>
                    <p>Loss if resolves NO: <span className="text-red-400">{formatCurrency(stats.maxLoss)}</span></p>
                  </>
                ) : (
                  <>
                    <p>Buy NO at <span className="text-violet-400">{100 - entryPricePct}¢</span> per share.</p>
                    <p>Profit if resolves NO: <span className="text-green-400">+{formatCurrency(stats.maxProfit)}</span></p>
                    <p>Loss if resolves YES: <span className="text-red-400">{formatCurrency(stats.maxLoss)}</span></p>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ─── Right Panel: Chart + Stats ─── */}
        <div className="space-y-4">
          {/* Stats cards */}
          <div className="grid grid-cols-4 gap-3">
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Max Profit</p>
              <p className="text-lg font-mono font-bold text-green-400">
                +{formatCurrency(stats.maxProfit)}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">at resolution</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Max Loss</p>
              <p className="text-lg font-mono font-bold text-red-400">
                {formatCurrency(stats.maxLoss)}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">at resolution</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Risk/Reward</p>
              <p className="text-lg font-mono font-bold text-white">
                {stats.riskReward === Infinity ? '∞' : stats.riskReward.toFixed(2)}x
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">profit/loss</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Break-even</p>
              <p className="text-lg font-mono font-bold text-violet-400">
                {breakevenPct}%
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">entry price</p>
            </div>
          </div>

          {/* Chart */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300">
                Payoff Curve — {side} Position
              </h2>
              <div className="flex items-center gap-4 text-xs text-slate-500">
                <span className="flex items-center gap-1">
                  <TrendingUp size={12} className="text-green-400" />
                  Profit zone
                </span>
                <span className="flex items-center gap-1">
                  <TrendingDown size={12} className="text-red-400" />
                  Loss zone
                </span>
              </div>
            </div>

            <ResponsiveContainer width="100%" height={340}>
              <ComposedChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" />
                <XAxis
                  dataKey="probability"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickFormatter={(v) => `${v}%`}
                  label={{
                    value: 'Probability at Resolution / Sale',
                    position: 'insideBottom',
                    offset: -2,
                    style: { fill: '#475569', fontSize: 11 },
                  }}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickFormatter={(v) => (Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${v.toFixed(0)}`)}
                  domain={yDomain}
                />
                <Tooltip content={<CustomTooltip />} />

                {/* Zero reference line */}
                <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />

                {/* Breakeven vertical line */}
                <ReferenceLine
                  x={breakevenPct}
                  stroke="#7c3aed"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `BE: ${breakevenPct}%`,
                    position: 'top',
                    style: { fill: '#7c3aed', fontSize: 10 },
                  }}
                />

                {/* Green shaded area above zero */}
                <Area
                  type="monotone"
                  dataKey="pnlPositive"
                  fill="#22c55e"
                  fillOpacity={0.08}
                  stroke="none"
                />

                {/* Red shaded area below zero */}
                <Area
                  type="monotone"
                  dataKey="pnlNegative"
                  fill="#ef4444"
                  fillOpacity={0.08}
                  stroke="none"
                />

                {/* Main P&L line */}
                <Line
                  type="monotone"
                  dataKey="pnl"
                  stroke={side === 'YES' ? '#22c55e' : '#ef4444'}
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 5, fill: side === 'YES' ? '#22c55e' : '#ef4444' }}
                  name="pnl"
                />

                {/* Invisible line for percent return in tooltip */}
                <Line
                  type="monotone"
                  dataKey="percentReturn"
                  stroke="transparent"
                  dot={false}
                  name="percentReturn"
                />
              </ComposedChart>
            </ResponsiveContainer>

            <p className="text-[11px] text-slate-600 mt-2 text-center">
              Hover over the chart to see exact P&L at any probability
            </p>
          </div>

          {/* Return profile table */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Scenario Returns
            </h3>
            <div className="grid grid-cols-5 gap-2">
              {[10, 25, 50, 75, 90].map((prob) => {
                const point = curve[prob]
                return (
                  <div
                    key={prob}
                    className="bg-[#09090f] border border-[#1e1e2e] rounded-lg p-3 text-center"
                  >
                    <p className="text-xs text-slate-500 mb-1">{prob}%</p>
                    <p
                      className={`text-sm font-mono font-bold ${
                        point.pnl >= 0 ? 'text-green-400' : 'text-red-400'
                      }`}
                    >
                      {point.pnl >= 0 ? '+' : ''}{formatCurrency(point.pnl)}
                    </p>
                    <p
                      className={`text-[10px] mt-0.5 ${
                        point.percentReturn >= 0 ? 'text-green-600' : 'text-red-600'
                      }`}
                    >
                      {point.percentReturn >= 0 ? '+' : ''}{point.percentReturn.toFixed(0)}%
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
