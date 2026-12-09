import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { vi } from 'vitest'

// Test double for `@/lib/supabase`: only the auth surface the feature uses, plus `from`/`rpc` spies so
// tests can prove no data request happens for a refused account (PROM-AC4). Patched at the module boundary.

type Listener = (event: AuthChangeEvent, session: Session | null) => void

export const ADMIN_EMAIL = 'admin@example.test'

/** The session of the test admin: `app_metadata.role` is what the gate reads (UISET-AC8). */
const ADMIN_APP_METADATA = { provider: 'email', role: 'admin' }

/**
 * `appMetadata` defaults to the admin role for ADMIN_EMAIL and to none for any other email, so tests that only
 * pass an email keep their meaning; pass it explicitly to test the role itself.
 */
export function makeSession(email: string | undefined, appMetadata?: Record<string, unknown>): Session {
  const app_metadata = appMetadata ?? (email === ADMIN_EMAIL ? ADMIN_APP_METADATA : { provider: 'email' })
  return { access_token: 't', refresh_token: 'r', user: { id: 'user-1', email, app_metadata } } as unknown as Session
}

const listeners = new Set<Listener>()

export const fakeSupabase = {
  /** What the next subscriber receives as INITIAL_SESSION (the persisted session). */
  initialSession: null as Session | null,
  from: vi.fn(),
  rpc: vi.fn(),
  auth: {
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listeners.add(cb)
      queueMicrotask(() => cb('INITIAL_SESSION', fakeSupabase.initialSession))
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }
    }),
  },
  emit(event: AuthChangeEvent, session: Session | null) {
    for (const cb of [...listeners]) cb(event, session)
  },
  reset() {
    listeners.clear()
    fakeSupabase.initialSession = null
    fakeSupabase.from.mockReset()
    fakeSupabase.rpc.mockReset()
    fakeSupabase.auth.signInWithPassword.mockReset()
    fakeSupabase.auth.signOut.mockReset().mockImplementation(async () => {
      fakeSupabase.emit('SIGNED_OUT', null)
      return { error: null }
    })
  },
}
