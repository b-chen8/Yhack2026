import { useState, useMemo } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  ResponsiveContainer,
} from 'recharts'
import { Plus, Trash2, Layers } from 'lucide-react'
import { formatCurrency } from '../lib/calculations'

type Side = 'YES' | 'NO'

interface PortfolioPosition {
  id: string
  marketQuestion: string
  shares: number
  entryPrice: number
  side: Side
  currentPrice: number
}

interface ScenarioResult {
  label: string
  totalPnl: number
  breakdown: Array<{ market: string; outcome: 'YES' | 'NO'; pnl: number }>
}

function generateScenarios(positions: PortfolioPosition[]): ScenarioResult[] {
  const n = positions.length
  if (n === 0) return []

  const totalScenarios = Math.pow(2, n)
  const results: ScenarioResult[] = []

  for (let mask = 0; mask < totalScenarios; mask++) {
    let totalPnl = 0
    const breakdown: ScenarioResult['breakdown'] = []
    const labelParts: string[] = []

    positions.forEach((pos, idx) => {
      const resolvesYes = (mask >> idx) & 1
      const resolutionProb = resolvesYes ? 1 : 0

      let pnl: number
      if (pos.side === 'YES') {
        pnl = pos.shares * (resolutionProb - pos.entryPrice)
      } else {
        pnl = pos.shares * ((1 - resolutionProb) - (1 - pos.entryPrice))
      }

      const outcome: 'YES' | 'NO' = resolvesYes ? 'YES' : 'NO'
      const shortName =
        pos.marketQuestion.length > 18
          ? pos.marketQuestion.slice(0, 18) + '…'
          : pos.marketQuestion || `M${idx + 1}`

      labelParts.push(`${shortName}:${outcome}`)
      totalPnl += pnl
      breakdown.push({
        market: pos.marketQuestion || `Market ${idx + 1}`,
        outcome,
        pnl: Math.round(pnl * 100) / 100,
      })
    })

    results.push({
      label: labelParts.join(' / '),
      totalPnl: Math.round(totalPnl * 100) / 100,
      breakdown,
    })
  }

  return results.sort((a, b) => b.totalPnl - a.totalPnl)
}

interface BarTooltipProps {
  active?: boolean
  payload?: Array<{ value: number; payload: ScenarioResult }>
  label?: string
}

function BarTooltip({ active, payload }: BarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const data = payload[0].payload
  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs max-w-xs">
      <div className="space-y-1 mb-2">
        {data.breakdown.map((b, i) => (
          <div key={i} className="flex justify-between gap-3">
            <span className="text-slate-400 truncate max-w-[150px]">{b.market.slice(0, 25)}</span>
            <span className={`font-mono ${b.outcome === 'YES' ? 'text-green-400' : 'text-red-400'}`}>
              → {b.outcome}
            </span>
            <span className={`font-mono ${b.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
              {b.pnl >= 0 ? '+' : ''}{formatCurrency(b.pnl)}
            </span>
          </div>
        ))}
      </div>
      <div className="border-t border-[#2e2e4e] pt-2 flex justify-between">
        <span className="text-slate-400 font-medium">Total</span>
        <span className={`font-mono font-bold ${data.totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
          {data.totalPnl >= 0 ? '+' : ''}{formatCurrency(data.totalPnl)}
        </span>
      </div>
    </div>
  )
}

const EMPTY_POSITION = (): Omit<PortfolioPosition, 'id'> => ({
  marketQuestion: '',
  shares: 100,
  entryPrice: 0.5,
  side: 'YES',
  currentPrice: 0.5,
})

export default function Portfolio() {
  const [positions, setPositions] = useState<PortfolioPosition[]>([
    { id: '1', marketQuestion: 'Market A', shares: 100, entryPrice: 0.6, side: 'YES', currentPrice: 0.65 },
    { id: '2', marketQuestion: 'Market B', shares: 80, entryPrice: 0.4, side: 'NO', currentPrice: 0.45 },
  ])

  const [newPos, setNewPos] = useState(EMPTY_POSITION())

  function addPosition() {
    if (!newPos.marketQuestion.trim()) return
    setPositions((prev) => [
      ...prev,
      { ...newPos, id: Date.now().toString() },
    ])
    setNewPos(EMPTY_POSITION())
  }

  function removePosition(id: string) {
    setPositions((prev) => prev.filter((p) => p.id !== id))
  }

  function updatePosition(id: string, field: keyof PortfolioPosition, value: string | number) {
    setPositions((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, [field]: value } : p
      )
    )
  }

  const scenarios = useMemo(() => generateScenarios(positions), [positions])

  // Summary stats
  const pnls = scenarios.map((s) => s.totalPnl)
  const bestCase = pnls.length > 0 ? Math.max(...pnls) : 0
  const worstCase = pnls.length > 0 ? Math.min(...pnls) : 0
  const avgCase = pnls.length > 0 ? pnls.reduce((a, b) => a + b, 0) / pnls.length : 0
  const positiveCount = pnls.filter((p) => p > 0).length

  // Current unrealized P&L at current prices
  const unrealizedPnl = positions.reduce((sum, pos) => {
    const currentProb = pos.currentPrice
    if (pos.side === 'YES') {
      return sum + pos.shares * (currentProb - pos.entryPrice)
    }
    return sum + pos.shares * ((1 - currentProb) - (1 - pos.entryPrice))
  }, 0)

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Portfolio Builder</h1>
        <p className="text-slate-500 text-sm mt-1">
          Analyze combined outcomes across multiple prediction market positions
        </p>
      </div>

      <div className="grid grid-cols-[380px_1fr] gap-6">
        {/* ─── Left Panel ─── */}
        <div className="space-y-4">
          {/* Existing positions */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                <Layers size={14} className="text-violet-400" />
                Positions ({positions.length})
              </h2>
              <span className={`text-sm font-mono font-bold ${unrealizedPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {unrealizedPnl >= 0 ? '+' : ''}{formatCurrency(unrealizedPnl)}
              </span>
            </div>

            {positions.length === 0 && (
              <p className="text-xs text-slate-600 text-center py-4">
                No positions yet. Add one below.
              </p>
            )}

            <div className="space-y-3">
              {positions.map((pos) => (
                <div
                  key={pos.id}
                  className="bg-[#09090f] border border-[#1e1e2e] rounded-lg p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={pos.marketQuestion}
                      onChange={(e) => updatePosition(pos.id, 'marketQuestion', e.target.value)}
                      placeholder="Market question..."
                      className="flex-1 bg-transparent text-sm text-slate-200 placeholder-slate-700 focus:outline-none border-b border-[#1e1e2e] pb-1"
                    />
                    <button
                      onClick={() => removePosition(pos.id)}
                      className="text-slate-600 hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {/* Side */}
                    <div>
                      <p className="text-slate-600 mb-1">Side</p>
                      <div className="flex rounded overflow-hidden border border-[#1e1e2e]">
                        <button
                          onClick={() => updatePosition(pos.id, 'side', 'YES')}
                          className={`flex-1 py-1 text-xs font-semibold ${
                            pos.side === 'YES'
                              ? 'bg-green-600/30 text-green-400'
                              : 'text-slate-600 hover:text-slate-400'
                          }`}
                        >
                          YES
                        </button>
                        <button
                          onClick={() => updatePosition(pos.id, 'side', 'NO')}
                          className={`flex-1 py-1 text-xs font-semibold ${
                            pos.side === 'NO'
                              ? 'bg-red-600/30 text-red-400'
                              : 'text-slate-600 hover:text-slate-400'
                          }`}
                        >
                          NO
                        </button>
                      </div>
                    </div>

                    {/* Entry */}
                    <div>
                      <p className="text-slate-600 mb-1">Entry %</p>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={Math.round(pos.entryPrice * 100)}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10)
                          if (!isNaN(v)) updatePosition(pos.id, 'entryPrice', Math.max(1, Math.min(99, v)) / 100)
                        }}
                        className="w-full bg-[#111118] border border-[#1e1e2e] rounded px-2 py-1 text-xs text-white font-mono text-center focus:outline-none"
                      />
                    </div>

                    {/* Shares */}
                    <div>
                      <p className="text-slate-600 mb-1">Shares</p>
                      <input
                        type="number"
                        min={1}
                        value={pos.shares}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value)
                          if (!isNaN(v) && v > 0) updatePosition(pos.id, 'shares', v)
                        }}
                        className="w-full bg-[#111118] border border-[#1e1e2e] rounded px-2 py-1 text-xs text-white font-mono text-center focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Current Price & P&L */}
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-600">Current:</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={Math.round(pos.currentPrice * 100)}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10)
                          if (!isNaN(v)) updatePosition(pos.id, 'currentPrice', Math.max(1, Math.min(99, v)) / 100)
                        }}
                        className="w-12 bg-[#111118] border border-[#1e1e2e] rounded px-1.5 py-0.5 text-xs text-white font-mono text-center focus:outline-none"
                      />
                      <span className="text-slate-600">%</span>
                    </div>
                    <div>
                      {(() => {
                        const cp = pos.currentPrice
                        const pnl =
                          pos.side === 'YES'
                            ? pos.shares * (cp - pos.entryPrice)
                            : pos.shares * ((1 - cp) - (1 - pos.entryPrice))
                        return (
                          <span className={`font-mono font-bold ${pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {pnl >= 0 ? '+' : ''}{formatCurrency(pnl)}
                          </span>
                        )
                      })()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add Position Form */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-300 mb-3">Add Position</h3>

            <div className="space-y-3">
              <input
                type="text"
                value={newPos.marketQuestion}
                onChange={(e) => setNewPos((p) => ({ ...p, marketQuestion: e.target.value }))}
                placeholder="Market question..."
                className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-violet-600/50"
              />

              <div className="grid grid-cols-3 gap-2">
                {/* Side */}
                <div>
                  <p className="text-xs text-slate-600 mb-1">Side</p>
                  <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e]">
                    <button
                      onClick={() => setNewPos((p) => ({ ...p, side: 'YES' }))}
                      className={`flex-1 py-2 text-xs font-semibold ${
                        newPos.side === 'YES'
                          ? 'bg-green-600/30 text-green-400'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      YES
                    </button>
                    <button
                      onClick={() => setNewPos((p) => ({ ...p, side: 'NO' }))}
                      className={`flex-1 py-2 text-xs font-semibold ${
                        newPos.side === 'NO'
                          ? 'bg-red-600/30 text-red-400'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      NO
                    </button>
                  </div>
                </div>

                {/* Entry */}
                <div>
                  <p className="text-xs text-slate-600 mb-1">Entry %</p>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={Math.round(newPos.entryPrice * 100)}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10)
                      if (!isNaN(v)) setNewPos((p) => ({ ...p, entryPrice: Math.max(1, Math.min(99, v)) / 100 }))
                    }}
                    className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-2 py-2 text-sm text-white font-mono text-center focus:outline-none focus:border-violet-600/50"
                  />
                </div>

                {/* Shares */}
                <div>
                  <p className="text-xs text-slate-600 mb-1">Shares</p>
                  <input
                    type="number"
                    min={1}
                    value={newPos.shares}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value)
                      if (!isNaN(v) && v > 0) setNewPos((p) => ({ ...p, shares: v }))
                    }}
                    className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-2 py-2 text-sm text-white font-mono text-center focus:outline-none focus:border-violet-600/50"
                  />
                </div>
              </div>

              <button
                onClick={addPosition}
                disabled={!newPos.marketQuestion.trim()}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-violet-600/20 text-violet-400 border border-violet-600/30 rounded-lg text-sm font-medium hover:bg-violet-600/30 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                <Plus size={14} />
                Add Position
              </button>
            </div>
          </div>
        </div>

        {/* ─── Right Panel ─── */}
        <div className="space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-4 gap-3">
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Best Case</p>
              <p className="text-lg font-mono font-bold text-green-400">
                +{formatCurrency(bestCase)}
              </p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Worst Case</p>
              <p className="text-lg font-mono font-bold text-red-400">
                {formatCurrency(worstCase)}
              </p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Average</p>
              <p className={`text-lg font-mono font-bold ${avgCase >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {avgCase >= 0 ? '+' : ''}{formatCurrency(avgCase)}
              </p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Profitable</p>
              <p className="text-lg font-mono font-bold text-violet-400">
                {scenarios.length > 0
                  ? `${positiveCount}/${scenarios.length}`
                  : '—'}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">scenarios</p>
            </div>
          </div>

          {/* Bar chart */}
          {scenarios.length > 0 ? (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
              <h2 className="text-sm font-semibold text-slate-300 mb-4">
                All Resolution Scenarios ({scenarios.length} total)
              </h2>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart
                  data={scenarios}
                  margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" vertical={false} />
                  <XAxis dataKey="" tick={false} axisLine={false} />
                  <YAxis
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickFormatter={(v) =>
                      Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${v.toFixed(0)}`
                    }
                  />
                  <Tooltip content={<BarTooltip />} />
                  <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />
                  <Bar dataKey="totalPnl" radius={[3, 3, 0, 0]}>
                    {scenarios.map((s, i) => (
                      <Cell
                        key={i}
                        fill={s.totalPnl >= 0 ? '#22c55e' : '#ef4444'}
                        fillOpacity={0.8}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <p className="text-[11px] text-slate-600 mt-2 text-center">
                Each bar = one combination of YES/NO outcomes. Hover for details.
              </p>
            </div>
          ) : (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5 flex items-center justify-center h-64 text-slate-600">
              Add positions to see scenario analysis
            </div>
          )}

          {/* Scenario table */}
          {scenarios.length > 0 && (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                Scenario Breakdown
              </h3>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-[#111118]">
                    <tr className="text-slate-500 border-b border-[#1e1e2e]">
                      <th className="text-left pb-2 font-medium">Scenario</th>
                      {positions.map((pos, i) => (
                        <th key={i} className="text-center pb-2 font-medium px-2">
                          {pos.marketQuestion ? pos.marketQuestion.slice(0, 12) + (pos.marketQuestion.length > 12 ? '…' : '') : `M${i + 1}`}
                        </th>
                      ))}
                      <th className="text-right pb-2 font-medium">P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.slice(0, 32).map((s, i) => (
                      <tr key={i} className="border-b border-[#1e1e2e] last:border-0 hover:bg-white/2">
                        <td className="py-1.5 text-slate-500">#{i + 1}</td>
                        {s.breakdown.map((b, j) => (
                          <td key={j} className="py-1.5 text-center">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              b.outcome === 'YES'
                                ? 'bg-green-500/15 text-green-400'
                                : 'bg-red-500/15 text-red-400'
                            }`}>
                              {b.outcome}
                            </span>
                          </td>
                        ))}
                        <td className={`py-1.5 text-right font-mono font-bold ${s.totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {s.totalPnl >= 0 ? '+' : ''}{formatCurrency(s.totalPnl)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {scenarios.length > 32 && (
                  <p className="text-center text-xs text-slate-600 py-2">
                    Showing top 32 of {scenarios.length} scenarios
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
