import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, Cell, ResponsiveContainer } from 'recharts'
import { Plus, Trash2, Layers, Search, Link2, Info } from 'lucide-react'
import { formatCurrency } from '../lib/calculations'
import { searchMarkets } from '../lib/api'
import { useLivePrices } from '../hooks/useLivePrices'
import LiveIndicator from '../components/LiveIndicator'
import {
  buildGroups,
  enumerateScenarios,
  histogram,
  markToMarket,
  pnlDistribution,
  probWhere,
  quantile,
  scenarioCount,
  shortName,
  type PortfolioPosition,
  type Side,
} from '../lib/portfolio'
import type { Market } from '../types'

const STORAGE_KEY = 'polylens.portfolio.v2'
const MAX_SCENARIO_ROWS = 64

const DEMO: PortfolioPosition[] = [
  { id: 'demo-1', marketQuestion: 'Market A', shares: 100, entryPrice: 0.6, side: 'YES', currentPrice: 0.65 },
  { id: 'demo-2', marketQuestion: 'Market B', shares: 80, entryPrice: 0.4, side: 'NO', currentPrice: 0.45 },
]

// ─── Market helpers ──────────────────────────────────────────────────────────

function asArray(v: unknown): string[] {
  if (Array.isArray(v)) return v as string[]
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v)
      return Array.isArray(p) ? p : []
    } catch {
      return []
    }
  }
  return []
}

/** YES price as Polymarket displays it: midpoint, or last price when the spread is wide. */
function yesPriceOf(m: Market): number | null {
  const bid = Number(m.bestBid)
  const ask = Number(m.bestAsk)
  if (bid > 0 && ask > bid && ask - bid <= 0.1) return (bid + ask) / 2
  const p = parseFloat(asArray(m.outcomePrices)[0])
  return Number.isFinite(p) ? p : null
}

const signed = (v: number) => `${v >= 0 ? '+' : ''}${formatCurrency(v)}`
const pct = (p: number) => `${(p * 100).toFixed(p < 0.01 && p > 0 ? 2 : 1)}%`
const cents = (p: number) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}¢`
const compact = (v: number) =>
  `${v < 0 ? '-' : ''}$${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1)}K` : Math.abs(v).toFixed(0)}`

function loadPositions(): PortfolioPosition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    /* fall through to demo */
  }
  return DEMO
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function Portfolio() {
  const [positions, setPositions] = useState<PortfolioPosition[]>(loadPositions)
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(positions))
  }, [positions])

  // Live YES prices for positions linked to Polymarket markets
  const tokenIds = useMemo(
    () => [...new Set(positions.map((p) => p.yesTokenId).filter(Boolean) as string[])],
    [positions]
  )
  const { status: wsStatus, getPrice } = useLivePrices({ tokenIds })
  const priced = useMemo(
    () => positions.map((p) => (p.yesTokenId ? { ...p, currentPrice: getPrice(p.yesTokenId) ?? p.currentPrice } : p)),
    [positions, getPrice]
  )

  const groups = useMemo(() => buildGroups(priced), [priced])
  const dist = useMemo(() => pnlDistribution(groups), [groups])
  const scenarios = useMemo(() => enumerateScenarios(groups, MAX_SCENARIO_ROWS), [groups])
  const bars = useMemo(() => histogram(dist, 30), [dist])

  const expected = groups.reduce((s, g) => s + g.expected, 0)
  const worst = groups.reduce((s, g) => s + g.worst, 0)
  const best = groups.reduce((s, g) => s + g.best, 0)
  const pProfit = probWhere(dist, (v) => v > 0.005)
  const tail5 = quantile(dist, 0.05)
  const mtm = priced.reduce((s, p) => s + markToMarket(p), 0)
  const nScenarios = scenarioCount(groups)
  const normalised = groups.filter((g) => g.exclusive && g.priceSum > 1.0001)

  function update(id: string, patch: Partial<PortfolioPosition>) {
    setPositions((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }
  function remove(id: string) {
    setPositions((prev) => prev.filter((p) => p.id !== id))
  }
  function add(p: Omit<PortfolioPosition, 'id'>) {
    setPositions((prev) => [...prev, { ...p, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }])
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Portfolio Builder</h1>
          <p className="text-slate-500 text-sm mt-1">
            Probability-weighted outcomes across your positions, respecting markets that can't both resolve YES
          </p>
        </div>
        {tokenIds.length > 0 && <LiveIndicator status={wsStatus} />}
      </div>

      <div className="grid grid-cols-[400px_1fr] gap-6">
        {/* ─── Left Panel ─── */}
        <div className="space-y-4">
          <MarketSearch onAdd={add} />

          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                <Layers size={14} className="text-violet-400" />
                Positions ({positions.length})
              </h2>
              <span className={`text-sm font-mono font-bold ${mtm >= 0 ? 'text-green-400' : 'text-red-400'}`} title="Mark-to-market at current prices">
                {signed(mtm)}
              </span>
            </div>

            {positions.length === 0 && (
              <p className="text-xs text-slate-600 text-center py-4">No positions yet. Search a market above or add one manually.</p>
            )}

            <div className="space-y-3">
              {priced.map((pos) => (
                <PositionRow key={pos.id} pos={pos} onChange={(patch) => update(pos.id, patch)} onRemove={() => remove(pos.id)} />
              ))}
            </div>
          </div>

          <ManualAdd onAdd={add} existingGroups={[...new Set(positions.filter((p) => p.group?.startsWith('manual:')).map((p) => p.groupLabel || ''))].filter(Boolean)} />
        </div>

        {/* ─── Right Panel ─── */}
        <div className="space-y-4 min-w-0">
          <div className="grid grid-cols-5 gap-3">
            <Stat label="Expected P&L" value={signed(expected)} tone={expected >= 0 ? 'green' : 'red'} sub="at resolution, market odds" />
            <Stat label="Chance of profit" value={positions.length ? pct(pProfit) : '—'} tone="violet" sub={dist.approximate ? 'approx. (large portfolio)' : undefined} />
            <Stat label="Worst case" value={signed(worst)} tone="red" />
            <Stat label="Best case" value={signed(best)} tone="green" />
            <Stat label="5% tail" value={positions.length ? signed(tail5) : '—'} tone={tail5 >= 0 ? 'green' : 'red'} sub="1-in-20 outcome or worse" />
          </div>

          {/* Distribution */}
          <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-300">Distribution of P&L at resolution</h2>
              <span className="text-xs text-slate-500">
                {nScenarios.toLocaleString()} possible outcome{nScenarios === 1 ? '' : 's'}
              </span>
            </div>
            {positions.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={bars} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e1e2e" vertical={false} />
                  <XAxis dataKey="mid" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={compact} interval="preserveStartEnd" />
                  <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={(v) => `${Math.round(v * 100)}%`} width={40} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const b = payload[0].payload as (typeof bars)[number]
                      return (
                        <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs">
                          <p className="text-slate-400 mb-1">
                            {b.from === b.to ? signed(b.from) : `${signed(b.from)} to ${signed(b.to)}`}
                          </p>
                          <p className="text-white font-mono">{pct(b.prob)} probability</p>
                        </div>
                      )
                    }}
                  />
                  <Bar dataKey="prob" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                    {bars.map((b, i) => (
                      <Cell key={i} fill={b.mid > 0.005 ? '#22c55e' : b.mid < -0.005 ? '#ef4444' : '#64748b'} fillOpacity={0.8} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[260px] flex items-center justify-center text-slate-600 text-sm">Add positions to see the distribution</div>
            )}
          </div>

          {/* Groups */}
          {groups.length > 0 && (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">By event</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-[#1e1e2e]">
                    <th className="text-left pb-2 font-medium">Event / market</th>
                    <th className="text-right pb-2 font-medium">Positions</th>
                    <th className="text-right pb-2 font-medium">Expected</th>
                    <th className="text-right pb-2 font-medium">Worst</th>
                    <th className="text-right pb-2 font-medium">Best</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.key} className="border-b border-[#1e1e2e] last:border-0">
                      <td className="py-1.5 text-slate-300 max-w-[320px]">
                        <span className="truncate inline-block max-w-[260px] align-middle" title={g.label}>{g.label}</span>
                        {g.exclusive && (
                          <span className="ml-2 text-[10px] text-violet-400 align-middle" title="At most one of these markets can resolve YES">one winner</span>
                        )}
                      </td>
                      <td className="py-1.5 text-right text-slate-400">{g.positions.length}</td>
                      <td className={`py-1.5 text-right font-mono ${g.expected >= 0 ? 'text-green-400' : 'text-red-400'}`}>{signed(g.expected)}</td>
                      <td className="py-1.5 text-right font-mono text-red-400">{signed(g.worst)}</td>
                      <td className="py-1.5 text-right font-mono text-green-400">{signed(g.best)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {normalised.length > 0 && (
                <p className="text-[11px] text-amber-400/80 mt-2">
                  Prices in {normalised.map((g) => `“${g.label}”`).join(', ')} sum to more than 100%, so their odds were scaled down to add up.
                </p>
              )}
            </div>
          )}

          {/* Scenarios */}
          {groups.length > 0 && (
            <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">Scenarios</h3>
              {scenarios ? (
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#111118]">
                      <tr className="text-slate-500 border-b border-[#1e1e2e]">
                        <th className="text-left pb-2 font-medium">Chance</th>
                        {groups.map((g) => (
                          <th key={g.key} className="text-center pb-2 font-medium px-2" title={g.label}>
                            {g.exclusive ? g.label.slice(0, 18) + (g.label.length > 18 ? '…' : '') : shortName(g.label)}
                          </th>
                        ))}
                        <th className="text-right pb-2 font-medium">P&L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scenarios.map((s, i) => (
                        <tr key={i} className="border-b border-[#1e1e2e] last:border-0">
                          <td className="py-1.5 text-slate-400 font-mono">{pct(s.prob)}</td>
                          {s.outcomes.map((o, j) => (
                            <td key={j} className="py-1.5 text-center">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  o === 'NO' || o === 'none of these' ? 'bg-red-500/15 text-red-400' : 'bg-green-500/15 text-green-400'
                                }`}
                              >
                                {o}
                              </span>
                            </td>
                          ))}
                          <td className={`py-1.5 text-right font-mono font-bold ${s.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>{signed(s.pnl)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  {nScenarios.toLocaleString()} combinations: too many to list. The distribution above is computed exactly
                  {dist.approximate ? ' (bucketed for display)' : ''}.
                </p>
              )}
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-slate-600 px-1">
            <Info size={12} className="mt-0.5 flex-shrink-0" />
            <p>
              Markets in the same Polymarket multi-outcome event (or a group you name) can have at most one winner, and
              positions on the same market resolve together. Different events are treated as independent; best and worst
              case hold either way, but if your events are related (e.g. a nominee and the general election), the
              chances in between will be off.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Position row ────────────────────────────────────────────────────────────

function PositionRow({
  pos,
  onChange,
  onRemove,
}: {
  pos: PortfolioPosition
  onChange: (patch: Partial<PortfolioPosition>) => void
  onRemove: () => void
}) {
  const linked = !!pos.marketId
  const pnl = markToMarket(pos)
  return (
    <div className="bg-[#09090f] border border-[#1e1e2e] rounded-lg p-3 space-y-2">
      <div className="flex items-start gap-2">
        {linked ? (
          <p className="flex-1 text-sm text-slate-200 leading-snug" title={pos.marketQuestion}>
            <Link2 size={11} className="inline mr-1 text-blue-400" />
            {pos.marketQuestion}
          </p>
        ) : (
          <input
            type="text"
            value={pos.marketQuestion}
            onChange={(e) => onChange({ marketQuestion: e.target.value })}
            placeholder="Market question..."
            className="flex-1 bg-transparent text-sm text-slate-200 placeholder-slate-700 focus:outline-none border-b border-[#1e1e2e] pb-1"
          />
        )}
        <button onClick={onRemove} className="text-slate-600 hover:text-red-400 transition-colors mt-0.5">
          <Trash2 size={13} />
        </button>
      </div>
      {pos.group && (
        <p className="text-[10px] text-violet-400 truncate" title={pos.groupLabel || ''}>
          one winner · {pos.groupLabel}
        </p>
      )}

      <div className="grid grid-cols-4 gap-2 text-xs">
        <div>
          <p className="text-slate-600 mb-1">Side</p>
          <SideToggle side={pos.side} onChange={(side) => onChange({ side })} small />
        </div>
        <div>
          <p className="text-slate-600 mb-1" title="YES price you paid (a NO position paid 100 minus this)">Entry YES ¢</p>
          <CentsInput value={pos.entryPrice} onChange={(entryPrice) => onChange({ entryPrice })} />
        </div>
        <div>
          <p className="text-slate-600 mb-1">Shares</p>
          <PlainNumber value={pos.shares} onChange={(shares) => onChange({ shares })} />
        </div>
        <div>
          <p className="text-slate-600 mb-1">Now YES ¢</p>
          {linked ? (
            <p className="py-1 text-center font-mono text-white">{cents(pos.currentPrice)}</p>
          ) : (
            <CentsInput value={pos.currentPrice} onChange={(currentPrice) => onChange({ currentPrice })} />
          )}
        </div>
      </div>

      <div className="flex justify-between text-xs">
        <span className="text-slate-600">
          if {pos.side} wins {signed(pos.shares * (1 - (pos.side === 'YES' ? pos.entryPrice : 1 - pos.entryPrice)))} · else{' '}
          {signed(-pos.shares * (pos.side === 'YES' ? pos.entryPrice : 1 - pos.entryPrice))}
        </span>
        <span className={`font-mono font-bold ${pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>{signed(pnl)}</span>
      </div>
    </div>
  )
}

// ─── Add from Polymarket ─────────────────────────────────────────────────────

function MarketSearch({ onAdd }: { onAdd: (p: Omit<PortfolioPosition, 'id'>) => void }) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 400)
    return () => clearTimeout(t)
  }, [text])

  const results = useQuery({
    queryKey: ['portfolioSearch', q],
    queryFn: () => searchMarkets(q, 8),
    enabled: q.length >= 3,
    staleTime: 30_000,
  })

  function addFrom(m: Market, side: Side) {
    const price = yesPriceOf(m) ?? 0.5
    const event = m.events?.[0]
    onAdd({
      marketQuestion: m.question,
      side,
      shares: 100,
      entryPrice: price,
      currentPrice: price,
      marketId: m.id,
      yesTokenId: asArray(m.clobTokenIds)[0],
      group: m.negRisk && event ? `event:${event.id}` : null,
      groupLabel: m.negRisk && event ? event.title : null,
    })
  }

  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
      <h3 className="text-sm font-semibold text-slate-300 mb-3">Add from Polymarket</h3>
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search markets, e.g. nomination"
          className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-violet-600/50"
        />
      </div>
      {q.length >= 3 && (
        <div className="mt-3 space-y-1.5 max-h-72 overflow-y-auto">
          {results.isFetching && <p className="text-xs text-slate-500">Searching…</p>}
          {results.isError && <p className="text-xs text-red-400">Search failed.</p>}
          {!results.isFetching && results.data?.length === 0 && <p className="text-xs text-slate-500">No open markets match.</p>}
          {results.data?.map((m) => {
            const p = yesPriceOf(m)
            return (
              <div key={m.id} className="flex items-center gap-2 bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-slate-300 truncate" title={m.question}>{m.question}</p>
                  <p className="text-[10px] text-slate-600 truncate">
                    YES {p !== null ? cents(p) : '—'}
                    {m.negRisk && m.events?.[0] ? ` · one winner in “${m.events[0].title}”` : ''}
                  </p>
                </div>
                {(['YES', 'NO'] as const).map((side) => (
                  <button
                    key={side}
                    onClick={() => addFrom(m, side)}
                    className={`flex items-center gap-0.5 px-1.5 py-1 rounded text-[10px] font-semibold ${
                      side === 'YES' ? 'bg-green-500/10 text-green-400 hover:bg-green-500/20' : 'bg-red-500/10 text-red-400 hover:bg-red-500/20'
                    }`}
                  >
                    <Plus size={9} />
                    {side}
                  </button>
                ))}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── Manual add ──────────────────────────────────────────────────────────────

function ManualAdd({ onAdd, existingGroups }: { onAdd: (p: Omit<PortfolioPosition, 'id'>) => void; existingGroups: string[] }) {
  const [question, setQuestion] = useState('')
  const [side, setSide] = useState<Side>('YES')
  const [entry, setEntry] = useState(0.5)
  const [current, setCurrent] = useState(0.5)
  const [shares, setShares] = useState(100)
  const [group, setGroup] = useState('')

  function submit() {
    if (!question.trim()) return
    const g = group.trim()
    onAdd({
      marketQuestion: question.trim(),
      side,
      shares,
      entryPrice: entry,
      currentPrice: current,
      group: g ? `manual:${g.toLowerCase()}` : null,
      groupLabel: g || null,
    })
    setQuestion('')
  }

  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-5">
      <h3 className="text-sm font-semibold text-slate-300 mb-3">Add manually</h3>
      <div className="space-y-3">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Market question..."
          className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-violet-600/50"
        />
        <div className="grid grid-cols-4 gap-2 text-xs">
          <div>
            <p className="text-slate-600 mb-1">Side</p>
            <SideToggle side={side} onChange={setSide} />
          </div>
          <div>
            <p className="text-slate-600 mb-1">Entry YES ¢</p>
            <CentsInput value={entry} onChange={setEntry} />
          </div>
          <div>
            <p className="text-slate-600 mb-1">Shares</p>
            <PlainNumber value={shares} onChange={setShares} />
          </div>
          <div>
            <p className="text-slate-600 mb-1">Now YES ¢</p>
            <CentsInput value={current} onChange={setCurrent} />
          </div>
        </div>
        <div>
          <p className="text-xs text-slate-600 mb-1">One-winner group (optional)</p>
          <input
            type="text"
            list="portfolio-groups"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            placeholder="e.g. Senate race: positions here can't both win"
            className="w-full bg-[#09090f] border border-[#1e1e2e] rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-700 focus:outline-none focus:border-violet-600/50"
          />
          <datalist id="portfolio-groups">
            {existingGroups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </div>
        <button
          onClick={submit}
          disabled={!question.trim()}
          className="w-full flex items-center justify-center gap-2 py-2.5 bg-violet-600/20 text-violet-400 border border-violet-600/30 rounded-lg text-sm font-medium hover:bg-violet-600/30 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
        >
          <Plus size={14} />
          Add Position
        </button>
      </div>
    </div>
  )
}

// ─── Inputs ──────────────────────────────────────────────────────────────────

function SideToggle({ side, onChange, small }: { side: Side; onChange: (s: Side) => void; small?: boolean }) {
  return (
    <div className="flex rounded overflow-hidden border border-[#1e1e2e]">
      {(['YES', 'NO'] as const).map((s) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          className={`flex-1 ${small ? 'py-1' : 'py-1.5'} text-xs font-semibold ${
            side === s ? (s === 'YES' ? 'bg-green-600/30 text-green-400' : 'bg-red-600/30 text-red-400') : 'text-slate-600 hover:text-slate-400'
          }`}
        >
          {s}
        </button>
      ))}
    </div>
  )
}

/** Price input in cents with decimals (0.1–99.9¢); keeps raw text while typing. */
function CentsInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const toText = (v: number) => String(Math.round(v * 1000) / 10)
  const [text, setText] = useState(toText(value))
  useEffect(() => {
    if (Math.abs(parseFloat(text) / 100 - value) > 1e-9) setText(toText(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <input
      type="number"
      step={0.1}
      min={0.1}
      max={99.9}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const v = parseFloat(e.target.value)
        if (!isNaN(v) && v > 0 && v < 100) onChange(v / 100)
      }}
      className="w-full bg-[#111118] border border-[#1e1e2e] rounded px-1.5 py-1 text-xs text-white font-mono text-center focus:outline-none focus:border-violet-600/50"
    />
  )
}

function PlainNumber({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    if (parseFloat(text) !== value) setText(String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <input
      type="number"
      min={1}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const v = parseFloat(e.target.value)
        if (!isNaN(v) && v > 0) onChange(v)
      }}
      className="w-full bg-[#111118] border border-[#1e1e2e] rounded px-1.5 py-1 text-xs text-white font-mono text-center focus:outline-none focus:border-violet-600/50"
    />
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: 'green' | 'red' | 'violet' }) {
  const color = { green: 'text-green-400', red: 'text-red-400', violet: 'text-violet-400' }[tone]
  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4 min-w-0">
      <p className="text-xs text-slate-500 mb-1 truncate" title={label}>{label}</p>
      <p className={`text-lg font-mono font-bold truncate ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-slate-600 mt-0.5 truncate">{sub}</p>}
    </div>
  )
}
