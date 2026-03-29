import { NavLink } from 'react-router-dom'
import { BarChart2, TrendingUp, Shield, Layers, LineChart, Activity } from 'lucide-react'

const navItems = [
  { to: '/', icon: Activity, label: 'Dashboard', exact: true },
  { to: '/markets', icon: BarChart2, label: 'Markets' },
  { to: '/pnl', icon: TrendingUp, label: 'P&L Calculator' },
  { to: '/hedge', icon: Shield, label: 'Hedge Tool' },
  { to: '/scenario', icon: LineChart, label: 'Scenario Analysis' },
  { to: '/portfolio', icon: Layers, label: 'Portfolio' },
]

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen bg-[#09090f] overflow-hidden">
      {/* Sidebar */}
      <aside className="w-60 bg-[#111118] border-r border-[#1e1e2e] flex flex-col flex-shrink-0">
        {/* Logo */}
        <div className="p-5 border-b border-[#1e1e2e]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-violet-600 rounded-lg flex items-center justify-center">
              <Activity size={16} className="text-white" />
            </div>
            <div>
              <span className="font-bold text-white text-lg leading-none">PolyLens</span>
              <p className="text-[10px] text-slate-500 mt-0.5">Advanced Analytics</p>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {navItems.map(({ to, icon: Icon, label, exact }) => (
            <NavLink
              key={to}
              to={to}
              end={exact}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all ${
                  isActive
                    ? 'bg-violet-600/20 text-violet-400 font-medium'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`
              }
            >
              <Icon size={16} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-4 border-t border-[#1e1e2e]">
          <p className="text-[11px] text-slate-600">Powered by Polymarket API</p>
          <p className="text-[10px] text-slate-700 mt-0.5">YHack 2026</p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        {children}
      </main>
    </div>
  )
}
