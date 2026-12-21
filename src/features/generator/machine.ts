import {
  GeneratedFile,
  MAX_FILES,
  MAX_HISTORY,
  MAX_KEYWORDS,
  MAX_MESSAGE,
  Message,
  PromptResult,
  type GenerationResult,
  type Step,
  type TurnRequest,
} from '@shared/generator'
import { z } from 'zod'
import { KeywordPick, pickKey } from '@shared/dictionary'
import { LinkRefs, type LinkRef } from '@shared/library'
import type { BridgeErrorCode } from '@/lib/bridge'

/**
 * Generator state machine (ADR-0004, ARCHITECTURE § Key flows). Pure: `(state, event) -> state`, no clock,
 * no randomness, no I/O. The caller (a hook) runs the effects: it reads `state.turn` when it becomes
 * `running` (write the user message, call `runTurn`), and feeds the outcome back as an event. Timestamps
 * and ids come in on events.
 *
 * State = base x turn:
 * - `base` is derived only from the committed `messages` (idea | result) and advances only on `TURN_OK`.
 *   An `idea` base with committed messages is a session saved before GNOCL whose last reply was a clarify
 *   response: it offers Generate, which resumes its Claude session.
 * - `turn` is `idle | running | canceling | error`; the view "generating" is a running or canceling
 *   generate/refine turn. After `CANCEL_DONE` or `TURN_FAILED` the base is unchanged (previous step).
 * - `status` of the DB row is a badge only and is never an input.
 */

/** Bridge codes (`BridgeError.code`) plus `interrupted` (a user message with no reply, found on load). */
export type TurnErrorCode = BridgeErrorCode | 'interrupted'

export type Base =
  | { kind: 'idea' }
  | { kind: 'result'; result: GenerationResult }

/** The turn about to run or that ran: what the hook sends and what it wrote before sending (D3). */
export type PendingTurn = {
  step: Step
  request: TurnRequest
  userMessage: Message
  /** A generate turn whose keywords are not chosen yet: the hook runs the keyword step first, then `PICKS_CHOSEN` (ADR-0023). */
  choosing: boolean
}

export type Turn =
  | { kind: 'idle' }
  | ({ kind: 'running' } & PendingTurn)
  | ({ kind: 'canceling' } & PendingTurn)
  | ({ kind: 'error'; code: TurnErrorCode } & PendingTurn)

export type SessionCtx = {
  id: string
  intent: string
  /** Resume id for the next turn; `null` before the first reply or after a restart (E14). */
  claudeSessionId: string | null
  /** Committed pairs only (user, assistant, user, assistant...): never the pending user message. */
  messages: Message[]
}

/** `runs` counts every start of a turn (submit, refine, retry, restart): the hook runs a turn once per count, whatever `PICKS_CHOSEN` does to the turn object. */
export type MachineState = { session: SessionCtx | null; base: Base; turn: Turn; runs: number }

export type View = 'idea' | 'generating' | 'result'

export type MachineEvent =
  | { type: 'SUBMIT_IDEA'; session: { id: string; intent: string }; at: string }
  /** The keyword step and the link matching are done (or skipped): `keywords` is absent when the step did not answer. */
  | { type: 'PICKS_CHOSEN'; keywords?: KeywordPick[]; links: LinkRef[] }
  | { type: 'REFINE'; message: string; files: GeneratedFile[]; at: string }
  | { type: 'TURN_OK'; claudeSessionId: string; data: GenerationResult; at: string }
  | { type: 'TURN_FAILED'; code: TurnErrorCode }
  | { type: 'CANCEL' }
  | { type: 'CANCEL_DONE' }
  | { type: 'RETRY' }
  | { type: 'RESTART_WITH_HISTORY' }

/** The slice of a `generator_sessions` row the machine needs; `messages` is raw jsonb (never trusted). */
export type LoadedSession = {
  id: string
  intent: string
  claude_session_id: string | null
  messages: unknown
}

export type SessionStatus = 'clarifying' | 'generating' | 'ready' | 'error' | 'canceled'

// ---------------------------------------------------------------------------------------------------
// Messages: validation and replay
// ---------------------------------------------------------------------------------------------------

/** Picks of a generate turn: same bounds as the request, so what is stored can be resent as saved (ADR-0023). `links` is always stored; `keywords` only when the step answered; both absent in sessions saved before DICT. */
const StoredKeywords = z
  .array(KeywordPick)
  .max(MAX_KEYWORDS)
  .refine((k) => new Set(k.map(pickKey)).size === k.length)

const UserPayload = z.object({
  keywords: StoredKeywords.optional(),
  links: LinkRefs.optional(),
  message: z.string().min(1).max(MAX_MESSAGE).optional(),
  files: z.array(GeneratedFile).min(1).max(MAX_FILES).optional(),
})
type UserPayload = z.infer<typeof UserPayload>

function userPayload(msg: Message): UserPayload | null {
  const parsed = UserPayload.safeParse(msg.payload)
  if (!parsed.success) return null
  const p = parsed.data
  if (msg.step === 'refine' && (p.message === undefined || !p.files)) return null
  return p
}

type Replay = { messages: Message[]; base: Base; trailingUser: Message | null }

/**
 * Longest valid prefix of `raw`: each item a well-formed `Message`, roles alternating from `user`, steps in
 * order (clarify* -> generate -> refine*; `clarify` only in sessions saved before GNOCL, read leniently and
 * never sent), user payloads valid for their step and a generate or refine reply a `PromptResult` (exactly one
 * non-blank file). Never throws. `messages` ends with a trailing user message when a turn had no reply.
 */
function replay(raw: unknown): Replay {
  const messages: Message[] = []
  let base: Base = { kind: 'idea' }
  let phase: 'start' | 'result' = 'start'

  const items: unknown[] = Array.isArray(raw) ? raw : []
  for (const [i, item] of items.entries()) {
    const parsed = Message.safeParse(item)
    if (!parsed.success) break
    const msg = parsed.data
    if (msg.role !== (i % 2 === 0 ? 'user' : 'assistant')) break

    if (msg.role === 'user') {
      const stepOk = msg.step === 'refine' ? phase === 'result' : phase === 'start'
      if (!stepOk || !userPayload(msg)) break
    } else {
      const asked = messages[i - 1]
      if (msg.step !== asked.step) break
      if (msg.step !== 'clarify') {
        const data = PromptResult.safeParse(msg.payload)
        if (!data.success) break
        phase = 'result'
        base = { kind: 'result', result: data.data }
      }
    }
    messages.push(msg)
  }

  const trailing = messages.length % 2 === 1
  return {
    messages: trailing ? messages.slice(0, -1) : messages,
    base,
    trailingUser: trailing ? messages[messages.length - 1] : null,
  }
}

/** Valid messages of a stored `messages` value (longest valid prefix, trailing unanswered user message included). */
export function parseMessages(raw: unknown): Message[] {
  const r = replay(raw)
  return r.trailingUser ? [...r.messages, r.trailingUser] : r.messages
}

// ---------------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------------

type Extra = { message?: string; files?: GeneratedFile[]; keywords?: KeywordPick[]; links?: LinkRef[] }

const needsChoice = (step: Step, request: TurnRequest) => step === 'generate' && request.keywords === undefined

function pending(ctx: SessionCtx, step: Step, at: string, extra: Extra): PendingTurn {
  const request: TurnRequest = {
    sessionId: ctx.id,
    claudeSessionId: ctx.claudeSessionId,
    step,
    intent: ctx.intent,
    ...extra,
  }
  const payload: Record<string, unknown> = { ...extra }
  return { step, request, userMessage: { role: 'user', step, payload: payload as Message['payload'], at }, choosing: needsChoice(step, request) }
}

/** The pending first turn with what the keyword step and the link matching found: request and stored message carry both. */
export function withPicks(turn: PendingTurn, keywords: KeywordPick[] | undefined, links: LinkRef[]): PendingTurn {
  const picks = { ...(keywords && { keywords }), links }
  const payload = { ...(turn.userMessage.payload as Record<string, unknown>), ...picks }
  return {
    ...turn,
    request: { ...turn.request, ...picks },
    userMessage: { ...turn.userMessage, payload: payload as Message['payload'] },
    choosing: false,
  }
}

/** Rebuilds the pending turn from a stored user message (load found it unanswered: `interrupted`). */
function rebuild(ctx: SessionCtx, userMessage: Message): PendingTurn {
  const p = UserPayload.parse(userMessage.payload)
  const extra: Extra = {}
  if (p.message !== undefined) extra.message = p.message
  if (p.files) extra.files = p.files
  if (p.keywords) extra.keywords = p.keywords
  if (p.links) extra.links = p.links
  // Only a refine is rebuilt as a refine; a stored generate (or a pre-GNOCL clarify) turn becomes a generate turn.
  const built = pending(ctx, userMessage.step === 'refine' ? 'refine' : 'generate', userMessage.at, extra)
  // A session that lost its Claude id but has history restarts with that history (as RESTART_WITH_HISTORY).
  if (ctx.claudeSessionId === null && ctx.messages.length > 0) {
    built.request = { ...built.request, history: ctx.messages.slice(-MAX_HISTORY) }
  }
  return { ...built, userMessage }
}

// ---------------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------------

const IDLE: Turn = { kind: 'idle' }

/** The pending turn without the `kind`/`code` of the turn state wrapping it. */
function pendingOf(turn: PendingTurn): PendingTurn {
  return { step: turn.step, request: turn.request, userMessage: turn.userMessage, choosing: turn.choosing }
}

/** Empty state for `/generator` (no session yet). */
export const emptyState: MachineState = { session: null, base: { kind: 'idea' }, turn: IDLE, runs: 0 }

const claudeId = z.uuid()

/**
 * Initial state of a loaded session, a function of `messages` only (PROM-AC61, E18): the base comes from the
 * last valid assistant message; a trailing user message (a turn that never got its reply) gives
 * `error('interrupted')` with the request rebuilt, so Retry resumes it; a session with no valid message is
 * `idea` with `interrupted` for its first generate turn. A session saved before GNOCL whose last reply is a
 * clarify response is `idea` and idle with its messages kept: Generate resumes its Claude session. A trailing
 * clarify user message is dropped and interrupts a generate turn instead. `null` = a new session.
 * `at` stamps the user message of a turn that has to be rebuilt without one (pure: the caller owns the clock).
 */
export function initialState(loaded: LoadedSession | null, at: string): MachineState {
  if (!loaded) return emptyState
  const r = replay(loaded.messages)
  const ctx: SessionCtx = {
    id: loaded.id,
    intent: loaded.intent,
    claudeSessionId: claudeId.safeParse(loaded.claude_session_id).data ?? null,
    messages: r.messages,
  }
  const interrupted = (p: PendingTurn): MachineState => ({
    session: ctx,
    base: r.base,
    turn: { kind: 'error', code: 'interrupted', ...p },
    runs: 0,
  })
  if (r.trailingUser && r.trailingUser.step !== 'clarify') return interrupted(rebuild(ctx, r.trailingUser))
  if (r.trailingUser || (r.base.kind === 'idea' && r.messages.length === 0)) return interrupted(pending(ctx, 'generate', at, {}))
  return { session: ctx, base: r.base, turn: IDLE, runs: 0 }
}

export function viewOf(state: MachineState): View {
  const { turn } = state
  if (turn.kind === 'running' || turn.kind === 'canceling') return 'generating'
  return state.base.kind
}

/** True while a request is in flight or being canceled: submit stays disabled (E15, D5). */
export function isBusy(state: MachineState): boolean {
  return state.turn.kind === 'running' || state.turn.kind === 'canceling'
}

/** What the error state offers: session_expired restarts with history (E14), anything else retries. */
export function recoveryFor(code: TurnErrorCode): 'restart_with_history' | 'retry' {
  return code === 'session_expired' ? 'restart_with_history' : 'retry'
}

/** `status` to write together with the user message before a turn starts (D3). */
export function statusBeforeTurn(): SessionStatus {
  return 'generating'
}

/** `status` to write with the assistant message after a 200 (D3). */
export function statusAfterOk(): SessionStatus {
  return 'ready'
}

/** `status` to write after a failure: only `error` or `canceled` (D3). A user cancel (CANCEL_DONE) passes `canceled`. */
export function statusAfterFailure(code: TurnErrorCode): SessionStatus {
  return code === 'canceled' ? 'canceled' : 'error'
}

// ---------------------------------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------------------------------

function start(state: MachineState, session: SessionCtx, p: PendingTurn): MachineState {
  return { ...state, session, turn: { kind: 'running', ...p }, runs: state.runs + 1 }
}

function turnOk(state: MachineState, turn: PendingTurn & { kind: 'running' }, claudeSessionId: string, data: unknown, at: string): MachineState {
  const ctx = state.session
  if (!ctx) return state
  const parsed = PromptResult.safeParse(data)
  if (!parsed.success) {
    const p = pendingOf(turn)
    return { ...state, turn: { kind: 'error', code: 'schema_violation', ...p } }
  }

  const assistant: Message = { role: 'assistant', step: turn.step, payload: parsed.data as Message['payload'], at }
  const next: SessionCtx = { ...ctx, claudeSessionId, messages: [...ctx.messages, turn.userMessage, assistant] }
  const r = replay(next.messages)
  const committed: SessionCtx = { ...next, messages: r.messages }
  return { ...state, session: committed, base: r.base, turn: IDLE }
}

export function reduce(state: MachineState, event: MachineEvent): MachineState {
  const { turn, base, session } = state
  const busy = turn.kind === 'running' || turn.kind === 'canceling'

  switch (event.type) {
    case 'SUBMIT_IDEA': {
      if (busy || base.kind !== 'idea') return state
      // A session saved with clarify messages keeps them and its Claude session: the turn resumes it.
      const resumed = session && session.messages.length > 0 ? session : null
      const ctx: SessionCtx = resumed ?? { id: event.session.id, intent: event.session.intent, claudeSessionId: null, messages: [] }
      // The turn starts as `{}`; the keyword step and the link matching add their picks (`PICKS_CHOSEN`).
      return start(state, ctx, pending(ctx, 'generate', event.at, {}))
    }
    case 'REFINE': {
      if (busy || !session || base.kind !== 'result') return state
      return start(state, session, pending(session, 'refine', event.at, { message: event.message, files: event.files }))
    }
    case 'PICKS_CHOSEN': {
      if (turn.kind !== 'running' || !turn.choosing) return state
      const p = withPicks(pendingOf(turn), event.keywords, event.links)
      return { ...state, turn: { kind: 'running', ...p } }
    }
    case 'TURN_OK':
      return turn.kind === 'running' ? turnOk(state, turn, event.claudeSessionId, event.data, event.at) : state
    case 'TURN_FAILED': {
      if (turn.kind !== 'running') return state
      const p = pendingOf(turn)
      return { ...state, turn: { kind: 'error', code: event.code, ...p } }
    }
    case 'CANCEL': {
      if (turn.kind !== 'running') return state
      const p = pendingOf(turn)
      return { ...state, turn: { kind: 'canceling', ...p } }
    }
    case 'CANCEL_DONE':
      return turn.kind === 'canceling' ? { ...state, turn: IDLE } : state
    case 'RETRY': {
      if (turn.kind !== 'error' || recoveryFor(turn.code) !== 'retry') return state
      // Keywords already chosen are resent as stored; without them the keyword step is tried again.
      const p = { ...pendingOf(turn), choosing: needsChoice(turn.step, turn.request) }
      return { ...state, turn: { kind: 'running', ...p }, runs: state.runs + 1 }
    }
    case 'RESTART_WITH_HISTORY': {
      if (turn.kind !== 'error' || recoveryFor(turn.code) !== 'restart_with_history' || !session) return state
      const p = pendingOf(turn)
      const request: TurnRequest = {
        ...p.request,
        claudeSessionId: null,
        history: session.messages.slice(-MAX_HISTORY),
      }
      return {
        ...state,
        session: { ...session, claudeSessionId: null },
        turn: { kind: 'running', ...p, request, choosing: needsChoice(p.step, request) },
        runs: state.runs + 1,
      }
    }
  }
}
