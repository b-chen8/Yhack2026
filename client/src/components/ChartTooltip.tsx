interface TooltipPayloadEntry {
  name: string
  value: number
  color: string
}

interface ChartTooltipProps {
  active?: boolean
  payload?: TooltipPayloadEntry[]
  label?: string | number
  labelFormatter?: (label: string | number) => string
  valueFormatter?: (value: number, name: string) => string
}

export default function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null

  const displayLabel = labelFormatter ? labelFormatter(label ?? '') : label

  return (
    <div className="bg-[#1a1a2e] border border-[#2e2e4e] rounded-lg p-3 shadow-xl text-xs">
      {displayLabel !== undefined && (
        <p className="text-slate-400 mb-2 font-medium">{displayLabel}</p>
      )}
      {payload.map((entry, i) => (
        <div key={i} className="flex items-center gap-2 mb-1 last:mb-0">
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-slate-300">{entry.name}:</span>
          <span className="font-mono font-medium" style={{ color: entry.color }}>
            {valueFormatter ? valueFormatter(entry.value, entry.name) : entry.value}
          </span>
        </div>
      ))}
    </div>
  )
}
