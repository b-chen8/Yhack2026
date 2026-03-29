import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import Markets from './pages/Markets'
import PnLCalculator from './pages/PnLCalculator'
import HedgeTool from './pages/HedgeTool'
import Portfolio from './pages/Portfolio'
import ScenarioAnalysis from './pages/ScenarioAnalysis'

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/markets" element={<Markets />} />
        <Route path="/pnl" element={<PnLCalculator />} />
        <Route path="/hedge" element={<HedgeTool />} />
        <Route path="/portfolio" element={<Portfolio />} />
        <Route path="/scenario" element={<ScenarioAnalysis />} />
      </Routes>
    </Layout>
  )
}
