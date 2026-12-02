/**
 * Maps Supabase / PostgREST / Postgres errors to user copy (system-design Contracts, `toUserMessage`).
 * Pure: reads only `code`, `status`, `message`, `name` of whatever was thrown or returned.
 */

export type ErrorKind = 'duplicate' | 'protected' | 'forbidden' | 'sessionExpired' | 'network' | 'unknown'

export const NETWORK_MESSAGE = "Can't reach Supabase. Check your connection and try again."

const MESSAGES: Record<Exclude<ErrorKind, 'unknown'>, string> = {
  duplicate: 'Category already exists',
  protected: "Other can't be changed",
  forbidden: "You don't have permission to do that.",
  sessionExpired: 'Session expired. Sign in again.',
  network: NETWORK_MESSAGE,
}

export const GENERIC_MESSAGE = 'Something went wrong. Try again.'

type ErrorLike = { code?: unknown; status?: unknown; message?: unknown; name?: unknown; details?: unknown; hint?: unknown }

const asText = (value: unknown) => (typeof value === 'string' ? value : '')

/** `fetch` rejects with these when the request never got a response (offline, DNS, CORS, server down). */
const NETWORK_TEXT = /failed to fetch|fetch failed|networkerror|network request failed|load failed|network error/i

export function classifyError(err: unknown): ErrorKind {
  if (err === null || typeof err !== 'object') return 'unknown'
  const e = err as ErrorLike
  const code = asText(e.code)
  const message = asText(e.message)
  const name = asText(e.name)
  const status = typeof e.status === 'number' ? e.status : undefined

  // The only unique indexes besides primary keys are on categories (name per user, one system row).
  if (code === '23505') return 'duplicate'
  // ADR-0005: the protect trigger raises P0001 with this message; the hint/details may carry it instead.
  if (code === 'P0001' && /system_category_protected/.test(`${message} ${asText(e.details)} ${asText(e.hint)}`)) {
    return 'protected'
  }
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303' || /jwt expired/i.test(message)) {
    return 'sessionExpired'
  }
  // 42501: RLS or privilege refusal; 403 is the same refusal seen through the HTTP status.
  if (code === '42501' || status === 403) return 'forbidden'
  if (err instanceof TypeError || name === 'AuthRetryableFetchError' || (!code && NETWORK_TEXT.test(message))) {
    return 'network'
  }
  return 'unknown'
}

/** User-facing text for any thrown or returned error; `fallback` is the copy for an unclassified one. */
export function toUserMessage(err: unknown, fallback: string = GENERIC_MESSAGE): string {
  const kind = classifyError(err)
  return kind === 'unknown' ? fallback : MESSAGES[kind]
}
