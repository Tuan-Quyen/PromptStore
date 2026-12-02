import { createContext, useContext } from 'react'

export type AuthUser = { id: string; email: string }

/** `loading` until the persisted session has been read; only `admin` may see protected content. */
export type AuthStatus = 'loading' | 'signedOut' | 'admin'

export type AuthError = 'invalid_credentials' | 'network' | 'not_allowed' | 'unknown'

export type AuthContextValue = {
  status: AuthStatus
  user: AuthUser | null
  /** Why the last sign-in or session restore was refused; shown on the login page. */
  error: AuthError | null
  /** Resolves true only when an admin session is now active; otherwise `error` says why. */
  signIn: (email: string, password: string) => Promise<boolean>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
