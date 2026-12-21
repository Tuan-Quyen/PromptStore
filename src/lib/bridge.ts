import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import {
  CancelRequest,
  KeywordsRequest,
  KeywordsResponse,
  PromptResult,
  TurnRequest,
} from '@shared/generator'
import type { KeywordPick } from '@shared/dictionary'
import { InboxDraft } from '@shared/inbox'
import type { LibraryScan } from '@shared/library'
import { BridgeSettingsPatch, BridgeSettingsView, describePatchIssue } from '@shared/bridgeSettings'
import { healthSchema, readBridgeConfig, type Health } from '@/lib/connection/bridgeConfig'
import { queryKeys } from '@/lib/queryKeys'

export type { Health }

const errorBodySchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) })

/** `code` is the bridge `error.code`, or one of the client-side codes. */
export type BridgeErrorCode = 'unreachable' | 'aborted' | 'forbidden' | 'unauthorized' | 'not_configured' | (string & {})

export class BridgeError extends Error {
  readonly code: BridgeErrorCode
  readonly status: number

  constructor(code: BridgeErrorCode, status: number, message: string) {
    super(message)
    this.name = 'BridgeError'
    this.code = code
    this.status = status
  }
}

/** Reads our `{ error: { code, message } }` body; anything else (empty, HTML, proxy text) is `null`. */
async function readErrorBody(res: Response): Promise<{ code: string; message: string } | null> {
  try {
    const parsed = errorBodySchema.safeParse(await res.json())
    return parsed.success ? parsed.data.error : null
  } catch {
    return null
  }
}

/** Maps a non-2xx response to a `BridgeError` (a 5xx without our body is not our bridge: something else answered). */
async function toBridgeError(res: Response): Promise<BridgeError> {
  const body = await readErrorBody(res)
  // Any 403 is `forbidden`, with or without our body (bridge forbidden_host / forbidden_origin, or Vite's host check).
  if (res.status === 403) return new BridgeError('forbidden', 403, body?.message ?? 'Forbidden')
  if (res.status === 401) return new BridgeError('unauthorized', 401, body?.message ?? 'Unauthorized')
  if (body) return new BridgeError(body.code, res.status, body.message)
  if (res.status >= 500) return new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return new BridgeError('http_error', res.status, `Unexpected response ${res.status}`)
}

/**
 * `fetch` to the stored Bridge URL with the stored bearer (ADR-0010). No pairing (or the hosted build) throws
 * `not_configured` before any request. A network or CORS failure is `unreachable`, a fired own signal `aborted`.
 * The token is only ever in the `Authorization` header: never in the URL, a message or a log.
 */
async function bridgeFetch(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const config = readBridgeConfig()
  if (!config) throw new BridgeError('not_configured', 0, 'Bridge is not connected')
  try {
    return await fetch(`${config.url}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${config.token}` },
      credentials: 'omit',
      signal,
    })
  } catch (err) {
    if (signal?.aborted) throw new BridgeError('aborted', 0, 'Request aborted')
    throw new BridgeError('unreachable', 0, err instanceof Error ? err.message : 'Bridge unreachable')
  }
}

/** A 200 that is not JSON (e.g. the SPA index.html of another server on that port) is not a bridge. */
async function readJson(res: Response, signal?: AbortSignal): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    if (signal?.aborted) throw new BridgeError('aborted', 0, 'Request aborted')
    throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  }
}

/** GET /api/health on the paired bridge; resolves with the bridge status or throws `BridgeError`. */
export async function getHealth(signal?: AbortSignal): Promise<Health> {
  const res = await bridgeFetch('/api/health', { headers: { Accept: 'application/json' } }, signal)
  if (!res.ok) throw await toBridgeError(res)
  const parsed = healthSchema.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data
}

const turnEnvelopeSchema = z.object({ claudeSessionId: z.uuid(), data: z.unknown() })
const cancelResponseSchema = z.object({ canceled: z.boolean() })

/** `data` is a one-file `PromptResult` (ARCHITECTURE § Bridge API). */
export type TurnResponse = { claudeSessionId: string; data: PromptResult }

const POST_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' }

/**
 * POST /api/generator/turn. The request is checked with the shared schema before it is sent (no call on a
 * bad request); the response `data` is re-validated for the step (a one-file `PromptResult`, PROM-AC35, D4) even though the
 * bridge validated it too. Throws `BridgeError`: bridge codes (`session_busy` 409, `session_expired` 410,
 * `schema_violation` 422, `canceled` 499, `claude_failed` 502, `claude_unavailable` 503, `timeout` 504), or
 * `unreachable`, `aborted`, `forbidden`, `unauthorized`, `invalid_request` (client-side), `schema_violation`
 * (a 200 whose `data` fails the schema).
 */
export async function runTurn(req: TurnRequest, signal?: AbortSignal): Promise<TurnResponse> {
  const request = TurnRequest.safeParse(req)
  if (!request.success) throw new BridgeError('invalid_request', 0, 'Invalid turn request')
  const res = await bridgeFetch(
    '/api/generator/turn',
    { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(request.data) },
    signal,
  )
  if (!res.ok) throw await toBridgeError(res)
  const envelope = turnEnvelopeSchema.safeParse(await readJson(res, signal))
  if (!envelope.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  const data = PromptResult.safeParse(envelope.data.data)
  if (!data.success) throw new BridgeError('schema_violation', res.status, 'Unexpected response from Claude')
  return { claudeSessionId: envelope.data.claudeSessionId, data: data.data }
}

/**
 * POST /api/generator/keywords (step K, ADR-0023): the bridge chooses keywords for the idea from the dictionary names sent. The request is
 * checked with the shared schema first (no call on a bad one); the answer is checked again. `[]` is a valid answer. Throws `BridgeError`
 * with the same codes as `runTurn`; the Generator treats any failure as "no keywords".
 */
export async function runKeywords(req: KeywordsRequest, signal?: AbortSignal): Promise<KeywordPick[]> {
  const request = KeywordsRequest.safeParse(req)
  if (!request.success) throw new BridgeError('invalid_request', 0, 'Invalid keywords request')
  const res = await bridgeFetch(
    '/api/generator/keywords',
    { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(request.data) },
    signal,
  )
  if (!res.ok) throw await toBridgeError(res)
  const parsed = KeywordsResponse.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data.keywords
}

const inboxListSchema = z.object({ drafts: z.array(InboxDraft) })

/** GET /api/inbox: drafts a local tool sent (`npm run prompt:send`), oldest first. */
export async function listInbox(signal?: AbortSignal): Promise<InboxDraft[]> {
  const res = await bridgeFetch('/api/inbox', { headers: { Accept: 'application/json' } }, signal)
  if (!res.ok) throw await toBridgeError(res)
  const parsed = inboxListSchema.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data.drafts
}

/** DELETE /api/inbox/:id; an already-gone draft (404) is the state the caller wanted. */
export async function removeInboxDraft(id: string): Promise<void> {
  const res = await bridgeFetch(`/api/inbox/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Accept: 'application/json' } })
  if (!res.ok && res.status !== 404) throw await toBridgeError(res)
}

/** POST /api/generator/cancel; `canceled` is false when nothing ran for the session (D5). */
export async function cancelTurn(sessionId: string): Promise<{ canceled: boolean }> {
  const request = CancelRequest.safeParse({ sessionId })
  if (!request.success) throw new BridgeError('invalid_request', 0, 'Invalid cancel request')
  const res = await bridgeFetch(
    '/api/generator/cancel',
    { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(request.data) },
  )
  if (!res.ok) throw await toBridgeError(res)
  const parsed = cancelResponseSchema.safeParse(await readJson(res))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data
}

/**
 * GET /api/library/scan: a read-only scan of the user scope of ~/.claude on the bridge (LMAN-AC8). The 200 body is
 * re-validated with the strict shared schema: a body with any key it does not name (url, env, a plugin row, the old
 * shape) is rejected as `unreachable`, never passed on (LMAN-AC14). Throws `BridgeError`: `claude_dir_not_found`
 * (404), `internal_error` (500), `unreachable`, `aborted`, `forbidden`, `unauthorized`.
 */
export async function scanLibrary(signal?: AbortSignal): Promise<LibraryScan> {
  const res = await bridgeFetch('/api/library/scan', { headers: { Accept: 'application/json' } }, signal)
  if (!res.ok) throw await toBridgeError(res)
  const { LibraryScan: schema } = await import('@shared/libraryScan')
  const parsed = schema.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data
}

const settingsRequest = (patch: BridgeSettingsPatch) => ({
  method: 'PUT',
  headers: POST_HEADERS,
  body: JSON.stringify(patch),
})

/** GET /api/settings: timeout and the read-only port and allowed origin; never the token. */
export async function getSettings(signal?: AbortSignal): Promise<BridgeSettingsView> {
  const res = await bridgeFetch('/api/settings', { headers: { Accept: 'application/json' } }, signal)
  if (!res.ok) throw await toBridgeError(res)
  const parsed = BridgeSettingsView.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data
}

/**
 * PUT /api/settings. The patch is checked with the shared schema first (no call on a bad patch; the message names
 * the field, never its value). Bridge errors keep their code: `invalid_request` 400, `config_write_failed` 500.
 */
export async function putSettings(patch: BridgeSettingsPatch, signal?: AbortSignal): Promise<BridgeSettingsView> {
  const checked = BridgeSettingsPatch.safeParse(patch)
  if (!checked.success) {
    throw new BridgeError('invalid_request', 0, describePatchIssue(checked.error.issues[0]))
  }
  const res = await bridgeFetch('/api/settings', settingsRequest(checked.data), signal)
  if (!res.ok) throw await toBridgeError(res)
  const parsed = BridgeSettingsView.safeParse(await readJson(res, signal))
  if (!parsed.success) throw new BridgeError('unreachable', res.status, 'Bridge unreachable')
  return parsed.data
}

export type HealthState =
  | 'loading'
  | 'ok'
  | 'claude_missing'
  | 'not_configured'
  | 'unreachable'
  | 'unauthorized'
  | 'forbidden'

/** The slice of a TanStack query result that decides the badge. */
export type HealthQueryLike = {
  data: Health | undefined
  error: unknown
  dataUpdatedAt: number
  errorUpdatedAt: number
}

function stateFromError(error: unknown): HealthState {
  if (error instanceof BridgeError) {
    if (error.code === 'unauthorized') return 'unauthorized'
    if (error.code === 'forbidden') return 'forbidden'
    if (error.code === 'not_configured') return 'not_configured'
  }
  return 'unreachable'
}

/**
 * State comes from the newest settled result; `isFetching` is deliberately not an input, so an in-flight
 * refetch or its retry keeps the last state instead of flashing a "checking" label.
 */
export function toHealthState(query: HealthQueryLike): HealthState {
  const { data, error } = query
  const hasError = error != null
  if (!data && !hasError) return 'loading'
  if (hasError && (!data || query.errorUpdatedAt > query.dataUpdatedAt)) return stateFromError(error)
  return data?.claude.available ? 'ok' : 'claude_missing'
}

/** Absorbs a `tsx watch` restart: one retry after 1 s, only when the bridge looked unreachable. */
export const HEALTH_RETRY_DELAY_MS = 1000
export function shouldRetryHealth(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && error instanceof BridgeError && error.code === 'unreachable'
}

export const healthQueryOptions = queryOptions({
  queryKey: queryKeys.health,
  queryFn: ({ signal }) => getHealth(signal),
  refetchInterval: 30_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  staleTime: 0,
  retry: shouldRetryHealth,
  retryDelay: HEALTH_RETRY_DELAY_MS,
})
