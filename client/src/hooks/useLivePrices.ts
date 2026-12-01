import { useEffect, useRef, useState, useCallback } from 'react'
import axios from 'axios'

const WS_URL = 'wss://ws-subscriptions-clob.polymarket.com/ws/market'
const POLL_INTERVAL_MS = 12000 // poll every 12s when WS is not connected
const PING_INTERVAL_MS = 10000 // Polymarket drops idle sockets; it expects a text "PING"
// Polymarket's displayed price: bid/ask midpoint, or last trade if the spread is wider than this
const MAX_MID_SPREAD = 0.1

type Level = { price: string }

function validPrice(p: number) {
  return !isNaN(p) && p > 0 && p <= 1
}

/** Best bid/ask from a full book snapshot (levels aren't guaranteed to be sorted). */
function bestOf(bids: Level[] = [], asks: Level[] = []) {
  const b = bids.map((l) => parseFloat(l.price)).filter(validPrice)
  const a = asks.map((l) => parseFloat(l.price)).filter(validPrice)
  return { bid: b.length ? Math.max(...b) : NaN, ask: a.length ? Math.min(...a) : NaN }
}

export interface LivePrice {
  tokenId: string
  price: number
  side: 'BUY' | 'SELL'
  timestamp: number
}

interface UsePolymarketWSOptions {
  tokenIds: string[]
  enabled?: boolean
}

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

export function useLivePrices({ tokenIds, enabled = true }: UsePolymarketWSOptions) {
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pingTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const tokenIdsRef = useRef(tokenIds)
  // Assets whose spread is too wide for a midpoint: these follow last trade instead
  const wideSpread = useRef<Set<string>>(new Set())

  // Keep ref in sync so reconnect logic uses latest token list
  useEffect(() => {
    tokenIdsRef.current = tokenIds
  }, [tokenIds])

  const connect = useCallback(() => {
    if (!enabled || tokenIdsRef.current.length === 0) return
    if (wsRef.current?.readyState === WebSocket.OPEN) return

    setStatus('connecting')
    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setStatus('connected')
      // Subscribe to the market channel for all token IDs
      ws.send(JSON.stringify({ type: 'market', assets_ids: tokenIdsRef.current }))
      pingTimer.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send('PING')
      }, PING_INTERVAL_MS)
    }

    ws.onmessage = (event) => {
      let data: unknown
      try {
        data = JSON.parse(event.data)
      } catch {
        return // "PONG" keepalive replies aren't JSON
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped feed; fields checked below
      const events = (Array.isArray(data) ? data : [data]) as any[]
      const updates: Record<string, number> = {}

      // Midpoint when the spread is tight; otherwise remember to follow last trade
      const applyQuote = (assetId: string, bid: number, ask: number) => {
        if (!assetId || !validPrice(bid) || !validPrice(ask)) return
        if (ask - bid <= MAX_MID_SPREAD) {
          wideSpread.current.delete(assetId)
          updates[assetId] = Math.round(((bid + ask) / 2) * 10000) / 10000
        } else {
          wideSpread.current.add(assetId)
        }
      }

      for (const ev of events) {
        switch (ev?.event_type) {
          case 'book': {
            // Full snapshot on subscribe: { asset_id, bids: [{price,size}], asks: [...] }
            const { bid, ask } = bestOf(ev.bids, ev.asks)
            applyQuote(ev.asset_id, bid, ask)
            break
          }
          case 'price_change':
            // { market, price_changes: [{ asset_id, best_bid, best_ask, ... }] }
            // (each entry's `price` is the order level that changed, not the market price)
            for (const pc of ev.price_changes ?? []) {
              applyQuote(pc.asset_id, parseFloat(pc.best_bid), parseFloat(pc.best_ask))
            }
            break
          case 'last_trade_price': {
            const p = parseFloat(ev.price)
            if (wideSpread.current.has(ev.asset_id) && validPrice(p)) updates[ev.asset_id] = p
            break
          }
        }
      }

      if (Object.keys(updates).length > 0) {
        setPrices((prev) => ({ ...prev, ...updates }))
      }
    }

    ws.onerror = () => {
      setStatus('error')
    }

    ws.onclose = () => {
      if (pingTimer.current) clearInterval(pingTimer.current)
      setStatus('disconnected')
      wsRef.current = null
      // Auto-reconnect after 5s
      reconnectTimer.current = setTimeout(connect, 5000)
    }
  }, [enabled])

  useEffect(() => {
    if (enabled && tokenIds.length > 0) {
      connect()
    }
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current)
      if (pingTimer.current) clearInterval(pingTimer.current)
      const ws = wsRef.current
      if (ws) {
        ws.onclose = null // intentional close: don't schedule a reconnect
        ws.close()
      }
      wsRef.current = null
    }
  }, [enabled, connect, tokenIds.join(',')])  // reconnect if token list changes

  // Polling fallback — kicks in when WS is disconnected or errored
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (!enabled || tokenIds.length === 0) return

    const doPoll = async () => {
      // Only poll if WS isn't connected
      if (wsRef.current?.readyState === WebSocket.OPEN) return
      try {
        const res = await axios.get<Record<string, number>>('/api/markets/prices', {
          params: { tokenIds: tokenIds.slice(0, 30).join(',') },
        })
        if (res.data && typeof res.data === 'object') {
          setPrices((prev) => ({ ...prev, ...res.data }))
        }
      } catch {
        // ignore polling errors
      }
    }

    doPoll() // immediate first fetch
    pollTimer.current = setInterval(doPoll, POLL_INTERVAL_MS)
    return () => { if (pollTimer.current) clearInterval(pollTimer.current) }
  }, [enabled, tokenIds.join(',')])

  const getPrice = useCallback(
    (tokenId: string) => prices[tokenId] ?? null,
    [prices]
  )

  return { prices, status, getPrice }
}
