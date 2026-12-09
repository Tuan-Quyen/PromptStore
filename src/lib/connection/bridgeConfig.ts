import { z } from 'zod'
import { BRIDGE_DEFAULT_PORT, BRIDGE_TOKEN_MIN_LENGTH } from '@shared/constants'

/** Browser storage key of the bridge pairing saved by Settings (ADR-0010). Dev build only. */
export const BRIDGE_STORAGE_KEY = 'promptstore.bridge'
/** Default pairing address; empty on the hosted build so the bridge port is not shipped (verify:dist). A function: read at call time. */
export const defaultBridgeUrl = (): string => (__BRIDGE_ENABLED__ ? `http://127.0.0.1:${BRIDGE_DEFAULT_PORT}` : '')
export const BRIDGE_PROBE_TIMEOUT_MS = 10_000

export const healthSchema = z.object({
  bridge: z.literal('ok'),
  claude: z.object({ available: z.boolean(), version: z.string().nullable() }),
})
export type Health = z.infer<typeof healthSchema>

export type BridgeConfig = { url: string; token: string }

export type BridgeValidationCode = 'invalid_url' | 'invalid_token'
export type BridgeValidationResult =
  | { ok: true; config: BridgeConfig }
  | { ok: false; field: 'url' | 'token'; code: BridgeValidationCode }

/** Normalised origin of `http://127.0.0.1|localhost:<port>` with no path; `null` when not acceptable. */
function parseBridgeUrl(raw: string): string | null {
  const value = raw.trim()
  if (value.includes('?') || value.includes('#')) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'
  const port = Number(parsed.port)
  const portOk = parsed.port !== '' && Number.isInteger(port) && port >= 1 && port <= 65535
  if (parsed.protocol !== 'http:' || !isLocal || !portOk) return null
  if (parsed.pathname !== '/' || parsed.username !== '' || parsed.password !== '') return null
  return parsed.origin
}

/** Pure checks only; never touches the network. URL first, then token. */
export function validateBridgeInput(input: { url: string; token: string }): BridgeValidationResult {
  const url = parseBridgeUrl(input.url)
  if (!url) return { ok: false, field: 'url', code: 'invalid_url' }
  const token = input.token.trim()
  if (token.length < BRIDGE_TOKEN_MIN_LENGTH) return { ok: false, field: 'token', code: 'invalid_token' }
  return { ok: true, config: { url, token } }
}

const storedSchema = z.object({ url: z.string(), token: z.string() })

/**
 * The stored pairing, or `null` (nothing stored, unreadable, no longer valid, or the hosted build, which has no
 * bridge). Read at call time so a new pairing applies to the next request.
 */
export function readBridgeConfig(): BridgeConfig | null {
  if (!__BRIDGE_ENABLED__) return null
  try {
    const raw = localStorage.getItem(BRIDGE_STORAGE_KEY)
    if (raw === null) return null
    const stored = storedSchema.safeParse(JSON.parse(raw))
    if (!stored.success) return null
    const result = validateBridgeInput(stored.data)
    return result.ok ? result.config : null
  } catch {
    return null
  }
}

export function saveBridgeConfig(config: BridgeConfig): void {
  localStorage.setItem(BRIDGE_STORAGE_KEY, JSON.stringify({ url: config.url, token: config.token }))
}

export function clearBridgeConfig(): void {
  localStorage.removeItem(BRIDGE_STORAGE_KEY)
}

export type BridgeProbeFailure = { status: 'unreachable' | 'unauthorized' | 'forbidden' | 'timeout' | 'unexpected' }
export type BridgeProbeResult = { status: 'connected'; health: Health } | BridgeProbeFailure

/**
 * `GET <url>/api/health` with the bearer. 200 + our body = `connected`; 401 `unauthorized`; 403 `forbidden`;
 * our own 10 s timer `timeout`; a network or CORS failure `unreachable`; anything else (including a 200 that is
 * not a bridge) `unexpected`. A caller abort rejects with the abort reason (Cancel is not a failure to report).
 * The token travels only in the `Authorization` header.
 */
export async function probeBridge(config: BridgeConfig, signal?: AbortSignal): Promise<BridgeProbeResult> {
  if (signal?.aborted) throw signal.reason
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, BRIDGE_PROBE_TIMEOUT_MS)
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(`${config.url}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${config.token}` },
      credentials: 'omit',
      signal: controller.signal,
    })
    if (response.status === 401) return { status: 'unauthorized' }
    if (response.status === 403) return { status: 'forbidden' }
    if (response.status !== 200) return { status: 'unexpected' }
    const health = healthSchema.safeParse(await response.json().catch(() => null))
    return health.success ? { status: 'connected', health: health.data } : { status: 'unexpected' }
  } catch (error) {
    if (timedOut) return { status: 'timeout' }
    if (signal?.aborted) throw error
    return { status: 'unreachable' }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export type BridgeConnectResult =
  | { ok: true; config: BridgeConfig }
  | { ok: false; kind: 'validation'; field: 'url' | 'token'; code: BridgeValidationCode }
  | ({ ok: false; kind: 'probe' } & BridgeProbeFailure)

/**
 * Validate, probe, then save. A blank token keeps the stored one only when the address is unchanged. A failure at any step leaves the stored
 * pairing untouched and live. The caller invalidates `queryKeys.health` after `ok`.
 */
export async function connectBridge(
  input: { url: string; token: string },
  signal?: AbortSignal,
): Promise<BridgeConnectResult> {
  // The saved token is reused only for the same normalised origin: never sent to a different host or port.
  const stored = readBridgeConfig()
  const keepStored = input.token.trim() === '' && stored !== null && parseBridgeUrl(input.url) === stored.url
  const token = keepStored ? stored.token : input.token
  const checked = validateBridgeInput({ url: input.url, token })
  if (!checked.ok) return { ...checked, kind: 'validation' }
  const probe = await probeBridge(checked.config, signal)
  if (probe.status !== 'connected') return { ok: false, kind: 'probe', status: probe.status }
  saveBridgeConfig(checked.config)
  return { ok: true, config: checked.config }
}
