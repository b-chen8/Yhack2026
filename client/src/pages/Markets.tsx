import { useState, useMemo, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Search, RefreshCw, AlertCircle, Filter, X } from 'lucide-react'
import { fetchMarkets, searchMarkets } from '../lib/api'
import { formatCurrency } from '../lib/calculations'
import { useLivePrices } from '../hooks/useLivePrices'
import LiveIndicator from '../components/LiveIndicator'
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

const SORT_OPTIONS = [
  { value: 'volume', label: 'Volume' },
  { value: 'liquidity', label: 'Liquidity' },
  { value: 'probability', label: 'YES %' },
  { value: 'endDate', label: 'Ending Soon' },
]

export default function Markets() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [sortBy, setSortBy] = useState('volume')
  const [page, setPage] = useState(0)
  const limit = 30

  // Debounce search input by 400ms
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 400)
    return () => clearTimeout(t)
  }, [search])

  // Reset to page 0 when search changes
  useEffect(() => { setPage(0) }, [debouncedSearch])

  const isSearching = debouncedSearch.trim().length > 0

  const { data: browsedMarkets = [] as Market[], isLoading: browseLoading, error: browseError, refetch } = useQuery<Market[]>({
    queryKey: ['markets', 'browse', page],
    queryFn: () => fetchMarkets({ limit, offset: page * limit, active: true }),
    placeholderData: (prev) => prev,
    refetchInterval: 15000,
    enabled: !isSearching,
  })

  const { data: searchResults = [] as Market[], isLoading: searchLoading, error: searchError } = useQuery<Market[]>({
    queryKey: ['markets', 'search', debouncedSearch],
    queryFn: () => searchMarkets(debouncedSearch, 100),
    enabled: isSearching,
    staleTime: 60000,
  })

  const markets = isSearching ? searchResults : browsedMarkets
  const isLoading = isSearching ? searchLoading : browseLoading
  const error = isSearching ? searchError : browseError

  // Collect all YES token IDs for WebSocket subscription
  // clobTokenIds arrives as a JSON string from Gamma API, e.g. '["123","456"]'
  const tokenIds = useMemo(() =>
    markets.flatMap((m) => {
      try {
        const raw = m.clobTokenIds
        if (!raw) return []
        const parsed: string[] = typeof raw === 'string' ? JSON.parse(raw) : raw
        return Array.isArray(parsed) ? [parsed[0]] : [] // YES token is index 0
      } catch {
        return []
      }
    }).filter(Boolean) as string[],
    [markets]
  )

  const { status: wsStatus, getPrice } = useLivePrices({ tokenIds })

  const filtered = markets
    .slice()
    .sort((a, b) => {
      if (sortBy === 'volume') return (b.volume || 0) - (a.volume || 0)
      if (sortBy === 'liquidity') return (b.liquidity || 0) - (a.liquidity || 0)
      if (sortBy === 'probability') {
        const ap = getYesPrice(a) ?? 0.5
        const bp = getYesPrice(b) ?? 0.5
        return Math.abs(bp - 0.5) - Math.abs(ap - 0.5) // closest to 50% = more interesting
      }
      if (sortBy === 'endDate') {
        const ad = a.endDate ? new Date(a.endDate).getTime() : Infinity
        const bd = b.endDate ? new Date(b.endDate).getTime() : Infinity
        return ad - bd
      }
      return 0
    })

  function handleAnalyze(market: Market) {
    const yesPrice = getYesPrice(market)
    navigate(
      `/pnl?market=${encodeURIComponent(market.question)}&price=${yesPrice ?? 0.5}`
    )
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Markets</h1>
          <p className="text-slate-500 text-sm mt-1">Browse and analyze Polymarket prediction markets</p>
        </div>
        <div className="flex items-center gap-3">
          <LiveIndicator status={wsStatus} />
          <button
            onClick={() => refetch()}
            className="flex items-center gap-2 px-3 py-2 text-sm text-slate-400 hover:text-white bg-[#111118] border border-[#1e1e2e] rounded-lg hover:border-violet-600/40 transition-all"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-6">
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search all markets…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-[#111118] border border-[#1e1e2e] rounded-lg pl-9 pr-8 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-violet-600/50 transition-colors"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Filter size={14} className="text-slate-500" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="bg-[#111118] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-300 focus:outline-none focus:border-violet-600/50"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Sort: {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Results count */}
      <p className="text-xs text-slate-600 mb-4">
        {isLoading
          ? (isSearching ? `Searching all markets for "${debouncedSearch}"…` : 'Loading…')
          : isSearching
            ? `${filtered.length} result${filtered.length !== 1 ? 's' : ''} for "${debouncedSearch}"`
            : `${filtered.length} markets (page ${page + 1})`
        }
      </p>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-400 mb-4">
          <AlertCircle size={16} />
          <span>Failed to load markets. Make sure the backend server is running on port 5000.</span>
        </div>
      )}

      {/* Loading skeleton */}
      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 animate-pulse">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="h-4 bg-[#1e1e2e] rounded w-3/4 mb-2" />
                  <div className="h-3 bg-[#1e1e2e] rounded w-1/2" />
                </div>
                <div className="w-12 h-8 bg-[#1e1e2e] rounded ml-4" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Markets list */}
      {!isLoading && (
        <div className="space-y-2">
          {filtered.map((market) => {
            // Prefer live WebSocket price, fall back to cached Gamma price
            const yesTokenId = market.clobTokenIds?.[0] ?? market.tokens?.find(t => t.outcome === 'Yes' || t.outcome === 'YES')?.token_id
            const livePrice = yesTokenId ? getPrice(yesTokenId) : null
            const yesPrice = livePrice ?? getYesPrice(market)
            const yesPct = yesPrice !== null ? Math.round(yesPrice * 100) : null
            const isLive = livePrice !== null
            const endDate = market.endDate
              ? new Date(market.endDate).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : null

            // Days until resolution
            const daysLeft = market.endDate
              ? Math.max(0, Math.round((new Date(market.endDate).getTime() - Date.now()) / 86400000))
              : null

            return (
              <div
                key={market.id || market.conditionId}
                className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 hover:border-[#2e2e4e] transition-colors group"
              >
                <div className="flex items-start gap-4">
                  {/* YES % column */}
                  <div className="flex-shrink-0 w-16 text-center pt-0.5">
                    {yesPct !== null ? (
                      <>
                        <div className="relative inline-block">
                          <div
                            className={`text-xl font-mono font-bold ${
                              yesPct >= 50 ? 'text-green-400' : 'text-red-400'
                            }`}
                          >
                            {yesPrice !== null && yesPrice < 0.005 ? "<1" : yesPrice !== null && yesPrice > 0.995 ? ">99" : yesPct}%
                          </div>
                          {isLive && (
                            <span className="absolute -top-1 -right-2 w-1 h-1 rounded-full bg-green-400 animate-pulse" />
                          )}
                        </div>
                        <div className="w-full h-1.5 bg-[#1e1e2e] rounded-full mt-1 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${yesPct >= 50 ? 'bg-green-500' : 'bg-red-500'}`}
                            style={{ width: `${yesPct}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-slate-600 mt-0.5">YES</p>
                      </>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </div>

                  {/* Main content */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-200 font-medium leading-snug mb-2 line-clamp-2 group-hover:text-white transition-colors">
                      {market.question}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      {market.volume !== undefined && (
                        <span>Vol: <span className="font-mono text-slate-400">{formatCurrency(market.volume, true)}</span></span>
                      )}
                      {market.liquidity !== undefined && (
                        <span>Liq: <span className="font-mono text-slate-400">{formatCurrency(market.liquidity, true)}</span></span>
                      )}
                      {endDate && (
                        <span>
                          Ends: <span className="text-slate-400">{endDate}</span>
                          {daysLeft !== null && daysLeft <= 30 && (
                            <span className={`ml-1 ${daysLeft <= 7 ? 'text-red-400' : 'text-amber-400'}`}>
                              ({daysLeft}d)
                            </span>
                          )}
                        </span>
                      )}
                      {market.category && (
                        <span className="text-violet-400 bg-violet-400/10 px-1.5 py-0.5 rounded text-[10px]">
                          {market.category}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex-shrink-0 flex gap-2">
                    <button
                      onClick={() => handleAnalyze(market)}
                      className="text-xs px-3 py-2 bg-violet-600/20 text-violet-400 rounded-lg hover:bg-violet-600/30 transition-colors font-medium"
                    >
                      Analyze
                    </button>
                  </div>
                </div>
              </div>
            )
          })}

          {filtered.length === 0 && !error && (
            <div className="text-center py-16 text-slate-600">
              {search ? `No markets found matching "${search}"` : 'No markets found.'}
            </div>
          )}
        </div>
      )}

      {/* Pagination — hidden during search */}
      {!isLoading && !isSearching && markets.length === limit && (
        <div className="flex items-center justify-center gap-4 mt-6">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="px-4 py-2 text-sm bg-[#111118] border border-[#1e1e2e] rounded-lg text-slate-400 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            Previous
          </button>
          <span className="text-xs text-slate-500">Page {page + 1}</span>
          <button
            onClick={() => setPage((p) => p + 1)}
            className="px-4 py-2 text-sm bg-[#111118] border border-[#1e1e2e] rounded-lg text-slate-400 hover:text-white transition-all"
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
