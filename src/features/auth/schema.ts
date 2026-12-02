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

/** SHA-256 hex of the trimmed, lower-cased email: the form vite.config.ts injects, so the email never ships. */
export async function hashEmail(email: string): Promise<string> {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase())
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Admin gate (PROM-AC4): the user's email, hashed, must equal the configured admin hash (case-insensitive,
 * trimmed). Fails closed: a missing or blank value on either side, or a hashing failure (no `crypto.subtle`
 * outside a secure context), is never admin.
 */
export async function isAdminEmail(
  email: string | null | undefined,
  adminEmailSha256: string | null | undefined,
): Promise<boolean> {
  const user = email?.trim()
  const admin = adminEmailSha256?.trim().toLowerCase()
  if (!user || !admin) return false
  try {
    return (await hashEmail(user)) === admin
  } catch {
    return false
  }
}
