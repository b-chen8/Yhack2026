import { useState, useMemo } from 'react'
import {
  ComposedChart,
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
import { LineChart as LineChartIcon } from 'lucide-react'
import { formatCurrency } from '../lib/calculations'

type Side = 'YES' | 'NO'
type ChartMode = 'time' | 'paths'

interface ScenarioPoint {
  date: string
  daysRemaining: number
  bearPnl: number
  basePnl: number
  bullPnl: number
  currentProbPnl: number
}

function generateScenarios(
  shares: number,
  entryPrice: number,
  side: Side,
  currentProb: number,
  resolutionDate: string
): ScenarioPoint[] {
  const now = new Date()
  const end = new Date(resolutionDate)
  const totalMs = end.getTime() - now.getTime()
  if (totalMs <= 0) return []

  const totalDays = Math.max(1, Math.round(totalMs / 86400000))
  const steps = Math.min(totalDays, 20)
  const result: ScenarioPoint[] = []

  for (let i = 0; i <= steps; i++) {
    const fraction = i / steps
    const daysRemaining = Math.round(totalDays * (1 - fraction))
    const date = new Date(now.getTime() + fraction * totalMs)
      .toISOString()
      .split('T')[0]

    const bearProb = currentProb * (1 - fraction) + 0.05 * fraction
    const baseProbVal = currentProb
    const bullProb = currentProb * (1 - fraction) + 0.95 * fraction

    const calcPnl = (prob: number) => {
      if (side === 'YES') return shares * (prob - entryPrice)
      return shares * ((1 - prob) - (1 - entryPrice))
    }

    result.push({
      date,
      daysRemaining,
      bearPnl: Math.round(calcPnl(bearProb) * 100) / 100,
      basePnl: Math.round(calcPnl(baseProbVal) * 100) / 100,
      bullPnl: Math.round(calcPnl(bullProb) * 100) / 100,
      currentProbPnl: Math.round(calcPnl(currentProb) * 100) / 100,
    })
  }

  return result
}

interface ScenarioTooltipProps {
  active?: boolean
  payload?: Array<{ value: number; name: string; color: string }>
  label?: string
}

function ScenarioTooltip({ active, payload, label }: ScenarioTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs">
      <p className="text-slate-400 mb-2 font-medium">{label}</p>
      {payload.map((entry, i) => (
        <div key={i} className="flex justify-between gap-4 mb-1 last:mb-0">
          <span style={{ color: entry.color }}>{entry.name}</span>
          <span
            className="font-mono font-bold"
            style={{ color: entry.color }}
          >
            {entry.value >= 0 ? '+' : ''}{formatCurrency(entry.value)}
          </span>
        </div>
      ))}
    </div>
  )
}

export default function ScenarioAnalysis() {
  const [side, setSide] = useState<Side>('YES')
  const [entryPricePct, setEntryPricePct] = useState(55)
  const [positionSize, setPositionSize] = useState(200)
  const [currentProbPct, setCurrentProbPct] = useState(55)
  const [resolutionDate, setResolutionDate] = useState(() => {
    const d = new Date()
    d.setMonth(d.getMonth() + 3)
    return d.toISOString().split('T')[0]
  })
  const [chartMode, setChartMode] = useState<ChartMode>('paths')
  const [marketQuestion, setMarketQuestion] = useState('')

  const entryPrice = entryPricePct / 100
  const currentProb = currentProbPct / 100
  const costPerShare = side === 'YES' ? entryPrice : (1 - entryPrice)
  const shares = costPerShare > 0 ? positionSize / costPerShare : 0

  const scenarios = useMemo(
    () => generateScenarios(shares, entryPrice, side, currentProb, resolutionDate),
    [shares, entryPrice, side, currentProb, resolutionDate]
  )

  // Current P&L at today's probability
  const currentPnl = useMemo(() => {
    if (side === 'YES') return shares * (currentProb - entryPrice)
    return shares * ((1 - currentProb) - (1 - entryPrice))
  }, [shares, entryPrice, side, currentProb])

  const maxProfit = side === 'YES'
    ? shares * (1 - entryPrice)
    : shares * entryPrice
  const maxLoss = side === 'YES'
    ? -shares * entryPrice
    : -shares * (1 - entryPrice)

  const daysToResolution = Math.max(
    0,
    Math.round((new Date(resolutionDate).getTime() - Date.now()) / 86400000)
  )

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Scenario Analysis</h1>
        <p className="text-slate-500 text-sm mt-1">
          Model probability paths and time-decay effects on your position
        </p>
      </div>

      <div className="grid grid-cols-[340px_1fr] gap-6">
        {/* ─── Left Panel ─── */}
        <div className="space-y-4">
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-300 mb-4">Position Setup</h2>

            {/* Market */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Market Question</label>
              <input
                type="text"
                value={marketQuestion}
                onChange={(e) => setMarketQuestion(e.target.value)}
                placeholder="What is this position about?"
                className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-700 focus:outline-none focus:border-violet-600/50"
              />
            </div>

            {/* Side */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Direction</label>
              <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e]">
                <button
                  onClick={() => setSide('YES')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    side === 'YES'
                      ? 'bg-green-600/30 text-green-400'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  YES
                </button>
                <button
                  onClick={() => setSide('NO')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    side === 'NO'
                      ? 'bg-red-600/30 text-red-400'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  NO
                </button>
              </div>
            </div>

            {/* Entry Price */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs text-slate-500">Entry Price</label>
                <span className="text-sm font-mono text-white">{entryPricePct}%</span>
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
            </div>

            {/* Current Probability */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs text-slate-500">Current Market Probability</label>
                <span className="text-sm font-mono text-white">{currentProbPct}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={99}
                value={currentProbPct}
                onChange={(e) => setCurrentProbPct(parseInt(e.target.value))}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, #3b82f6 ${currentProbPct}%, #1e1e2e ${currentProbPct}%)`,
                }}
              />
            </div>

            {/* Position Size */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Position Size (USD)</label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500 text-sm">$</span>
                <input
                  type="number"
                  value={positionSize}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (!isNaN(v) && v > 0) setPositionSize(v)
                  }}
                  className="flex-1 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-violet-600/50"
                />
              </div>
            </div>

            {/* Resolution Date */}
            <div>
              <label className="block text-xs text-slate-500 mb-2">Resolution Date</label>
              <input
                type="date"
                value={resolutionDate}
                onChange={(e) => setResolutionDate(e.target.value)}
                className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-violet-600/50"
              />
              <p className="text-[11px] text-slate-600 mt-1">
                {daysToResolution} days remaining
              </p>
            </div>
          </div>

          {/* Current Status */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Current Position Status
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Unrealized P&L</span>
                <span className={`font-mono font-bold ${currentPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                  {currentPnl >= 0 ? '+' : ''}{formatCurrency(currentPnl)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Max Profit</span>
                <span className="font-mono text-green-400">+{formatCurrency(maxProfit)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Max Loss</span>
                <span className="font-mono text-red-400">{formatCurrency(maxLoss)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Shares</span>
                <span className="font-mono text-slate-300">{shares.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ─── Right Panel ─── */}
        <div className="space-y-4">
          {/* Chart mode toggle */}
          <div className="flex gap-2">
            <button
              onClick={() => setChartMode('paths')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-all ${
                chartMode === 'paths'
                  ? 'bg-violet-600/20 text-violet-400 border border-violet-600/30'
                  : 'bg-[#111118] text-slate-400 border border-[#1e1e2e] hover:text-slate-200'
              }`}
            >
              <LineChartIcon size={14} />
              Probability Paths
            </button>
            <button
              onClick={() => setChartMode('time')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-all ${
                chartMode === 'time'
                  ? 'bg-violet-600/20 text-violet-400 border border-violet-600/30'
                  : 'bg-[#111118] text-slate-400 border border-[#1e1e2e] hover:text-slate-200'
              }`}
            >
              <LineChartIcon size={14} />
              Time Decay
            </button>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Bear Case P&L</p>
              <p className="text-lg font-mono font-bold text-red-400">
                {scenarios.length > 0
                  ? formatCurrency(scenarios[scenarios.length - 1]?.bearPnl ?? 0)
                  : '—'}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">prob → 5%</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Base Case P&L</p>
              <p className={`text-lg font-mono font-bold ${currentPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {currentPnl >= 0 ? '+' : ''}{formatCurrency(currentPnl)}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">prob stays at {currentProbPct}%</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Bull Case P&L</p>
              <p className="text-lg font-mono font-bold text-green-400">
                {scenarios.length > 0
                  ? `+${formatCurrency(scenarios[scenarios.length - 1]?.bullPnl ?? 0)}`
                  : '—'}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">prob → 95%</p>
            </div>
          </div>

          {/* Main Chart */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-300 mb-4">
              {chartMode === 'paths'
                ? `Probability Path Scenarios — ${side} Position`
                : `P&L Over Time at Current Probability (${currentProbPct}%)`}
            </h2>

            {scenarios.length === 0 ? (
              <div className="flex items-center justify-center h-64 text-slate-600">
                Set a future resolution date to generate scenarios
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={340}>
                <ComposedChart
                  data={scenarios}
                  margin={{ top: 5, right: 20, left: 10, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    label={{
                      value: 'Date',
                      position: 'insideBottom',
                      offset: -12,
                      style: { fill: '#475569', fontSize: 11 },
                    }}
                  />
                  <YAxis
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickFormatter={(v) =>
                      Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${v.toFixed(0)}`
                    }
                  />
                  <Tooltip content={<ScenarioTooltip />} />
                  <Legend
                    wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                    formatter={(value) => <span style={{ color: '#94a3b8' }}>{value}</span>}
                  />
                  <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />

                  {chartMode === 'paths' ? (
                    <>
                      {/* Bear/bull fill area */}
                      <Area
                        type="monotone"
                        dataKey="bullPnl"
                        fill="#22c55e"
                        fillOpacity={0.06}
                        stroke="none"
                        activeDot={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="bearPnl"
                        fill="#ef4444"
                        fillOpacity={0.06}
                        stroke="none"
                        activeDot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="bearPnl"
                        name="Bear (→5%)"
                        stroke="#ef4444"
                        strokeWidth={2}
                        dot={false}
                        strokeDasharray="4 3"
                      />
                      <Line
                        type="monotone"
                        dataKey="basePnl"
                        name={`Base (${currentProbPct}%)`}
                        stroke="#64748b"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="bullPnl"
                        name="Bull (→95%)"
                        stroke="#22c55e"
                        strokeWidth={2}
                        dot={false}
                        strokeDasharray="4 3"
                      />
                      <Line
                        type="monotone"
                        dataKey="currentProbPnl"
                        name="Hold at entry"
                        stroke="#7c3aed"
                        strokeWidth={2.5}
                        dot={false}
                      />
                    </>
                  ) : (
                    <Line
                      type="monotone"
                      dataKey="currentProbPnl"
                      name={`P&L at ${currentProbPct}%`}
                      stroke="#7c3aed"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#7c3aed' }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Scenario table */}
          {scenarios.length > 0 && (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                Scenario Breakdown
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-[#1e1e2e]">
                      <th className="text-left pb-2 font-medium">Date</th>
                      <th className="text-right pb-2 font-medium">Days Left</th>
                      <th className="text-right pb-2 font-medium text-red-400">Bear</th>
                      <th className="text-right pb-2 font-medium text-slate-400">Base</th>
                      <th className="text-right pb-2 font-medium text-green-400">Bull</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios
                      .filter((_, i) => i % Math.ceil(scenarios.length / 8) === 0 || i === scenarios.length - 1)
                      .map((s, i) => (
                        <tr key={i} className="border-b border-[#1e1e2e] last:border-0">
                          <td className="py-1.5 text-slate-400">{s.date}</td>
                          <td className="py-1.5 text-right text-slate-500 font-mono">{s.daysRemaining}d</td>
                          <td className={`py-1.5 text-right font-mono ${s.bearPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {s.bearPnl >= 0 ? '+' : ''}{formatCurrency(s.bearPnl)}
                          </td>
                          <td className={`py-1.5 text-right font-mono ${s.basePnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {s.basePnl >= 0 ? '+' : ''}{formatCurrency(s.basePnl)}
                          </td>
                          <td className={`py-1.5 text-right font-mono ${s.bullPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {s.bullPnl >= 0 ? '+' : ''}{formatCurrency(s.bullPnl)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
