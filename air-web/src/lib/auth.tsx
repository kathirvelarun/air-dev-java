import { createContext, useContext, useState } from 'react'

export interface AuthUser {
  id: string
  name: string
  role: 'SRE_ENGINEER' | 'INCIDENT_COMMANDER'
}

interface AuthContextValue {
  user: AuthUser | null
  token: string | null
  login: (token: string, user: AuthUser) => void
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

function loadStoredAuth(): { token: string | null; user: AuthUser | null } {
  const token = localStorage.getItem('air_token')
  const raw = localStorage.getItem('air_user')
  const user = raw ? (JSON.parse(raw) as AuthUser) : null
  return { token, user }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const stored = loadStoredAuth()
  const [token, setToken] = useState<string | null>(stored.token)
  const [user, setUser]   = useState<AuthUser | null>(stored.user)

  function login(newToken: string, newUser: AuthUser) {
    localStorage.setItem('air_token', newToken)
    localStorage.setItem('air_user', JSON.stringify(newUser))
    setToken(newToken)
    setUser(newUser)
  }

  function logout() {
    localStorage.removeItem('air_token')
    localStorage.removeItem('air_user')
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, token, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
