import { useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth, AuthUser } from '../lib/auth'

interface LoginResponse {
  access_token: string
  user: AuthUser
}

export default function Login() {
  const { login } = useAuth()
  const navigate   = useNavigate()

  const [email,    setEmail]    = useState('sre@air.dev')
  const [password, setPassword] = useState('password')
  const [role,     setRole]     = useState<'SRE_ENGINEER' | 'INCIDENT_COMMANDER'>('SRE_ENGINEER')
  const [error,    setError]    = useState<string | null>(null)
  const [loading,  setLoading]  = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await api.post<LoginResponse>('/auth/login', { email, password, role })
      login(res.access_token, res.user)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--blue-deep)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 'var(--space-md)',
    }}>
      {/* Brand header */}
      <div style={{ textAlign: 'center', marginBottom: 'var(--space-lg)', color: 'var(--white)' }}>
        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.12em', opacity: 0.7, marginBottom: 6 }}>
          AMERICAN EXPRESS
        </div>
        <div style={{ fontSize: 28, fontWeight: 500, letterSpacing: '-0.01em' }}>AIR</div>
        <div style={{ fontSize: 'var(--text-body-sm)', opacity: 0.65, marginTop: 4 }}>
          Agentic Incident Response
        </div>
      </div>

      {/* Card */}
      <div style={{
        background: 'var(--white)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-card)',
        padding: 'var(--space-xl)',
        width: '100%',
        maxWidth: 400,
      }}>
        <h1 style={{ margin: '0 0 var(--space-md)', fontSize: 'var(--text-title-md)', fontWeight: 'var(--weight-medium)', color: 'var(--color-ink-strong)' }}>
          Sign in
        </h1>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-base)' }}>
          <label style={labelStyle}>
            Email
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              style={inputStyle}
              autoComplete="email"
            />
          </label>

          <label style={labelStyle}>
            Password
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              style={inputStyle}
              autoComplete="current-password"
            />
          </label>

          <label style={labelStyle}>
            Sign in as
            <select
              value={role}
              onChange={e => setRole(e.target.value as typeof role)}
              style={inputStyle}
            >
              <option value="SRE_ENGINEER">SRE Engineer</option>
              <option value="INCIDENT_COMMANDER">Incident Commander</option>
            </select>
          </label>

          {error && (
            <div style={{ color: 'var(--color-error)', fontSize: 'var(--text-caption)', padding: '8px 12px', background: '#fff0f0', borderRadius: 'var(--radius-sm)', border: '1px solid #fcc' }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} style={buttonStyle(loading)}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p style={{ marginTop: 'var(--space-md)', fontSize: 'var(--text-caption)', color: 'var(--color-muted)', textAlign: 'center' }}>
          Demo credentials pre-filled &mdash; password is <code style={{ fontFamily: 'var(--font-mono)' }}>password</code>
        </p>
      </div>
    </div>
  )
}

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 'var(--text-body-sm)',
  fontWeight: 500,
  color: 'var(--color-body)',
}

const inputStyle: React.CSSProperties = {
  padding: '10px var(--space-sm)',
  border: '1px solid var(--color-hairline)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 'var(--text-body-md)',
  color: 'var(--color-body)',
  background: 'var(--white)',
  outline: 'none',
  transition: 'border-color 0.15s',
}

const buttonStyle = (loading: boolean): React.CSSProperties => ({
  marginTop: 'var(--space-xs)',
  padding: '12px',
  background: loading ? 'var(--color-primary-hover)' : 'var(--color-primary)',
  color: 'var(--white)',
  border: 'none',
  borderRadius: 'var(--radius-sm)',
  fontSize: 'var(--text-button)',
  fontWeight: 'var(--weight-medium)',
  cursor: loading ? 'not-allowed' : 'pointer',
  transition: 'background 0.15s',
})
