import { z } from 'zod'

export const DEFAULT_AFTER_LOGIN = '/prompts'

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email')
    .pipe(z.email('Enter a valid email')),
  password: z.string().min(1, 'Enter your password'),
})
export type LoginValues = z.infer<typeof loginSchema>

/**
 * Validates a remembered `next` path (PROM-AC5): only an in-app path starting with a single `/` passes.
 * Rejects `//host`, `/\host`, any backslash, control characters (browsers strip tab/newline, which could turn
 * `/<tab>/host` into `//host`), absolute URLs and `javascript:`. Anything else falls back to `/prompts`.
 */
export function safeNext(next: string | null | undefined): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//')) return DEFAULT_AFTER_LOGIN
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return DEFAULT_AFTER_LOGIN
  return next
}

/**
 * Admin gate (PROM-AC4, UISET-AC8): the account carries `app_metadata.role === 'admin'`. `app_metadata` is writable
 * only with the Supabase secret key (`npm run admin:create`), never by the user, unlike `user_metadata`. The email
 * is not consulted. Fails closed on anything else, including a missing user. Still UX only: isolation is RLS.
 */
export function isAdminUser(user: { email?: string; app_metadata?: unknown } | null | undefined): boolean {
  const meta = user?.app_metadata
  return typeof meta === 'object' && meta !== null && (meta as { role?: unknown }).role === 'admin'
}
