import clsx from 'clsx'

interface StatCardProps {
  label: string
  value: string | number
  sub?: string
  positive?: boolean
  negative?: boolean
  mono?: boolean
}

export default function StatCard({ label, value, sub, positive, negative, mono }: StatCardProps) {
  return (
    <div className="bg-[#111118] border border-[#1e1e2e] rounded-xl p-4">
      <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">{label}</p>
      <p
        className={clsx(
          'text-xl font-semibold',
          mono && 'font-mono',
          positive && 'text-green-400',
          negative && 'text-red-400',
          !positive && !negative && 'text-white'
        )}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-slate-600 mt-1">{sub}</p>}
    </div>
  )
}
