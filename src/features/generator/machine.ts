import {
  Answer,
  ClarifyResponse,
  GeneratedFile,
  MAX_ANSWERS,
  MAX_FILES,
  MAX_HISTORY,
  MAX_MESSAGE,
  Message,
  PromptResult,
  type GenerationResult,
  type Step,
  type TurnRequest,
} from '@shared/generator'
import { z } from 'zod'
import type { LibraryItemInput } from '@shared/library'
import type { BridgeErrorCode } from '@/lib/bridge'

/**
 * Generator state machine (ADR-0004, ARCHITECTURE § Key flows). Pure: `(state, event) -> state`, no clock,
 * no randomness, no I/O. The caller (a hook) runs the effects: it reads `state.turn` when it becomes
 * `running` (write the user message, call `runTurn`), and feeds the outcome back as an event. Timestamps
 * and ids come in on events.
 *
 * State = base x turn:
 * - `base` is derived only from the committed `messages` (idea | clarify(round) | result) and advances
 *   only on `TURN_OK`.
 * - `turn` is `idle | running | canceling | error`; the view "generating" is a running or canceling
 *   generate/refine turn. After `CANCEL_DONE` or `TURN_FAILED` the base is unchanged (previous step).
 * - `status` of the DB row is a badge only and is never an input.
 */

export const MAX_CLARIFY_ROUNDS = 3

export type Round = 1 | 2 | 3

/** Bridge codes (`BridgeError.code`) plus `interrupted` (a user message with no reply, found on load). */
export type TurnErrorCode = BridgeErrorCode | 'interrupted'

export type Base =
  | { kind: 'idea' }
  /** `answers` = everything answered in earlier rounds (display only); `response.questions` may be empty (E12). */
  | { kind: 'clarify'; round: Round; response: ClarifyResponse; answers: Answer[] }
  | { kind: 'result'; result: GenerationResult }

/** The turn about to run or that ran: what the hook sends and what it wrote before sending (D3). */
export type PendingTurn = { step: Step; request: TurnRequest; userMessage: Message }

export type Turn =
  | { kind: 'idle' }
  | ({ kind: 'running' } & PendingTurn)
  | ({ kind: 'canceling' } & PendingTurn)
  | ({ kind: 'error'; code: TurnErrorCode } & PendingTurn)

export type SessionCtx = {
  id: string
  intent: string
  /** Library items chosen on the idea page, sent with every turn (LIB-AC22). */
  libraryItems: LibraryItemInput[]
  /** Resume id for the next turn; `null` before the first reply or after a restart (E14). */
  claudeSessionId: string | null
  /** Committed pairs only (user, assistant, user, assistant...): never the pending user message. */
  messages: Message[]
}

export type MachineState = { session: SessionCtx | null; base: Base; turn: Turn }

export type View = 'idea' | 'clarify' | 'generating' | 'result'

export type MachineEvent =
  | { type: 'SUBMIT_IDEA'; session: { id: string; intent: string; libraryItems: LibraryItemInput[] }; at: string }
  | { type: 'SUBMIT_ANSWERS'; answers: Answer[]; at: string }
  | { type: 'GENERATE_NOW'; answers: Answer[]; at: string }
  | { type: 'REFINE'; message: string; files: GeneratedFile[]; at: string }
  | { type: 'TURN_OK'; claudeSessionId: string; data: ClarifyResponse | GenerationResult; at: string }
  | { type: 'TURN_FAILED'; code: TurnErrorCode }
  | { type: 'CANCEL' }
  | { type: 'CANCEL_DONE' }
  | { type: 'RETRY' }
  | { type: 'RESTART_WITH_HISTORY' }

/** The slice of a `generator_sessions` row the machine needs; `messages` is raw jsonb (never trusted). */
export type LoadedSession = {
  id: string
  intent: string
  library_items: LibraryItemInput[]
  claude_session_id: string | null
  messages: unknown
}

export type SessionStatus = 'clarifying' | 'generating' | 'ready' | 'error' | 'canceled'

// ---------------------------------------------------------------------------------------------------
// Messages: validation and replay
// ---------------------------------------------------------------------------------------------------

const UserPayload = z.object({
  answers: z.array(Answer).max(MAX_ANSWERS).optional(),
  message: z.string().min(1).max(MAX_MESSAGE).optional(),
  files: z.array(GeneratedFile).min(1).max(MAX_FILES).optional(),
})
type UserPayload = z.infer<typeof UserPayload>

function userPayload(msg: Message): UserPayload | null {
  const parsed = UserPayload.safeParse(msg.payload)
  if (!parsed.success) return null
  const p = parsed.data
  if (msg.step === 'generate' && !p.answers) return null
  if (msg.step === 'refine' && (p.message === undefined || !p.files)) return null
  return p
}

type Replay = { messages: Message[]; base: Base; trailingUser: Message | null }

/**
 * Longest valid prefix of `raw`: each item a well-formed `Message`, roles alternating from `user`, steps in
 * order (clarify x1..3 -> generate -> refine*), user payloads and assistant payloads valid for their step
 * (a generate or refine reply is a `PromptResult`: exactly one non-blank file). Never throws. `messages` ends with a trailing user message when a turn had no reply.
 */
function replay(raw: unknown): Replay {
  const messages: Message[] = []
  let base: Base = { kind: 'idea' }
  let rounds = 0
  let phase: 'clarify' | 'result' = 'clarify'
  const answers: Answer[] = []
  let pendingAnswers: Answer[] = []

  const items: unknown[] = Array.isArray(raw) ? raw : []
  for (const [i, item] of items.entries()) {
    const parsed = Message.safeParse(item)
    if (!parsed.success) break
    const msg = parsed.data
    if (msg.role !== (i % 2 === 0 ? 'user' : 'assistant')) break

    if (msg.role === 'user') {
      const stepOk =
        msg.step === 'clarify'
          ? phase === 'clarify' && rounds < MAX_CLARIFY_ROUNDS
          : msg.step === 'generate'
            ? phase === 'clarify' && rounds >= 1
            : phase === 'result'
      const payload = stepOk ? userPayload(msg) : null
      if (!payload) break
      pendingAnswers = payload.answers ?? []
    } else {
      const asked = messages[i - 1]
      if (msg.step !== asked.step) break
      if (msg.step === 'clarify') {
        const data = ClarifyResponse.safeParse(msg.payload)
        if (!data.success) break
        rounds += 1
        answers.push(...pendingAnswers)
        base = { kind: 'clarify', round: Math.min(rounds, MAX_CLARIFY_ROUNDS) as Round, response: data.data, answers: [...answers] }
      } else {
        const data = PromptResult.safeParse(msg.payload)
        if (!data.success) break
        phase = 'result'
        base = { kind: 'result', result: data.data }
      }
      pendingAnswers = []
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

function pending(ctx: SessionCtx, step: Step, at: string, extra: { answers?: Answer[]; message?: string; files?: GeneratedFile[] }): PendingTurn {
  const request: TurnRequest = {
    sessionId: ctx.id,
    claudeSessionId: ctx.claudeSessionId,
    step,
    libraryItems: ctx.libraryItems,
    intent: ctx.intent,
    ...extra,
  }
  const payload: Record<string, unknown> = { ...extra }
  return { step, request, userMessage: { role: 'user', step, payload: payload as Message['payload'], at } }
}

/** Rebuilds the pending turn from a stored user message (load found it unanswered: `interrupted`). */
function rebuild(ctx: SessionCtx, userMessage: Message): PendingTurn {
  const p = UserPayload.parse(userMessage.payload)
  const extra: { answers?: Answer[]; message?: string; files?: GeneratedFile[] } = {}
  if (p.answers) extra.answers = p.answers
  if (p.message !== undefined) extra.message = p.message
  if (p.files) extra.files = p.files
  const built = pending(ctx, userMessage.step, userMessage.at, extra)
  // A session that lost its Claude id but has history restarts with that history (as RESTART_WITH_HISTORY).
  if (ctx.claudeSessionId === null && ctx.messages.length > 0) {
    built.request = { ...built.request, history: ctx.messages.slice(-MAX_HISTORY) }
  }
  return { ...built, userMessage }
}

/** One answer per question: the given one, else the recommended option (PROM-AC34). Unknown ids dropped. */
function normalizeAnswers(response: ClarifyResponse, given: Answer[]): Answer[] {
  return response.questions.map((q) => {
    const a = given.find((x) => x.questionId === q.id)
    const freeText = a?.freeText?.trim() ? a.freeText : null
    const optionId = a?.optionId && q.options.some((o) => o.id === a.optionId) ? a.optionId : null
    if (optionId === null && freeText === null) return { questionId: q.id, optionId: q.recommendedOptionId, freeText: null }
    return { questionId: q.id, optionId, freeText }
  })
}

// ---------------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------------

const IDLE: Turn = { kind: 'idle' }

/** The pending turn without the `kind`/`code` of the turn state wrapping it. */
function pendingOf(turn: PendingTurn): PendingTurn {
  return { step: turn.step, request: turn.request, userMessage: turn.userMessage }
}

/** Empty state for `/generator` (no session yet). */
export const emptyState: MachineState = { session: null, base: { kind: 'idea' }, turn: IDLE }

const claudeId = z.uuid()

/**
 * Initial state of a loaded session, a function of `messages` only (PROM-AC61, E18): the base comes from the
 * last valid assistant message; a trailing user message (a turn that never got its reply) or a clarify reply
 * with 0 questions (E12) gives `error('interrupted')` with the request rebuilt, so Retry resumes it; a session
 * with no valid message is `idea` with `interrupted` for its first clarify turn. `null` = a new session.
 * `at` stamps the user message of a turn that has to be rebuilt without one (pure: the caller owns the clock).
 */
export function initialState(loaded: LoadedSession | null, at: string): MachineState {
  if (!loaded) return emptyState
  const r = replay(loaded.messages)
  const ctx: SessionCtx = {
    id: loaded.id,
    intent: loaded.intent,
    libraryItems: loaded.library_items,
    claudeSessionId: claudeId.safeParse(loaded.claude_session_id).data ?? null,
    messages: r.messages,
  }
  const interrupted = (p: PendingTurn): MachineState => ({
    session: ctx,
    base: r.base,
    turn: { kind: 'error', code: 'interrupted', ...p },
  })
  if (r.trailingUser) return interrupted(rebuild(ctx, r.trailingUser))
  if (r.base.kind === 'idea') return interrupted(pending(ctx, 'clarify', at, {}))
  if (r.base.kind === 'clarify' && r.base.response.questions.length === 0) {
    return interrupted(pending(ctx, 'generate', at, { answers: [] }))
  }
  return { session: ctx, base: r.base, turn: IDLE }
}

export function viewOf(state: MachineState): View {
  const { turn } = state
  if ((turn.kind === 'running' || turn.kind === 'canceling') && turn.step !== 'clarify') return 'generating'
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
export function statusBeforeTurn(step: Step): SessionStatus {
  return step === 'clarify' ? 'clarifying' : 'generating'
}

/** `status` to write with the assistant message after a 200 (D3). */
export function statusAfterOk(step: Step): SessionStatus {
  return step === 'clarify' ? 'clarifying' : 'ready'
}

/** `status` to write after a failure: only `error` or `canceled` (D3). A user cancel (CANCEL_DONE) passes `canceled`. */
export function statusAfterFailure(code: TurnErrorCode): SessionStatus {
  return code === 'canceled' ? 'canceled' : 'error'
}

// ---------------------------------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------------------------------

function start(state: MachineState, session: SessionCtx, p: PendingTurn): MachineState {
  return { ...state, session, turn: { kind: 'running', ...p } }
}

function turnOk(state: MachineState, turn: PendingTurn & { kind: 'running' }, claudeSessionId: string, data: unknown, at: string): MachineState {
  const ctx = state.session
  if (!ctx) return state
  const parsed =
    turn.step === 'clarify' ? ClarifyResponse.safeParse(data) : PromptResult.safeParse(data)
  if (!parsed.success) {
    const p = pendingOf(turn)
    return { ...state, turn: { kind: 'error', code: 'schema_violation', ...p } }
  }

  const assistant: Message = { role: 'assistant', step: turn.step, payload: parsed.data as Message['payload'], at }
  const next: SessionCtx = { ...ctx, claudeSessionId, messages: [...ctx.messages, turn.userMessage, assistant] }
  const r = replay(next.messages)
  const committed: SessionCtx = { ...next, messages: r.messages }
  const nextState: MachineState = { session: committed, base: r.base, turn: IDLE }

  // 0 questions: skip the clarify step and generate straight away (PROM-E12).
  if (r.base.kind === 'clarify' && r.base.response.questions.length === 0) {
    return start(nextState, committed, pending(committed, 'generate', at, { answers: [] }))
  }
  return nextState
}

export function reduce(state: MachineState, event: MachineEvent): MachineState {
  const { turn, base, session } = state
  const busy = turn.kind === 'running' || turn.kind === 'canceling'

  switch (event.type) {
    case 'SUBMIT_IDEA': {
      if (busy || base.kind !== 'idea') return state
      const ctx: SessionCtx = { ...event.session, claudeSessionId: null, messages: [] }
      return start(state, ctx, pending(ctx, 'clarify', event.at, {}))
    }
    case 'SUBMIT_ANSWERS': {
      if (busy || !session || base.kind !== 'clarify') return state
      const answers = normalizeAnswers(base.response, event.answers)
      // Round 3 answered: no more questions, generate (PROM-AC33).
      const step: Step = base.round >= MAX_CLARIFY_ROUNDS ? 'generate' : 'clarify'
      return start(state, session, pending(session, step, event.at, { answers }))
    }
    case 'GENERATE_NOW': {
      if (busy || !session || base.kind !== 'clarify') return state
      const answers = normalizeAnswers(base.response, event.answers)
      return start(state, session, pending(session, 'generate', event.at, { answers }))
    }
    case 'REFINE': {
      if (busy || !session || base.kind !== 'result') return state
      return start(state, session, pending(session, 'refine', event.at, { message: event.message, files: event.files }))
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
      const p = pendingOf(turn)
      return { ...state, turn: { kind: 'running', ...p } }
    }
    case 'RESTART_WITH_HISTORY': {
      if (turn.kind !== 'error' || recoveryFor(turn.code) !== 'restart_with_history' || !session) return state
      const p = pendingOf(turn)
      const request: TurnRequest = {
        ...p.request,
        claudeSessionId: null,
        history: session.messages.slice(-MAX_HISTORY),
      }
      return { ...state, session: { ...session, claudeSessionId: null }, turn: { kind: 'running', ...p, request } }
    }
  }
}
