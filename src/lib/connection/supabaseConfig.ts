import { z } from 'zod'
import { getBuildDefaults } from '@/lib/env'

/** Browser storage key of the connection saved by Settings (ADR-0011). */
export const SUPABASE_STORAGE_KEY = 'promptstore.supabase'
export const PROBE_TIMEOUT_MS = 10_000
const MAX_KEY_LENGTH = 512

export type SupabaseConfig = { url: string; publishableKey: string }
export type ResolvedSupabaseConfig = SupabaseConfig & { source: 'saved' | 'default' }

export type ValidationCode = 'invalid_url' | 'host_not_allowed' | 'empty_key' | 'key_too_long' | 'secret_key'
export type ValidationResult =
  | { ok: true; config: SupabaseConfig }
  | { ok: false; field: 'url' | 'publishableKey'; code: ValidationCode; allowedHost?: string }

/** Normalised origin of an https project URL (or http on localhost in the dev build); `null` when not acceptable. */
function parseProjectUrl(raw: string): string | null {
  const value = raw.trim()
  if (value.includes('?') || value.includes('#')) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.pathname !== '/' || parsed.username !== '' || parsed.password !== '') return null
  if (parsed.protocol === 'https:') return parsed.origin
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  if (parsed.protocol === 'http:' && isLocal && parsed.port !== '' && import.meta.env.DEV) return parsed.origin
  return null
}

/** A JWT whose payload says `role: service_role`; anything that does not decode is just "not a JWT". */
function isServiceRoleJwt(key: string): boolean {
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload: unknown = JSON.parse(atob(base64))
    return typeof payload === 'object' && payload !== null && (payload as { role?: unknown }).role === 'service_role'
  } catch {
    return false
  }
}

/** Hosted build with a build default: the only host the CSP allows (ADR-0011). `null` = no pin. */
function pinnedHost(): string | null {
  if (__BRIDGE_ENABLED__) return null
  const defaults = getBuildDefaults()
  const origin = defaults ? parseProjectUrl(defaults.supabaseUrl) : null
  return origin ? new URL(origin).host : null
}

/** Pure checks only; never touches the network. Order: URL shape, hosted host rule, then key. */
export function validateConnection(input: { url: string; publishableKey: string }): ValidationResult {
  const url = parseProjectUrl(input.url)
  if (!url) return { ok: false, field: 'url', code: 'invalid_url' }
  const allowedHost = pinnedHost()
  if (allowedHost && new URL(url).host !== allowedHost) {
    return { ok: false, field: 'url', code: 'host_not_allowed', allowedHost }
  }
  const publishableKey = input.publishableKey.trim()
  if (publishableKey === '') return { ok: false, field: 'publishableKey', code: 'empty_key' }
  if (publishableKey.length > MAX_KEY_LENGTH) return { ok: false, field: 'publishableKey', code: 'key_too_long' }
  if (publishableKey.startsWith('sb_secret_') || isServiceRoleJwt(publishableKey)) {
    return { ok: false, field: 'publishableKey', code: 'secret_key' }
  }
  return { ok: true, config: { url, publishableKey } }
}

const storedSchema = z.object({ url: z.string(), publishableKey: z.string() })

function readSaved(): SupabaseConfig | null {
  try {
    const raw = localStorage.getItem(SUPABASE_STORAGE_KEY)
    if (raw === null) return null
    const stored = storedSchema.safeParse(JSON.parse(raw))
    if (!stored.success) return null
    const result = validateConnection(stored.data)
    return result.ok ? result.config : null
  } catch {
    return null
  }
}

/** Saved value, else the build default when valid, else `null` (first run). */
export function resolveSupabaseConfig(): ResolvedSupabaseConfig | null {
  const saved = readSaved()
  if (saved) return { ...saved, source: 'saved' }
  const defaults = getBuildDefaults()
  if (!defaults) return null
  const result = validateConnection({ url: defaults.supabaseUrl, publishableKey: defaults.supabasePublishableKey })
  return result.ok ? { ...result.config, source: 'default' } : null
}

export function saveSupabaseConfig(config: SupabaseConfig): void {
  localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify({ url: config.url, publishableKey: config.publishableKey }))
}

export function clearSupabaseConfig(): void {
  localStorage.removeItem(SUPABASE_STORAGE_KEY)
}

export type ProbeFailure =
  | { status: 'invalid_key' | 'timeout' | 'unreachable' }
  | { status: 'unexpected'; httpStatus: number }
export type ProbeResult = { status: 'connected' } | ProbeFailure

/**
 * `GET <url>/auth/v1/settings` with the `apikey` header: the Supabase gateway answers 401 to a key it does not
 * know, 200 to a valid one. A caller abort rejects with the abort reason (Cancel is not a failure to report).
 */
export async function probeSupabase(config: SupabaseConfig, signal?: AbortSignal): Promise<ProbeResult> {
  if (signal?.aborted) throw signal.reason
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, PROBE_TIMEOUT_MS)
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(`${config.url}/auth/v1/settings`, {
      method: 'GET',
      headers: { apikey: config.publishableKey },
      signal: controller.signal,
    })
    if (response.status === 200) return { status: 'connected' }
    if (response.status === 401 || response.status === 403) return { status: 'invalid_key' }
    return { status: 'unexpected', httpStatus: response.status }
  } catch (error) {
    if (timedOut) return { status: 'timeout' }
    if (signal?.aborted) throw error
    return { status: 'unreachable' }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export type ConnectResult =
  | { ok: true; config: SupabaseConfig }
  | { ok: false; kind: 'validation'; field: 'url' | 'publishableKey'; code: ValidationCode; allowedHost?: string }
  | ({ ok: false; kind: 'probe' } & ProbeFailure)

/** Validate, probe, then save. A failure at any step leaves the stored value untouched. */
export async function connectSupabase(
  input: { url: string; publishableKey: string },
  signal?: AbortSignal,
): Promise<ConnectResult> {
  const checked = validateConnection(input)
  if (!checked.ok) return { ...checked, kind: 'validation' }
  const probe = await probeSupabase(checked.config, signal)
  if (probe.status !== 'connected') return { ok: false, kind: 'probe', ...probe }
  saveSupabaseConfig(checked.config)
  return { ok: true, config: checked.config }
}
