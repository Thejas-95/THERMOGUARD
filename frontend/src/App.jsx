import { useCallback, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './hooks/useAuth.jsx'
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
import Login from './pages/Login.jsx'

function AppRoutes() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [intro, setIntro] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nointro') ? 'done' : 'playing',
  )
  const [introKey, setIntroKey] = useState(0)

  const enter = useCallback(() => {
    if (!isAuthenticated) {
      navigate('/login', { replace: true })
    }
    setIntro('exiting')
  }, [isAuthenticated, navigate])

  const finish = useCallback(() => setIntro('done'), [])
  const replay = useCallback(() => {
    setIntroKey((k) => k + 1)
    setIntro('playing')
  }, [])

  return (
    <>
      <div inert={intro === 'playing' ? true : undefined} aria-hidden={intro === 'playing' ? true : undefined}>
        <Routes>
          <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <Login />} />
          <Route
            element={
              isAuthenticated ? (
                <TelemetryProvider>
                  <AppShell onReplayIntro={replay} />
                </TelemetryProvider>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          >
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
    </>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
