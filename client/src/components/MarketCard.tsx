import { TrendingUp, DollarSign, Calendar } from 'lucide-react'
import type { Market } from '../types'
import { formatCurrency } from '../lib/calculations'

interface MarketCardProps {
  market: Market
  onAnalyze?: (market: Market) => void
}

function getYesPrice(market: Market): number | null {
  if (market.outcomePrices && market.outcomePrices.length > 0) {
    const parsed = parseFloat(market.outcomePrices[0])
    if (!isNaN(parsed)) return parsed
  }
  if (market.tokens && market.tokens.length > 0) {
    const yesToken = market.tokens.find((t) => t.outcome === 'Yes' || t.outcome === 'YES')
    if (yesToken?.price !== undefined) return yesToken.price
  }
  return null
}

export default function MarketCard({ market, onAnalyze }: MarketCardProps) {
  const yesPrice = getYesPrice(market)
  const yesPct = yesPrice !== null ? Math.round(yesPrice * 100) : null

  const endDate = market.endDate
    ? new Date(market.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : null

  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 hover:border-violet-600/40 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-slate-200 font-medium leading-snug line-clamp-2 mb-3">
            {market.question}
          </p>

          <div className="flex flex-wrap gap-3 text-xs text-slate-500">
            {market.volume !== undefined && (
              <span className="flex items-center gap-1">
                <DollarSign size={11} />
                Vol: {formatCurrency(market.volume, true)}
              </span>
            )}
            {market.liquidity !== undefined && (
              <span className="flex items-center gap-1">
                <TrendingUp size={11} />
                Liq: {formatCurrency(market.liquidity, true)}
              </span>
            )}
            {endDate && (
              <span className="flex items-center gap-1">
                <Calendar size={11} />
                {endDate}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 flex-shrink-0">
          {yesPct !== null && (
            <div
              className={`text-lg font-mono font-bold ${
                yesPct >= 50 ? 'text-green-400' : 'text-red-400'
              }`}
            >
              {yesPrice !== null && yesPrice < 0.005 ? "<1" : yesPrice !== null && yesPrice > 0.995 ? ">99" : yesPct}%
            </div>
          )}
          {yesPct !== null && (
            <div className="w-14 h-1.5 bg-[#1e1e2e] rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${yesPct >= 50 ? 'bg-green-500' : 'bg-red-500'}`}
                style={{ width: `${yesPct}%` }}
              />
            </div>
          )}
          {onAnalyze && (
            <button
              onClick={() => onAnalyze(market)}
              className="text-xs px-3 py-1.5 bg-violet-600/20 text-violet-400 rounded-lg hover:bg-violet-600/30 transition-colors font-medium"
            >
              Analyze
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
