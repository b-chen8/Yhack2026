import { useEffect, useRef, useState, useCallback } from 'react'
import axios from 'axios'

const WS_URL = 'wss://ws-subscriptions-clob.polymarket.com/ws/'
const POLL_INTERVAL_MS = 12000 // poll every 12s when WS is not connected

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
  const tokenIdsRef = useRef(tokenIds)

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
      // Subscribe to market channel for all token IDs
      const msg = JSON.stringify({
        auth: {},
        type: 'subscribe',
        channel: 'market',
        markets: tokenIdsRef.current,
      })
      ws.send(msg)
    }

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)

        // Handle array of events
        const events = Array.isArray(data) ? data : [data]
        const updates: Record<string, number> = {}

        for (const ev of events) {
          // Price book event: { asset_id, price, side, ... }
          if (ev.asset_id && ev.price) {
            const p = parseFloat(ev.price)
            if (!isNaN(p) && p > 0 && p <= 1) {
              updates[ev.asset_id] = p
            }
          }
          // Trade event: { market, price, ... }
          if (ev.market && ev.price && !ev.asset_id) {
            const p = parseFloat(ev.price)
            if (!isNaN(p) && p > 0 && p <= 1) {
              updates[ev.market] = p
            }
          }
        }

        if (Object.keys(updates).length > 0) {
          setPrices((prev) => ({ ...prev, ...updates }))
        }
      } catch {
        // ignore parse errors
      }
    }

    ws.onerror = () => {
      setStatus('error')
    }

    ws.onclose = () => {
      setStatus('disconnected')
      wsRef.current = null
      // Auto-reconnect after 5s
      if (enabled) {
        reconnectTimer.current = setTimeout(connect, 5000)
      }
    }
  }, [enabled])

  useEffect(() => {
    if (enabled && tokenIds.length > 0) {
      connect()
    }
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current)
      wsRef.current?.close()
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
