import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Alerts from './pages/Alerts'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})

function Placeholder({ name }: { name: string }) {
  return (
    <div style={{ padding: 32 }}>
      <h2 style={{ color: 'var(--color-ink-strong)' }}>{name}</h2>
      <p style={{ color: 'var(--color-muted)', marginTop: 8 }}>Not yet implemented.</p>
    </div>
  )
}

function ProtectedLayout() {
  const { token } = useAuth()
  if (!token) return <Navigate to="/login" replace />
  return <Layout><Outlet /></Layout>
}

function AuthRedirect({ children }: { children: React.ReactNode }) {
  const { token } = useAuth()
  if (token) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthRedirect><Login /></AuthRedirect>} />

      <Route element={<ProtectedLayout />}>
        <Route path="/"                                element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard"                       element={<Placeholder name="Dashboard" />} />
        <Route path="/alerts"                          element={<Alerts />} />
        <Route path="/incidents"                       element={<Placeholder name="Incidents" />} />
        <Route path="/incidents/:id"                   element={<Placeholder name="Incident Detail" />} />
        <Route path="/investigation/:incidentId"       element={<Placeholder name="AI Investigation" />} />
        <Route path="/incidents/:id/runbook"           element={<Placeholder name="Runbook" />} />
        <Route path="/incidents/:id/slack"             element={<Placeholder name="Slack View" />} />
        <Route path="/incidents/:id/retrospective"     element={<Placeholder name="Retrospective" />} />
        <Route path="/integrations"                    element={<Placeholder name="Integrations" />} />
        <Route path="/settings"                        element={<Placeholder name="Settings" />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
