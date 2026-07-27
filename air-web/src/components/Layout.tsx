import { useNavigate, useLocation, Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'

const NAV = [
  { path: '/dashboard',   label: 'Dashboard'       },
  { path: '/alerts',      label: 'Alerts'           },
  { path: '/incidents',   label: 'Incidents'        },
  { path: '/investigation', label: 'AI Investigation' },
]

const NAV_IC_ONLY = [
  { path: '/integrations', label: 'Integrations' },
  { path: '/settings',     label: 'Settings'     },
]

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const items = user?.role === 'INCIDENT_COMMANDER' ? [...NAV, ...NAV_IC_ONLY] : NAV

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh', fontFamily: 'var(--font-sans)' }}>
      {/* Sidebar */}
      <nav style={{
        width: 224,
        flexShrink: 0,
        background: 'var(--blue-deep)',
        display: 'flex',
        flexDirection: 'column',
        position: 'sticky',
        top: 0,
        height: '100vh',
        overflowY: 'auto',
      }}>
        {/* Brand */}
        <div style={{ padding: '24px 20px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', marginBottom: 4 }}>
            AMERICAN EXPRESS
          </div>
          <div style={{ color: 'var(--white)', fontSize: 20, fontWeight: 500, letterSpacing: '-0.01em' }}>
            AIR
          </div>
          <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 11, marginTop: 2 }}>
            Agentic Incident Response
          </div>
        </div>

        {/* Nav links */}
        <div style={{ flex: 1, padding: '10px 8px' }}>
          {items.map(item => {
            const active = pathname === item.path || pathname.startsWith(item.path + '/')
            return (
              <Link
                key={item.path}
                to={item.path}
                style={{
                  display: 'block',
                  padding: '9px 12px',
                  borderRadius: 6,
                  marginBottom: 2,
                  fontSize: 14,
                  fontWeight: active ? 500 : 400,
                  color: active ? 'var(--white)' : 'rgba(255,255,255,0.6)',
                  background: active ? 'rgba(255,255,255,0.12)' : 'transparent',
                  textDecoration: 'none',
                  transition: 'background 0.12s, color 0.12s',
                }}
                onMouseEnter={e => {
                  if (!active) (e.currentTarget as HTMLAnchorElement).style.background = 'rgba(255,255,255,0.07)'
                }}
                onMouseLeave={e => {
                  if (!active) (e.currentTarget as HTMLAnchorElement).style.background = 'transparent'
                }}
              >
                {item.label}
              </Link>
            )
          })}
        </div>

        {/* User footer */}
        <div style={{ padding: '14px 20px 20px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: 500, marginBottom: 2 }}>
            {user?.name}
          </div>
          <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12 }}>
            {user?.role === 'INCIDENT_COMMANDER' ? 'Incident Commander' : 'SRE Engineer'}
          </div>
          <button
            onClick={handleLogout}
            style={{
              marginTop: 12,
              width: '100%',
              padding: '7px 0',
              background: 'transparent',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 5,
              color: 'rgba(255,255,255,0.6)',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            Sign out
          </button>
        </div>
      </nav>

      {/* Main */}
      <main style={{ flex: 1, background: 'var(--color-surface-soft)', minHeight: '100vh', overflow: 'auto' }}>
        {children}
      </main>
    </div>
  )
}
