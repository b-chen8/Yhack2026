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
import { Shield, Info } from 'lucide-react'
import { generateHedgePayoff, formatCurrency } from '../lib/calculations'

type CryptoAsset = 'ETH' | 'BTC' | 'SOL'
type HedgeSide = 'YES' | 'NO'

const ASSET_DEFAULTS: Record<CryptoAsset, { price: number; label: string }> = {
  ETH: { price: 3200, label: 'Ethereum' },
  BTC: { price: 65000, label: 'Bitcoin' },
  SOL: { price: 170, label: 'Solana' },
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ value: number; name: string; color: string }>
  label?: number
}

function HedgeTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs">
      <p className="text-slate-400 mb-2 font-medium">
        Asset Price: {formatCurrency(label ?? 0)}
      </p>
      {payload.map((entry, i) => (
        <div key={i} className="flex justify-between gap-4 mb-1 last:mb-0">
          <span style={{ color: entry.color }}>{entry.name}</span>
          <span
            className="font-mono"
            style={{ color: entry.color }}
          >
            {entry.value >= 0 ? '+' : ''}{formatCurrency(entry.value)}
          </span>
        </div>
      ))}
    </div>
  )
}

export default function HedgeTool() {
  // Crypto position
  const [cryptoAsset, setCryptoAsset] = useState<CryptoAsset>('ETH')
  const [cryptoEntryPrice, setCryptoEntryPrice] = useState(ASSET_DEFAULTS.ETH.price)
  const [cryptoSizeUsd, setCryptoSizeUsd] = useState(1000)

  // Prediction market hedge
  const [hedgeQuestion, setHedgeQuestion] = useState('')
  const [hedgeSide, setHedgeSide] = useState<HedgeSide>('YES')
  const [hedgeEntryPricePct, setHedgeEntryPricePct] = useState(60)
  const [hedgeSizeUsd, setHedgeSizeUsd] = useState(200)

  // Price range for chart
  const priceRangeMultiplier = 0.4 // ±40% from entry

  const priceMin = cryptoEntryPrice * (1 - priceRangeMultiplier)
  const priceMax = cryptoEntryPrice * (1 + priceRangeMultiplier)

  const hedgeEntry = hedgeEntryPricePct / 100
  const hedgeCostPerShare = hedgeSide === 'YES' ? hedgeEntry : (1 - hedgeEntry)
  const hedgeShares = hedgeCostPerShare > 0 ? hedgeSizeUsd / hedgeCostPerShare : 0

  const chartData = useMemo(() => {
    return generateHedgePayoff(
      cryptoSizeUsd,
      cryptoEntryPrice,
      hedgeShares,
      hedgeEntry,
      hedgeSide,
      priceMin,
      priceMax,
      80
    )
  }, [cryptoSizeUsd, cryptoEntryPrice, hedgeShares, hedgeEntry, hedgeSide, priceMin, priceMax])

  // Stats
  const totalPnls = chartData.map((p) => p.totalPnl)
  const cryptoPnls = chartData.map((p) => p.cryptoPnl)
  const maxProfit = Math.max(...totalPnls)
  const maxLoss = Math.min(...totalPnls)
  const maxLossNoHedge = Math.min(...cryptoPnls)
  const protection = maxLoss > maxLossNoHedge
    ? Math.round(((maxLoss - maxLossNoHedge) / Math.abs(maxLossNoHedge)) * 100)
    : 0

  // Breakeven
  let breakevenPrice: number | null = null
  for (let i = 1; i < chartData.length; i++) {
    const prev = chartData[i - 1]
    const curr = chartData[i]
    if ((prev.totalPnl < 0 && curr.totalPnl >= 0) || (prev.totalPnl >= 0 && curr.totalPnl < 0)) {
      breakevenPrice = (prev.assetPrice + curr.assetPrice) / 2
      break
    }
  }

  const hedgeRatioPct = Math.round((hedgeSizeUsd / cryptoSizeUsd) * 100)

  // Update defaults when asset changes
  function handleAssetChange(asset: CryptoAsset) {
    setCryptoAsset(asset)
    setCryptoEntryPrice(ASSET_DEFAULTS[asset].price)
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Hedge Tool</h1>
        <p className="text-slate-500 text-sm mt-1">
          Visualize combined payoff of crypto position + prediction market hedge
        </p>
      </div>

      <div className="grid grid-cols-[340px_1fr] gap-6">
        {/* ─── Left Panel ─── */}
        <div className="space-y-4">
          {/* Crypto Position */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
              <div className="w-2 h-2 bg-blue-500 rounded-full" />
              Crypto Position (Long)
            </h2>

            {/* Asset selector */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Asset</label>
              <div className="flex gap-2">
                {(Object.keys(ASSET_DEFAULTS) as CryptoAsset[]).map((asset) => (
                  <button
                    key={asset}
                    onClick={() => handleAssetChange(asset)}
                    className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${
                      cryptoAsset === asset
                        ? 'bg-blue-600/30 text-blue-400 border border-blue-600/40'
                        : 'bg-[#09090f] text-slate-500 border border-[#1e1e2e] hover:text-slate-300'
                    }`}
                  >
                    {asset}
                  </button>
                ))}
              </div>
            </div>

            {/* Entry price */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">
                Entry Price ({cryptoAsset})
              </label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500 text-sm">$</span>
                <input
                  type="number"
                  value={cryptoEntryPrice}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (!isNaN(v) && v > 0) setCryptoEntryPrice(v)
                  }}
                  className="flex-1 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-600/50"
                />
              </div>
            </div>

            {/* Position size */}
            <div>
              <label className="block text-xs text-slate-500 mb-2">Position Size (USD)</label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500 text-sm">$</span>
                <input
                  type="number"
                  value={cryptoSizeUsd}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (!isNaN(v) && v > 0) setCryptoSizeUsd(v)
                  }}
                  className="flex-1 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-blue-600/50"
                />
              </div>
              <div className="flex gap-2 mt-2">
                {[500, 1000, 5000, 10000].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setCryptoSizeUsd(amt)}
                    className={`flex-1 text-xs py-1.5 rounded-lg transition-colors ${
                      cryptoSizeUsd === amt
                        ? 'bg-blue-600/30 text-blue-400'
                        : 'bg-[#1e1e2e] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {formatCurrency(amt, true)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Prediction Market Hedge */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
              <div className="w-2 h-2 bg-violet-500 rounded-full" />
              Prediction Market Hedge
            </h2>

            {/* Hedge market */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Market / Hedge Rationale</label>
              <input
                type="text"
                value={hedgeQuestion}
                onChange={(e) => setHedgeQuestion(e.target.value)}
                placeholder={`e.g. Will ${cryptoAsset} drop below $X by [date]?`}
                className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-700 focus:outline-none focus:border-violet-600/50 transition-colors"
              />
            </div>

            {/* Hedge side */}
            <div className="mb-4">
              <label className="block text-xs text-slate-500 mb-2">Hedge Direction</label>
              <div className="flex rounded-lg overflow-hidden border border-[#1e1e2e]">
                <button
                  onClick={() => setHedgeSide('YES')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    hedgeSide === 'YES'
                      ? 'bg-violet-600/30 text-violet-400'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  YES
                </button>
                <button
                  onClick={() => setHedgeSide('NO')}
                  className={`flex-1 py-2.5 text-sm font-semibold transition-all ${
                    hedgeSide === 'NO'
                      ? 'bg-violet-600/30 text-violet-400'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'
                  }`}
                >
                  NO
                </button>
              </div>
            </div>

            {/* Entry price slider */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs text-slate-500">Entry Price</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={hedgeEntryPricePct}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10)
                      if (!isNaN(v)) setHedgeEntryPricePct(Math.max(1, Math.min(99, v)))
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
                value={hedgeEntryPricePct}
                onChange={(e) => setHedgeEntryPricePct(parseInt(e.target.value))}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, #7c3aed ${hedgeEntryPricePct}%, #1e1e2e ${hedgeEntryPricePct}%)`,
                }}
              />
            </div>

            {/* Hedge size */}
            <div>
              <label className="block text-xs text-slate-500 mb-2">Hedge Size (USD)</label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500 text-sm">$</span>
                <input
                  type="number"
                  value={hedgeSizeUsd}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (!isNaN(v) && v > 0) setHedgeSizeUsd(v)
                  }}
                  className="flex-1 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-violet-600/50"
                />
              </div>
              <p className="text-[11px] text-slate-600 mt-1.5">
                ≈ {hedgeShares.toFixed(1)} shares @ {hedgeEntryPricePct}¢
              </p>
            </div>
          </div>

          {/* Info */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
            <div className="flex items-start gap-2">
              <Shield size={14} className="text-violet-400 mt-0.5 flex-shrink-0" />
              <div className="text-xs text-slate-500 space-y-1">
                <p>The hedge pays when the crypto price is LOW, offsetting losses on your long.</p>
                <p>Chart shows payoff across ±40% price range from entry.</p>
              </div>
            </div>
          </div>
        </div>

        {/* ─── Right Panel ─── */}
        <div className="space-y-4">
          {/* Stats */}
          <div className="grid grid-cols-4 gap-3">
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Max Profit</p>
              <p className="text-lg font-mono font-bold text-green-400">
                +{formatCurrency(maxProfit)}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">combined</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Max Loss</p>
              <p className="text-lg font-mono font-bold text-red-400">
                {formatCurrency(maxLoss)}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">with hedge</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Hedge Ratio</p>
              <p className="text-lg font-mono font-bold text-violet-400">{hedgeRatioPct}%</p>
              <p className="text-[10px] text-slate-600 mt-0.5">of position size</p>
            </div>
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <p className="text-xs text-slate-500 mb-1">Downside Cover</p>
              <p className="text-lg font-mono font-bold text-amber-400">
                {protection > 0 ? `+${protection}%` : '0%'}
              </p>
              <p className="text-[10px] text-slate-600 mt-0.5">vs unhedged</p>
            </div>
          </div>

          {/* Chart */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300">
                Combined Payoff vs {cryptoAsset} Price
              </h2>
              {breakevenPrice !== null && (
                <span className="text-xs text-violet-400 bg-violet-600/10 px-2 py-1 rounded">
                  Breakeven: {formatCurrency(breakevenPrice)}
                </span>
              )}
            </div>

            <ResponsiveContainer width="100%" height={340}>
              <ComposedChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" />
                <XAxis
                  dataKey="assetPrice"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickFormatter={(v) =>
                    v >= 1000 ? `$${(v / 1000).toFixed(0)}K` : `$${v.toFixed(0)}`
                  }
                  label={{
                    value: `${ASSET_DEFAULTS[cryptoAsset].label} Price (USD)`,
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
                <Tooltip content={<HedgeTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  formatter={(value) => (
                    <span style={{ color: '#94a3b8' }}>{value}</span>
                  )}
                />

                <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />
                {cryptoEntryPrice && (
                  <ReferenceLine
                    x={cryptoEntryPrice}
                    stroke="#3b82f6"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Entry',
                      position: 'top',
                      style: { fill: '#3b82f6', fontSize: 10 },
                    }}
                  />
                )}

                {/* Shaded zones */}
                <Area
                  type="monotone"
                  dataKey="totalPnl"
                  fill="#22c55e"
                  fillOpacity={0.05}
                  stroke="none"
                  activeDot={false}
                />

                {/* Crypto only */}
                <Line
                  type="monotone"
                  dataKey="cryptoPnl"
                  name="Crypto Only"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={false}
                  strokeDasharray="5 3"
                />

                {/* Hedge only */}
                <Line
                  type="monotone"
                  dataKey="hedgePnl"
                  name="Hedge Only"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  dot={false}
                  strokeDasharray="3 3"
                />

                {/* Combined */}
                <Line
                  type="monotone"
                  dataKey="totalPnl"
                  name="Combined"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Comparison table */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Scenario Comparison
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-[#1e1e2e]">
                    <th className="text-left pb-2 font-medium">Price Change</th>
                    <th className="text-right pb-2 font-medium">Crypto P&L</th>
                    <th className="text-right pb-2 font-medium">Hedge P&L</th>
                    <th className="text-right pb-2 font-medium">Combined</th>
                  </tr>
                </thead>
                <tbody>
                  {[-30, -20, -10, 0, 10, 20, 30].map((changePct) => {
                    const targetPrice = cryptoEntryPrice * (1 + changePct / 100)
                    // Find closest data point
                    const point = chartData.reduce((prev, curr) =>
                      Math.abs(curr.assetPrice - targetPrice) < Math.abs(prev.assetPrice - targetPrice)
                        ? curr
                        : prev
                    )
                    return (
                      <tr key={changePct} className="border-b border-[#1e1e2e] last:border-0">
                        <td className="py-2 text-slate-400 font-mono">
                          {changePct >= 0 ? '+' : ''}{changePct}%
                        </td>
                        <td className={`py-2 text-right font-mono ${point.cryptoPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {point.cryptoPnl >= 0 ? '+' : ''}{formatCurrency(point.cryptoPnl)}
                        </td>
                        <td className={`py-2 text-right font-mono ${point.hedgePnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {point.hedgePnl >= 0 ? '+' : ''}{formatCurrency(point.hedgePnl)}
                        </td>
                        <td className={`py-2 text-right font-mono font-bold ${point.totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {point.totalPnl >= 0 ? '+' : ''}{formatCurrency(point.totalPnl)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
