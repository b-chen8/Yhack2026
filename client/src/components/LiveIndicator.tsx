import type { ConnectionStatus } from '../hooks/useLivePrices'

const STATUS_CONFIG: Record<ConnectionStatus, { dot: string; label: string }> = {
  connected:    { dot: 'bg-green-400 animate-pulse', label: 'LIVE' },
  connecting:   { dot: 'bg-amber-400 animate-pulse', label: 'Connecting…' },
  disconnected: { dot: 'bg-slate-500',               label: 'Polling' },
  error:        { dot: 'bg-red-500',                 label: 'WS Error' },
}

export default function LiveIndicator({ status }: { status: ConnectionStatus }) {
  const { dot, label } = STATUS_CONFIG[status]
  return (
    <div className="flex items-center gap-1.5">
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      <span className="text-[10px] text-slate-500 font-mono tracking-wider">{label}</span>
    </div>
  )
}
