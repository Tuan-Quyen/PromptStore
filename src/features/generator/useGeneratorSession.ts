import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useReducer, useRef } from 'react'
import type { GeneratedFile } from '@shared/generator'
import { BridgeError, cancelTurn, runTurn } from '@/lib/bridge'
import { loadCatalog, loadCategoryNames, loadTagNames } from './catalog'
import { createLibraryDigest, type LibraryDigest } from './libraryDigest'
import { appendMessage, getSession, setStatus, type GeneratorSession } from './api'
import {
  initialState,
  isBusy,
  reduce,
  statusAfterFailure,
  statusAfterOk,
  statusBeforeTurn,
  viewOf,
  type MachineEvent,
  type MachineState,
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

const now = () => new Date().toISOString()

/** Query key of one stored session; the row is read once per mount (the machine owns it afterwards). */
const sessionKey = (id: string) => ['generator', 'session', id] as const

/**
 * Effect hook of the generator session page (ADR-0004). The pure machine decides; this hook runs what the
 * machine asks for. When `state.turn` becomes `running` it runs that turn exactly once (keyed on the turn
 * object, so a re-render or a StrictMode double effect never repeats it):
 * 1. write the user message and the status (D3), 2. call the bridge, 3. persist the assistant message and
 * `claude_session_id` only when the reducer accepts the reply, then `TURN_OK`; or `setStatus`, then `TURN_FAILED`.
 * Cancel (D5) aborts the
 * fetch, asks the bridge to stop the child (failure ignored), writes `canceled` and returns to the step before.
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
  const started = useRef<RunningTurn | null>(null)
  const digest = useRef<LibraryDigest>(createLibraryDigest())

  const turn = machine?.turn
  useEffect(() => {
    if (!turn || turn.kind !== 'running' || started.current === turn) return
    started.current = turn
    const ctrl = new AbortController()
    controller.current = ctrl
    running.current = execute(sessionId, turn, ctrl.signal, () => latest.current, dispatch, queryClient, digest.current)
  }, [turn, sessionId, queryClient])

  // Leaving the page aborts the call in flight; the stored user message is then an "interrupted" turn (AC61).
  useEffect(() => {
    return () => controller.current?.abort()
  }, [])

  const send = useCallback((event: MachineEvent) => dispatch(event), [])

  const submitIdea = useCallback(() => {
    if (!row) return
    send({ type: 'SUBMIT_IDEA', session: { id: row.id, intent: row.intent, libraryItems: row.library_items }, at: now() })
  }, [row, send])
  const refine = useCallback(
    (message: string, files: GeneratedFile[]) => send({ type: 'REFINE', message, files, at: now() }),
    [send],
  )
  const retry = useCallback(() => send({ type: 'RETRY' }), [send])
  const restartWithHistory = useCallback(() => send({ type: 'RESTART_WITH_HISTORY' }), [send])

  const cancel = useCallback(() => {
    const state = latest.current
    if (!state || state.turn.kind !== 'running') return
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
  digest: LibraryDigest,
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

  // The whole Library as it is now goes out only when the Claude session needs it (first turn, no session to
  // resume, or the Library changed since it was sent); otherwise the schema default `[]` means "no block".
  const catalog = await loadCatalog(queryClient)
  const withLibrary = digest.needsLibrary(sessionId, turn.request.claudeSessionId, catalog)
  const libraryItems = withLibrary ? catalog : []
  const categories = await loadCategoryNames(queryClient)
  const tags = await loadTagNames(queryClient)
  if (signal.aborted) return

  let reply
  try {
    reply = await runTurn({ ...turn.request, libraryItems, libraryResumed: !withLibrary, categories, tags }, signal)
  } catch (err) {
    if (signal.aborted) return // the cancel flow owns the rest
    return fail(err instanceof BridgeError ? err.code : 'unreachable')
  }
  if (signal.aborted) return

  if (withLibrary) digest.markSent(sessionId, reply.claudeSessionId, catalog)
  else if (turn.request.claudeSessionId !== reply.claudeSessionId) digest.forget(sessionId)

  const ok: MachineEvent = { type: 'TURN_OK', claudeSessionId: reply.claudeSessionId, data: reply.data, at: now() }
  const state = current()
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
