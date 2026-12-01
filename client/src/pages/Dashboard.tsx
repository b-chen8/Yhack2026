import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { TrendingUp, Shield, LineChart, Layers, RefreshCw, AlertCircle } from 'lucide-react'
import { fetchMarkets, fetchMarketCount } from '../lib/api'
import { formatCurrency } from '../lib/calculations'
import type { Market } from '../types'

function getYesPrice(market: Market): number | null {
  if (market.outcomePrices && market.outcomePrices.length > 0) {
    const p = parseFloat(market.outcomePrices[0])
    if (!isNaN(p)) return p
  }
  if (market.tokens && market.tokens.length > 0) {
    const t = market.tokens.find((t) => t.outcome === 'Yes' || t.outcome === 'YES')
    if (t?.price !== undefined) return t.price
  }
  return null
}

const TOOLS = [
  {
    to: '/pnl',
    icon: TrendingUp,
    title: 'P&L Calculator',
    desc: 'Visualize payoff curves and risk/reward for any position',
    color: 'from-violet-600/20 to-violet-600/5',
    border: 'border-violet-600/30',
  },
  {
    to: '/hedge',
    icon: Shield,
    title: 'Hedge Tool',
    desc: 'Combine crypto exposure with prediction market hedges',
    color: 'from-blue-600/20 to-blue-600/5',
    border: 'border-blue-600/30',
  },
  {
    to: '/scenario',
    icon: LineChart,
    title: 'Scenario Analysis',
    desc: 'Model bull/bear/base probability paths over time',
    color: 'from-emerald-600/20 to-emerald-600/5',
    border: 'border-emerald-600/30',
  },
  {
    to: '/portfolio',
    icon: Layers,
    title: 'Portfolio Builder',
    desc: 'Analyze combined outcomes across multiple markets',
    color: 'from-amber-600/20 to-amber-600/5',
    border: 'border-amber-600/30',
  },
]

export default function Dashboard() {
  const { data: markets = [], isLoading, error, refetch } = useQuery({
    queryKey: ['markets', 'dashboard'],
    queryFn: () => fetchMarkets({ limit: 20, active: true }),
    refetchInterval: 20000,
  })

  const { data: activeCount } = useQuery({
    queryKey: ['markets', 'count'],
    queryFn: fetchMarketCount,
    staleTime: 5 * 60 * 1000, // server recounts every 30 min
    // The server returns null until its first background count finishes, so poll until then
    refetchInterval: (query) => (query.state.data == null ? 15_000 : 5 * 60 * 1000),
  })

  const totalVolume = markets.reduce((sum, m) => sum + (m.volume || 0), 0)
  const totalLiquidity = markets.reduce((sum, m) => sum + (m.liquidity || 0), 0)

  const topMarkets = [...markets]
    .sort((a, b) => (b.volume || 0) - (a.volume || 0))
    .slice(0, 8)

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="text-slate-500 text-sm mt-1">Live Polymarket overview and analytics tools</p>
        </div>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-2 px-3 py-2 text-sm text-slate-400 hover:text-white bg-[#111118] border border-[#1e1e2e] rounded-lg hover:border-violet-600/40 transition-all"
        >
          <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
          <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Active Markets</p>
          <p className="text-3xl font-bold text-white font-mono">
            {activeCount ?? '—'}
          </p>
          <p className="text-xs text-slate-600 mt-1">active markets</p>
        </div>
        <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
          <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Total Volume</p>
          <p className="text-3xl font-bold text-white font-mono">
            {isLoading ? '—' : formatCurrency(totalVolume, true)}
          </p>
          <p className="text-xs text-slate-600 mt-1">across fetched markets</p>
        </div>
        <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
          <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Total Liquidity</p>
          <p className="text-3xl font-bold text-white font-mono">
            {isLoading ? '—' : formatCurrency(totalLiquidity, true)}
          </p>
          <p className="text-xs text-slate-600 mt-1">market depth</p>
        </div>
      </div>

      {/* Analytics Tools Grid */}
      <div className="mb-8">
        <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-4">
          Analytics Tools
        </h2>
        <div className="grid grid-cols-2 gap-4">
          {TOOLS.map(({ to, icon: Icon, title, desc, color, border }) => (
            <Link
              key={to}
              to={to}
              className={`bg-gradient-to-br ${color} border ${border} rounded-xl p-5 hover:scale-[1.02] transition-transform group`}
            >
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center group-hover:bg-white/15 transition-colors">
                  <Icon size={20} className="text-white" />
                </div>
                <div>
                  <h3 className="font-semibold text-white mb-1">{title}</h3>
                  <p className="text-sm text-slate-400 leading-snug">{desc}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Top Markets */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
            Top Markets by Volume
          </h2>
          <Link
            to="/markets"
            className="text-xs text-violet-400 hover:text-violet-300 transition-colors"
          >
            View all
          </Link>
        </div>

        {error && (
          <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-400 mb-4">
            <AlertCircle size={16} />
            <span>Failed to load markets. Is the server running?</span>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 animate-pulse">
                <div className="h-4 bg-[#1e1e2e] rounded w-3/4 mb-2" />
                <div className="h-3 bg-[#1e1e2e] rounded w-1/3" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {topMarkets.map((market) => {
              const yesPrice = getYesPrice(market)
              const yesPct = yesPrice !== null ? Math.round(yesPrice * 100) : null

              return (
                <div
                  key={market.id || market.conditionId}
                  className="bg-[#111118] border border-[#1e1e2e] rounded-xl px-4 py-3 flex items-center gap-4 hover:border-[#2e2e4e] transition-colors"
                >
                  {/* YES probability pill */}
                  <div className="flex-shrink-0 w-16 text-center">
                    {yesPct !== null ? (
                      <span
                        className={`font-mono font-bold text-base ${
                          yesPct >= 50 ? 'text-green-400' : 'text-red-400'
                        }`}
                      >
                        {yesPct}%
                      </span>
                    ) : (
                      <span className="text-slate-600 text-sm">—</span>
                    )}
                    <p className="text-[10px] text-slate-600 mt-0.5">YES</p>
                  </div>

                  {/* Question */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-200 truncate">{market.question}</p>
                    {market.category && (
                      <span className="text-[10px] text-violet-400 bg-violet-400/10 px-1.5 py-0.5 rounded mt-1 inline-block">
                        {market.category}
                      </span>
                    )}
                  </div>

                  {/* Volume */}
                  <div className="flex-shrink-0 text-right">
                    <p className="text-xs font-mono text-slate-300">
                      {formatCurrency(market.volume || 0, true)}
                    </p>
                    <p className="text-[10px] text-slate-600">volume</p>
                  </div>

                  {/* Progress bar */}
                  {yesPct !== null && (
                    <div className="flex-shrink-0 w-16">
                      <div className="h-1.5 bg-[#1e1e2e] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            yesPct >= 50 ? 'bg-green-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${yesPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <Link
                    to={`/pnl?market=${encodeURIComponent(market.question)}&price=${yesPrice ?? 0.5}`}
                    className="flex-shrink-0 text-xs px-3 py-1.5 bg-violet-600/20 text-violet-400 rounded-lg hover:bg-violet-600/30 transition-colors"
                  >
                    Analyze
                  </Link>
                </div>
              )
            })}

            {topMarkets.length === 0 && !error && (
              <div className="text-center py-12 text-slate-600">
                No markets found. Check if the server is running.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
