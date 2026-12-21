import { vi } from 'vitest'
import type { KeywordsRequest, TurnRequest } from '@shared/generator'

// The bridge as the browser sees it: `fetch` is replaced (the `src/lib/bridge.ts` code runs for real, so request
// and response validation and error mapping are exercised). `/api/health` answers from `health`; each
// `/api/generator/turn` pops the next script; `/api/generator/cancel` is recorded.

export const CLAUDE_ID = '9b2f6f1e-3c1d-4e55-9a39-0d6b1f1c2a77'
export const CLAUDE_ID_2 = '0c4c7a2d-6f0b-4a58-8d61-5b0e7f3d9e10'

export type TurnScript = (request: TurnRequest, signal: AbortSignal | null) => Response | Promise<Response>

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** 200 with the turn envelope. */
export const replyOk =
  (data: unknown, claudeSessionId = CLAUDE_ID): TurnScript =>
  () =>
    json({ claudeSessionId, data })

/** Bridge error body with its HTTP status (410 session_expired, 504 timeout, ...). */
export const replyError =
  (status: number, code: string, message = code) =>
  () =>
    json({ error: { code, message } }, status)

/** Never answers; rejects like `fetch` does when the caller aborts. */
export const hang: TurnScript = (_request, signal) =>
  new Promise<Response>((_resolve, reject) => {
    const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'))
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort)
  })

/** The keyword step (DICT step K): one scripted answer per request. */
export type KeywordsScript = (request: KeywordsRequest, signal: AbortSignal | null) => Response | Promise<Response>
export const replyKeywords =
  (keywords: Array<{ domain: string; keyword: string }>): KeywordsScript =>
  () =>
    json({ keywords })

export function createFakeBridge() {
  const queue: TurnScript[] = []
  const bridge = {
    /** Turn requests the page sent, in order. */
    turns: [] as TurnRequest[],
    /** The abort signal of each turn request. */
    signals: [] as Array<AbortSignal | null>,
    /** Session ids sent to `/api/generator/cancel`. */
    cancels: [] as string[],
    /** Step K requests the page sent, in order. */
    keywordRequests: [] as KeywordsRequest[],
    /** Answers every step K request; the default finds nothing. */
    keywordsScript: replyKeywords([]) as KeywordsScript,
    /** Every URL fetched, health included. */
    urls: [] as string[],
    health: { bridge: 'ok', claude: { available: true, version: '2.1.333' } } as unknown,
    /** Queues the answers of the next turn requests, in order. */
    enqueue(...scripts: TurnScript[]) {
      queue.push(...scripts)
    },
    /** Requests that reached the bridge for a generator turn or cancel (health excluded). */
    generatorCalls: () => bridge.turns.length + bridge.cancels.length,
    install() {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input)
          bridge.urls.push(url)
          if (url.endsWith('/api/health')) return json(bridge.health)
          if (url.endsWith('/api/generator/cancel')) {
            bridge.cancels.push((JSON.parse(String(init?.body)) as { sessionId: string }).sessionId)
            return json({ canceled: true })
          }
          if (url.endsWith('/api/generator/keywords')) {
            const request = JSON.parse(String(init?.body)) as KeywordsRequest
            bridge.keywordRequests.push(request)
            return bridge.keywordsScript(request, init?.signal ?? null)
          }
          if (url.endsWith('/api/generator/turn')) {
            const request = JSON.parse(String(init?.body)) as TurnRequest
            bridge.turns.push(request)
            bridge.signals.push(init?.signal ?? null)
            const script = queue.shift()
            if (!script) return json({ error: { code: 'claude_failed', message: 'no script queued' } }, 502)
            return script(request, init?.signal ?? null)
          }
          throw new Error(`fake bridge: unexpected fetch ${url}`)
        }),
      )
    },
  }
  return bridge
}

export type FakeBridge = ReturnType<typeof createFakeBridge>

/** A turn the test answers by hand: `script` waits, `open(data)` answers it; an abort rejects it like `fetch`. */
export function gate(): { script: TurnScript; open: (data: unknown, claudeSessionId?: string) => void } {
  let resolve!: (res: Response) => void
  const script: TurnScript = (_request, signal) =>
    new Promise<Response>((res, reject) => {
      resolve = res
      signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
    })
  return { script, open: (data, claudeSessionId = CLAUDE_ID) => resolve(json({ claudeSessionId, data })) }
}
