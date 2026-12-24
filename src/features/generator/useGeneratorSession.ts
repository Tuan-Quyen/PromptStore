import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useReducer, useRef } from 'react'
import type { KeywordPick } from '@shared/dictionary'
import type { GeneratedFile } from '@shared/generator'
import type { LibraryScan, LinkRef } from '@shared/library'
import { dictionaryQuery } from '@/features/dictionary'
import { libraryScanQuery } from '@/features/library/hooks'
import { BridgeError, cancelTurn, runKeywords, runTurn } from '@/lib/bridge'
import { loadCategoryNames, loadTagNames } from './catalog'
import { dictionaryNames } from './keywords'
import { matchLinks, sendableLinks } from './links'
import { appendMessage, getSession, setStatus, type GeneratorSession } from './api'
import {
  initialState,
  isBusy,
  reduce,
  statusAfterFailure,
  statusAfterOk,
  statusBeforeTurn,
  viewOf,
  withPicks,
  type MachineEvent,
  type MachineState,
  type PendingTurn,
  type TurnErrorCode,
} from './machine'

type RunningTurn = Extract<MachineState['turn'], { kind: 'running' }>

/** The machine plus the id of the row it was built from, so a loaded row replaces it exactly once. */
type Held = { key: string | null; machine: MachineState | null }
type HookEvent = MachineEvent | { type: 'LOADED'; key: string; machine: MachineState }

const NONE: Held = { key: null, machine: null }

function reduceHeld(held: Held, event: HookEvent): Held {
  if (event.type === 'LOADED') return { key: event.key, machine: event.machine }
  return held.machine ? { key: held.key, machine: reduce(held.machine, event) } : held
}

/** The dictionary and the Library scan each get this long before the turn goes on without them (ADR-0023). */
export const PICKS_WAIT_MS = 10_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error: unknown) => (clearTimeout(timer), reject(error instanceof Error ? error : new Error('failed'))),
    )
  })
}

/**
 * What the Generator decides for the idea, never asking the user (ADR-0023): the keyword step chooses keywords from the dictionary's names
 * (`undefined` when the dictionary is missing, empty, late, or the step failed), then installed items are matched in code against the idea and
 * those keywords (`[]` when the scan failed or is late). Nothing here throws: a failure only means fewer picks.
 */
async function choosePicks(
  queryClient: QueryClient,
  turn: PendingTurn,
  signal: AbortSignal,
): Promise<{ keywords: KeywordPick[] | undefined; links: LinkRef[] }> {
  const { sessionId, intent } = turn.request
  const scan = withTimeout(queryClient.fetchQuery(libraryScanQuery()) as Promise<LibraryScan>, PICKS_WAIT_MS).catch(() => undefined)
  let keywords: KeywordPick[] | undefined
  try {
    const dictionary = await withTimeout(queryClient.fetchQuery({ ...dictionaryQuery(), retry: false }), PICKS_WAIT_MS)
    if (dictionary.domains.length > 0) keywords = await runKeywords({ sessionId, intent, dictionary: dictionaryNames(dictionary) }, signal)
  } catch {
    keywords = undefined
  }
  return { keywords, links: sendableLinks(matchLinks(await scan, intent, keywords ?? [])) }
}

const now = () => new Date().toISOString()

/** Query key of one stored session; the row is read once per mount (the machine owns it afterwards). */
const sessionKey = (id: string) => ['generator', 'session', id] as const

/**
 * Effect hook of the generator session page (ADR-0004). The pure machine decides; this hook runs what the
 * machine asks for. When `state.turn` becomes `running` it runs that turn exactly once (keyed on `runs`,
 * so a re-render, `PICKS_CHOSEN` or a StrictMode double effect never repeats it):
 * 1. write the user message and the status (D3), 1b. a first generate turn chooses keywords and links, then writes the message again with them
 * (ADR-0023), 2. call the bridge, 3. persist the assistant message and
 * `claude_session_id` only when the reducer accepts the reply, then `TURN_OK`; or `setStatus`, then `TURN_FAILED`.
 * Cancel (D5) aborts the
 * fetch, asks the bridge to stop the child (failure ignored), writes `canceled` and returns to the step before.
 * Once the reply is in, Cancel does nothing: the reply is being stored and the turn ends with it (I32).
 * Nothing is written when the row is loaded.
 */
export function useGeneratorSession(sessionId: string) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: sessionKey(sessionId),
    queryFn: () => getSession(sessionId),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const row: GeneratorSession | null = query.data ?? null

  const [held, dispatch] = useReducer(reduceHeld, NONE)
  // Built from the loaded row during render (once per row id): no flash of an empty state.
  if (row && held.key !== row.id) {
    dispatch({ type: 'LOADED', key: row.id, machine: initialState(row, now()) })
  }
  const machine = held.key === row?.id ? held.machine : null

  const latest = useRef<MachineState | null>(null)
  useEffect(() => {
    latest.current = machine
  })

  const controller = useRef<AbortController | null>(null)
  const running = useRef<Promise<void>>(Promise.resolve())
  const started = useRef<number | null>(null)
  const replied = useRef(false) // the running turn has its reply: too late to cancel

  const turn = machine?.turn
  const runs = machine?.runs ?? 0
  useEffect(() => {
    if (!turn || turn.kind !== 'running' || started.current === runs) return
    started.current = runs
    replied.current = false
    const ctrl = new AbortController()
    controller.current = ctrl
    const onReply = () => {
      replied.current = true
    }
    running.current = execute(sessionId, turn, ctrl.signal, () => latest.current, dispatch, queryClient, onReply)
  }, [turn, runs, sessionId, queryClient])

  // Leaving the page aborts the call in flight; the stored user message is then an "interrupted" turn (AC61).
  useEffect(() => {
    return () => controller.current?.abort()
  }, [])

  const send = useCallback((event: MachineEvent) => dispatch(event), [])

  /** Starts the generate turn with the idea alone: the keywords and links are chosen by the turn itself. */
  const submitIdea = useCallback(() => {
    if (!row) return
    send({ type: 'SUBMIT_IDEA', session: { id: row.id, intent: row.intent }, at: now() })
  }, [row, send])
  const refine = useCallback(
    (message: string, files: GeneratedFile[]) => send({ type: 'REFINE', message, files, at: now() }),
    [send],
  )
  const retry = useCallback(() => send({ type: 'RETRY' }), [send])
  const restartWithHistory = useCallback(() => send({ type: 'RESTART_WITH_HISTORY' }), [send])

  const cancel = useCallback(() => {
    const state = latest.current
    if (!state || state.turn.kind !== 'running' || replied.current) return
    dispatch({ type: 'CANCEL' })
    controller.current?.abort()
    const previous = running.current
    void (async () => {
      await previous // the turn's own writes finish before the status is set
      try {
        await cancelTurn(sessionId)
      } catch {
        // The fetch is already aborted; the bridge may have nothing to stop.
      }
      try {
        await setStatus(sessionId, statusAfterFailure('canceled'))
      } catch {
        // The row keeps its status; the page still returns to the previous step.
      }
      dispatch({ type: 'CANCEL_DONE' })
    })()
  }, [sessionId])

  return {
    ready: machine !== null,
    state: machine,
    view: machine ? viewOf(machine) : null,
    busy: machine ? isBusy(machine) : false,
    row,
    notFound: query.isSuccess && query.data === null,
    loadError: query.isError,
    loading: query.isPending,
    refetch: query.refetch,
    submitIdea,
    refine,
    cancel,
    retry,
    restartWithHistory,
  }
}

/** Runs one turn end to end. Never rejects: every outcome is an event. */
async function execute(
  sessionId: string,
  turn: RunningTurn,
  signal: AbortSignal,
  current: () => MachineState | null,
  dispatch: (event: HookEvent) => void,
  queryClient: QueryClient,
  onReply: () => void,
): Promise<void> {
  const fail = async (code: TurnErrorCode) => {
    try {
      await setStatus(sessionId, statusAfterFailure(code))
    } catch {
      // The failure itself is what the user needs to see.
    }
    dispatch({ type: 'TURN_FAILED', code })
  }

  try {
    await appendMessage(sessionId, turn.userMessage, { status: statusBeforeTurn() })
  } catch {
    return fail('persist_failed')
  }
  if (signal.aborted) return // canceled (or left) before the call started

  // A first turn chooses its keywords and links now (the user picks nothing), then stores the message again with them.
  let sent: PendingTurn = turn
  let afterPicks: MachineState | null = null
  if (turn.choosing) {
    const picks = await choosePicks(queryClient, turn, signal)
    if (signal.aborted) return
    sent = withPicks(turn, picks.keywords, picks.links)
    const event: MachineEvent = { type: 'PICKS_CHOSEN', keywords: picks.keywords, links: picks.links }
    const before = current()
    afterPicks = before ? reduce(before, event) : null
    dispatch(event)
    try {
      await appendMessage(sessionId, sent.userMessage, { status: statusBeforeTurn() })
    } catch {
      return fail('persist_failed')
    }
    if (signal.aborted) return
  }

  // Claude gets no Library list: the keywords and links are already in the request (ADR-0023).
  const categories = await loadCategoryNames(queryClient)
  const tags = await loadTagNames(queryClient)
  if (signal.aborted) return

  let reply
  try {
    reply = await runTurn({ ...sent.request, categories, tags }, signal)
  } catch (err) {
    if (signal.aborted) return // the cancel flow owns the rest
    return fail(err instanceof BridgeError ? err.code : 'unreachable')
  }
  if (signal.aborted) return
  onReply()

  const ok: MachineEvent = { type: 'TURN_OK', claudeSessionId: reply.claudeSessionId, data: reply.data, at: now() }
  const state = afterPicks ?? current()
  // The reducer validates the payload again; what it accepts is exactly what is stored (a valid prefix).
  const after = state ? reduce(state, ok) : null
  const accepted = after?.session && after.turn.kind !== 'error' ? after.session.messages.at(-1) : undefined
  if (accepted?.role === 'assistant') {
    try {
      await appendMessage(sessionId, accepted, {
        status: statusAfterOk(),
        claude_session_id: reply.claudeSessionId,
      })
    } catch {
      return fail('persist_failed')
    }
    if (signal.aborted) return
  }
  if (!accepted) {
    // Schema violation: the reducer turns the event into the error state; the row keeps its valid prefix (AC35).
    try {
      await setStatus(sessionId, statusAfterFailure('schema_violation'))
    } catch {
      // The error state is what the user needs to see.
    }
  }
  dispatch(ok)
}
