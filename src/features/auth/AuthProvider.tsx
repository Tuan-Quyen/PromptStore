import { isAuthApiError, isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getEnv } from '@/lib/env'
import * as api from './api'
import { isAdminEmail } from './schema'
import { AuthContext, type AuthContextValue, type AuthError, type AuthUser } from './useAuth'

type State = { status: 'loading' } | { status: 'signedOut' } | { status: 'admin'; user: AuthUser }

function toAuthError(err: unknown): AuthError {
  if (isAuthRetryableFetchError(err)) return 'network'
  if (isAuthApiError(err) && (err.code === 'invalid_credentials' || err.status === 400)) return 'invalid_credentials'
  if (err instanceof TypeError) return 'network'
  return 'unknown'
}

/** Clearing a refused session must never throw into the UI; the local state is already signed out. */
async function signOutQuietly() {
  try {
    await api.signOut()
  } catch {
    // Nothing to recover: the gate has already refused the session in memory.
  }
}

/**
 * Owns the session and the admin gate (PROM-AC2, AC4, AC6, AC7). A session whose email is not
 * ADMIN_EMAIL (compared as a SHA-256 hash) is signed out at once and never reaches `admin`, so nothing protected renders
 * and no data request is made for it. Supabase persists and refreshes the session itself.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [error, setError] = useState<AuthError | null>(null)
  // Event-handler bookkeeping, never read during render.
  const wasAdmin = useRef(false)
  // Hashing is async: only the latest session event may apply, so a slow check cannot overwrite newer state.
  const latestEvent = useRef(0)
  const userInitiatedSignOut = useRef(false)

  const applySession = useCallback(async (session: Session | null) => {
    const eventId = ++latestEvent.current
    const isAdmin = session ? await isAdminEmail(session.user.email, getEnv().adminEmailSha256) : false
    if (eventId !== latestEvent.current) return
    if (session && isAdmin) {
      wasAdmin.current = true
      setState({ status: 'admin', user: { id: session.user.id, email: session.user.email! } })
      return
    }
    const expired = wasAdmin.current && !userInitiatedSignOut.current
    wasAdmin.current = false
    setState({ status: 'signedOut' })
    if (session) {
      // Valid Supabase user, wrong account: refuse it. Deferred because Supabase warns against calling
      // its own methods from inside the onAuthStateChange callback (deadlock).
      setError('not_allowed')
      setTimeout(() => void signOutQuietly(), 0)
    } else if (expired) {
      // Refresh failed or the session was revoked elsewhere (PROM-AC7); RequireAdmin keeps the path in `next`.
      toast.error('Session expired. Sign in again.')
    }
  }, [])

  useEffect(() => api.onAuthChange((_event, session) => void applySession(session)), [applySession])

  const signIn = useCallback(
    async (email: string, password: string) => {
      setError(null)
      try {
        const user = await api.signIn(email.trim(), password)
        const isAdmin = await isAdminEmail(user.email, getEnv().adminEmailSha256)
        latestEvent.current++
        if (!isAdmin) {
          wasAdmin.current = false
          setState({ status: 'signedOut' })
          setError('not_allowed')
          await signOutQuietly()
          return false
        }
        wasAdmin.current = true
        setState({ status: 'admin', user: { id: user.id, email: user.email! } })
        return true
      } catch (err) {
        setError(toAuthError(err))
        return false
      }
    },
    [],
  )

  const signOut = useCallback(async () => {
    // Invalidate any pending admin hash so it cannot restore `admin` after this sign-out.
    latestEvent.current++
    userInitiatedSignOut.current = true
    try {
      await signOutQuietly()
      wasAdmin.current = false
      setState({ status: 'signedOut' })
    } finally {
      userInitiatedSignOut.current = false
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      status: state.status,
      user: state.status === 'admin' ? state.user : null,
      error,
      signIn,
      signOut,
    }),
    [state, error, signIn, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
