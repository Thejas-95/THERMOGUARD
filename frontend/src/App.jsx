import { useCallback, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { TelemetryProvider } from './hooks/useTelemetry.jsx'
import { AppShell } from './components/layout/AppShell.jsx'
import { IntroSequence } from './components/animations/IntroSequence.jsx'
import Overview from './pages/Overview.jsx'
import RackIntelligence from './pages/RackIntelligence.jsx'
import ThermalHeatmap from './pages/ThermalHeatmap.jsx'
import Predictions from './pages/Predictions.jsx'
import CoolingOptimization from './pages/CoolingOptimization.jsx'
import EnergyAnalytics from './pages/EnergyAnalytics.jsx'
import Settings from './pages/Settings.jsx'

export default function App() {
  const [intro, setIntro] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nointro') ? 'done' : 'playing',
  )
  const [introKey, setIntroKey] = useState(0)

  const enter = useCallback(() => setIntro('exiting'), [])
  const finish = useCallback(() => setIntro('done'), [])
  const replay = useCallback(() => {
    setIntroKey((k) => k + 1)
    setIntro('playing')
  }, [])

  return (
    <TelemetryProvider>
      <div inert={intro === 'playing' ? true : undefined} aria-hidden={intro === 'playing' ? true : undefined}>
        <Routes>
          <Route element={<AppShell onReplayIntro={replay} />}>
            <Route index element={<Overview />} />
            <Route path="racks" element={<RackIntelligence />} />
            <Route path="heatmap" element={<ThermalHeatmap />} />
            <Route path="predictions" element={<Predictions />} />
            <Route path="cooling" element={<CoolingOptimization />} />
            <Route path="energy" element={<EnergyAnalytics />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </div>
      {intro !== 'done' && <IntroSequence key={introKey} exiting={intro === 'exiting'} onEnter={enter} onExited={finish} />}
    </TelemetryProvider>
  )
}
