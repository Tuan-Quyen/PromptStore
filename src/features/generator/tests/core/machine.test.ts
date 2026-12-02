import { describe, expect, it } from 'vitest'
import type { Answer, ClarifyResponse, GenerationResult, Message } from '@shared/generator'
import type { LibraryItemInput } from '@shared/library'
import {
  emptyState,
  initialState,
  isBusy,
  parseMessages,
  recoveryFor,
  reduce,
  statusAfterFailure,
  statusAfterOk,
  statusBeforeTurn,
  viewOf,
  type LoadedSession,
  type MachineEvent,
  type MachineState,
} from '../../machine'

const SID = crypto.randomUUID()
const CLAUDE_1 = crypto.randomUUID()
const CLAUDE_2 = crypto.randomUUID()
const INTENT = 'A prompt that reviews SQL'
const ITEMS: LibraryItemInput[] = [
  { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Build a feature' },
  { type: 'mcp', plugin: '', name: 'github', description: null },
]
const T = (n: number) => `2026-12-02T10:00:0${n}.000Z`

const question = (id: string, recommended = 'a'): ClarifyResponse['questions'][number] => ({
  id,
  text: `Question ${id}?`,
  options: [
    { id: 'a', label: 'Option A' },
    { id: 'b', label: 'Option B' },
  ],
  recommendedOptionId: recommended,
})
const clarifyOf = (...ids: string[]): ClarifyResponse => ({
  summary: 'Summary',
  assumptions: ['An assumption'],
  questions: ids.map((id) => question(id, id === 'q2' ? 'b' : 'a')),
})
const prompt = (content = 'Review this SQL with /technical-team:feature.'): GenerationResult => ({
  name: 'sql-review',
  summary: 'Reviews SQL',
  files: [{ path: 'prompt.md', content }],
})

const idea = { id: SID, intent: INTENT, libraryItems: ITEMS }
const answer = (questionId: string, optionId: string | null, freeText: string | null = null): Answer => ({
  questionId,
  optionId,
  freeText,
})

function run(state: MachineState, ...events: MachineEvent[]): MachineState {
  return events.reduce(reduce, state)
}

/** idea -> first clarify reply with the given questions. */
function clarifying(...ids: string[]): MachineState {
  return run(
    emptyState,
    { type: 'SUBMIT_IDEA', session: idea, at: T(1) },
    { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf(...ids), at: T(2) },
  )
}

/** Answers `round` rounds then lands on the next clarify reply (each with 2 questions). */
function atRound(round: 1 | 2 | 3): MachineState {
  let state = clarifying('q1', 'q2')
  for (let r = 1; r < round; r++) {
    state = run(
      state,
      { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) },
      { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1', 'q2'), at: T(4) },
    )
  }
  return state
}

function resulting(): MachineState {
  return run(
    clarifying('q1'),
    { type: 'GENERATE_NOW', answers: [], at: T(3) },
    { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(4) },
  )
}

const user = (step: Message['step'], payload: Message['payload'], at = T(1)): Message => ({
  role: 'user',
  step,
  payload,
  at,
})
const assistant = (step: Message['step'], payload: unknown, at = T(2)): Message => ({
  role: 'assistant',
  step,
  payload: payload as Message['payload'],
  at,
})
const loaded = (messages: unknown, over: Partial<LoadedSession> = {}): LoadedSession => ({
  id: SID,
  intent: INTENT,
  library_items: ITEMS,
  claude_session_id: CLAUDE_1,
  messages,
  ...over,
})

describe('Library items (LIB-AC21, AC22)', () => {
  it('every turn request carries the session items, untouched', () => {
    const s = run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) })
    expect(s.session?.libraryItems).toEqual(ITEMS)
    expect(s.turn.kind === 'running' && s.turn.request.libraryItems).toEqual(ITEMS)
    const gen = run(
      s,
      { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) },
      { type: 'GENERATE_NOW', answers: [], at: T(3) },
    )
    expect(gen.turn.kind === 'running' && gen.turn.request.libraryItems).toEqual(ITEMS)
    const refined = run(resulting(), { type: 'REFINE', message: 'shorter', files: prompt().files, at: T(5) })
    expect(refined.turn.kind === 'running' && refined.turn.request.libraryItems).toEqual(ITEMS)
  })

  it('zero items is allowed and sent as an empty list', () => {
    const s = run(emptyState, { type: 'SUBMIT_IDEA', session: { ...idea, libraryItems: [] }, at: T(1) })
    expect(s.turn.kind === 'running' && s.turn.request.libraryItems).toEqual([])
  })

  it('a restart with history keeps the items', () => {
    const failed = run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'TURN_FAILED', code: 'session_expired' })
    const restarted = reduce(failed, { type: 'RESTART_WITH_HISTORY' })
    expect(restarted.turn.kind === 'running' && restarted.turn.request).toMatchObject({ libraryItems: ITEMS, claudeSessionId: null })
  })

  it('a generate reply with two files is a schema violation (exactly one prompt file)', () => {
    const running = run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) })
    const two: GenerationResult = { ...prompt(), files: [...prompt().files, { path: 'extra.md', content: 'x' }] }
    const s = reduce(running, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: two, at: T(4) })
    expect(s.turn).toMatchObject({ kind: 'error', code: 'schema_violation' })
  })

  it('a stored two-file generate reply is dropped as an invalid message on load', () => {
    const two = { ...prompt(), files: [...prompt().files, { path: 'extra.md', content: 'x' }] }
    const firstTurn = [user('clarify', {}), assistant('clarify', clarifyOf('q1', 'q2'))]
    const s = initialState(loaded([...firstTurn, user('generate', { answers: [] }, T(3)), assistant('generate', two, T(4))]), T(9))
    expect(s.base.kind).toBe('clarify')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', step: 'generate' })
  })
})

describe('idea -> clarify', () => {
  it('SUBMIT_IDEA starts a clarify turn for the new session (PROM-AC29)', () => {
    const s = reduce(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) })
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.turn).toMatchObject({
      kind: 'running',
      step: 'clarify',
      request: { sessionId: SID, claudeSessionId: null, step: 'clarify', libraryItems: ITEMS, intent: INTENT },
      userMessage: { role: 'user', step: 'clarify', payload: {}, at: T(1) },
    })
    expect(s.session).toMatchObject({ id: SID, claudeSessionId: null, messages: [] })
    expect(viewOf(s)).toBe('idea')
  })

  it('TURN_OK commits user+assistant, stores the resume id and shows round 1 (PROM-AC31)', () => {
    const s = clarifying('q1', 'q2')
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1, answers: [] })
    expect(s.base.kind === 'clarify' && s.base.response.questions).toHaveLength(2)
    expect(s.session?.claudeSessionId).toBe(CLAUDE_1)
    expect(s.session?.messages.map((m) => [m.role, m.step])).toEqual([
      ['user', 'clarify'],
      ['assistant', 'clarify'],
    ])
    expect(viewOf(s)).toBe('clarify')
  })

  it('SUBMIT_IDEA is ignored once the idea has moved on', () => {
    const s = clarifying('q1')
    expect(reduce(s, { type: 'SUBMIT_IDEA', session: idea, at: T(5) })).toBe(s)
  })
})

describe('clarify rounds (PROM-AC32, AC33, AC34)', () => {
  it('SUBMIT_ANSWERS resumes the Claude session and counts the round (AC32)', () => {
    const s = reduce(clarifying('q1', 'q2'), {
      type: 'SUBMIT_ANSWERS',
      answers: [answer('q1', 'b'), answer('q2', null, 'my own')],
      at: T(3),
    })
    expect(s.turn).toMatchObject({
      kind: 'running',
      step: 'clarify',
      request: {
        claudeSessionId: CLAUDE_1,
        step: 'clarify',
        answers: [answer('q1', 'b'), answer('q2', null, 'my own')],
      },
      userMessage: { role: 'user', step: 'clarify', payload: { answers: [answer('q1', 'b'), answer('q2', null, 'my own')] } },
    })
    const next = reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_2, data: clarifyOf('q1'), at: T(4) })
    expect(next.base).toMatchObject({ kind: 'clarify', round: 2 })
    expect(next.base.kind === 'clarify' && next.base.answers).toEqual([answer('q1', 'b'), answer('q2', null, 'my own')])
    expect(next.session?.claudeSessionId).toBe(CLAUDE_2)
    expect(next.session?.messages).toHaveLength(4)
  })

  it('unanswered or invalid answers fall back to the recommended option; unknown questions are dropped', () => {
    const s = reduce(clarifying('q1', 'q2'), {
      type: 'SUBMIT_ANSWERS',
      answers: [answer('q1', 'zzz'), answer('ghost', 'a'), answer('q2', null, '   ')],
      at: T(3),
    })
    expect(s.turn.kind === 'running' && s.turn.request.answers).toEqual([answer('q1', 'a'), answer('q2', 'b')])
  })

  it('round 3 submit goes straight to generate, no 4th clarify (AC33)', () => {
    const s = reduce(atRound(3), { type: 'SUBMIT_ANSWERS', answers: [answer('q1', 'b')], at: T(5) })
    expect(s.base).toMatchObject({ kind: 'clarify', round: 3 })
    expect(s.turn).toMatchObject({ kind: 'running', step: 'generate', request: { step: 'generate' } })
    expect(viewOf(s)).toBe('generating')
  })

  it('round 1 and 2 submit stay on step clarify', () => {
    for (const round of [1, 2] as const) {
      const s = reduce(atRound(round), { type: 'SUBMIT_ANSWERS', answers: [], at: T(5) })
      expect(s.turn).toMatchObject({ kind: 'running', step: 'clarify' })
    }
  })

  it('GENERATE_NOW from any round generates with answers so far, recommended for the rest (AC34)', () => {
    for (const round of [1, 2, 3] as const) {
      const s = reduce(atRound(round), { type: 'GENERATE_NOW', answers: [answer('q1', 'b')], at: T(5) })
      expect(s.turn).toMatchObject({
        kind: 'running',
        step: 'generate',
        request: { step: 'generate', claudeSessionId: CLAUDE_1, answers: [answer('q1', 'b'), answer('q2', 'b')] },
        userMessage: { step: 'generate' },
      })
      expect(viewOf(s)).toBe('generating')
    }
  })

  it('generate TURN_OK ends in result with the generated files (view result)', () => {
    const s = resulting()
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(viewOf(s)).toBe('result')
  })

  it('clarify events do nothing outside a clarify base', () => {
    const clarifyEvents: MachineEvent[] = [
      { type: 'SUBMIT_ANSWERS', answers: [], at: T(5) },
      { type: 'GENERATE_NOW', answers: [], at: T(5) },
    ]
    for (const ev of clarifyEvents) {
      expect(reduce(emptyState, ev)).toBe(emptyState)
      const r = resulting()
      expect(reduce(r, ev)).toBe(r)
    }
  })
})

describe('0 questions (PROM-E12)', () => {
  it('a clarify reply with 0 questions starts generate at once', () => {
    const s = clarifying()
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1 })
    expect(s.turn).toMatchObject({
      kind: 'running',
      step: 'generate',
      request: { step: 'generate', claudeSessionId: CLAUDE_1, answers: [] },
      userMessage: { role: 'user', step: 'generate', payload: { answers: [] } },
    })
    expect(viewOf(s)).toBe('generating')
    const done = reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(4) })
    expect(done.base.kind).toBe('result')
    expect(done.session?.messages.map((m) => `${m.role}:${m.step}`)).toEqual([
      'user:clarify',
      'assistant:clarify',
      'user:generate',
      'assistant:generate',
    ])
  })

  it('after canceling that generate the user can still GENERATE_NOW', () => {
    const s = run(clarifying(), { type: 'CANCEL' }, { type: 'CANCEL_DONE' })
    expect(s.turn).toEqual({ kind: 'idle' })
    const again = reduce(s, { type: 'GENERATE_NOW', answers: [], at: T(6) })
    expect(again.turn).toMatchObject({ kind: 'running', step: 'generate' })
  })
})

describe('refine', () => {
  it('REFINE sends the current files and message, and TURN_OK replaces the result (PROM-AC37)', () => {
    const files = [{ path: 'prompt.md', content: 'edited' }]
    const s = reduce(resulting(), { type: 'REFINE', message: 'shorter', files, at: T(5) })
    expect(s.turn).toMatchObject({
      kind: 'running',
      step: 'refine',
      request: { step: 'refine', message: 'shorter', files },
      userMessage: { payload: { message: 'shorter', files } },
    })
    expect(viewOf(s)).toBe('generating')
    const next = reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt('# shorter'), at: T(6) })
    expect(next.base).toEqual({ kind: 'result', result: prompt('# shorter') })
    expect(next.session?.messages).toHaveLength(6)
  })

  it('REFINE is ignored before a result', () => {
    const s = clarifying('q1')
    expect(reduce(s, { type: 'REFINE', message: 'x', files: [], at: T(5) })).toBe(s)
  })
})

describe('one request per session (PROM-E15)', () => {
  const events: MachineEvent[] = [
    { type: 'SUBMIT_IDEA', session: idea, at: T(8) },
    { type: 'SUBMIT_ANSWERS', answers: [], at: T(8) },
    { type: 'GENERATE_NOW', answers: [], at: T(8) },
    { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(8) },
  ]

  it('every submit event is a no-op while running (same state reference)', () => {
    const states = [
      reduce(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }),
      reduce(clarifying('q1'), { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) }),
      reduce(resulting(), { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(3) }),
    ]
    for (const s of states) {
      expect(isBusy(s)).toBe(true)
      for (const ev of events) expect(reduce(s, ev)).toBe(s)
    }
  })

  it('every submit event is a no-op while canceling (D5)', () => {
    const s = reduce(reduce(clarifying('q1'), { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) }), { type: 'CANCEL' })
    expect(s.turn.kind).toBe('canceling')
    expect(isBusy(s)).toBe(true)
    for (const ev of events) expect(reduce(s, ev)).toBe(s)
  })

  it('is not busy when idle or in error', () => {
    expect(isBusy(clarifying('q1'))).toBe(false)
    const failed = run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'TURN_FAILED', code: 'timeout' })
    expect(isBusy(failed)).toBe(false)
  })
})

describe('cancel (PROM-AC40, D5)', () => {
  it('CANCEL -> canceling, and only CANCEL_DONE returns to the unchanged base with nothing committed', () => {
    const before = atRound(2)
    const running = reduce(before, { type: 'SUBMIT_ANSWERS', answers: [], at: T(5) })
    const canceling = reduce(running, { type: 'CANCEL' })
    expect(canceling.turn).toMatchObject({ kind: 'canceling', step: 'clarify' })
    const done = reduce(canceling, { type: 'CANCEL_DONE' })
    expect(done).toEqual({ ...before, turn: { kind: 'idle' } })
    expect(done.session?.messages).toBe(before.session?.messages)
  })

  it('cancel of a generate returns to the clarify step; of a refine to the result', () => {
    const gen = run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'CANCEL' })
    expect(viewOf(gen)).toBe('generating')
    expect(viewOf(reduce(gen, { type: 'CANCEL_DONE' }))).toBe('clarify')
    const ref = run(resulting(), { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(5) }, { type: 'CANCEL' })
    expect(viewOf(reduce(ref, { type: 'CANCEL_DONE' }))).toBe('result')
  })

  it('ignores TURN_OK and TURN_FAILED while canceling (the abort must not flip to error)', () => {
    const canceling = run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'CANCEL' })
    expect(reduce(canceling, { type: 'TURN_FAILED', code: 'aborted' })).toBe(canceling)
    expect(reduce(canceling, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(9) })).toBe(canceling)
  })

  it('CANCEL, CANCEL_DONE are no-ops when not applicable', () => {
    const s = clarifying('q1')
    expect(reduce(s, { type: 'CANCEL' })).toBe(s)
    expect(reduce(s, { type: 'CANCEL_DONE' })).toBe(s)
  })
})

describe('errors and recovery', () => {
  const generating = () => run(clarifying('q1'), { type: 'GENERATE_NOW', answers: [], at: T(3) })

  it('TURN_FAILED keeps the base and the session, and the request for retry', () => {
    const running = generating()
    const s = reduce(running, { type: 'TURN_FAILED', code: 'timeout' })
    expect(s.base).toBe(running.base)
    expect(s.session).toBe(running.session)
    expect(s.turn).toMatchObject({ kind: 'error', code: 'timeout', step: 'generate' })
    expect(viewOf(s)).toBe('clarify')
  })

  it('RETRY re-runs the same request for every code except session_expired', () => {
    for (const code of ['timeout', 'claude_failed', 'claude_unavailable', 'unreachable', 'schema_violation', 'canceled', 'session_busy', 'interrupted']) {
      const failed = reduce(generating(), { type: 'TURN_FAILED', code })
      const retried = reduce(failed, { type: 'RETRY' })
      expect(retried.turn).toMatchObject({ kind: 'running', step: 'generate' })
      if (failed.turn.kind === 'error' && retried.turn.kind === 'running') {
        expect(retried.turn.request).toEqual(failed.turn.request)
        expect(retried.turn.userMessage).toEqual(failed.turn.userMessage)
      }
      expect(recoveryFor(code)).toBe('retry')
      expect(reduce(failed, { type: 'RESTART_WITH_HISTORY' })).toBe(failed)
    }
  })

  it('a 200 whose data violates the schema -> error schema_violation, nothing committed, session kept (PROM-AC35)', () => {
    const running = generating()
    const bad = { summary: 'x', assumptions: [], questions: [] }
    const s = reduce(running, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: bad as unknown as GenerationResult, at: T(4) })
    expect(s.turn).toMatchObject({ kind: 'error', code: 'schema_violation' })
    expect(s.session).toBe(running.session)
    expect(s.base).toBe(running.base)
    const blankMain = reduce(running, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt('  '), at: T(4) })
    expect(blankMain.turn).toMatchObject({ kind: 'error', code: 'schema_violation' })
    expect(reduce(s, { type: 'RETRY' }).turn.kind).toBe('running')
  })

  it('session_expired offers RESTART_WITH_HISTORY (PROM-E14), not RETRY', () => {
    const before = atRound(2)
    const failed = run(before, { type: 'SUBMIT_ANSWERS', answers: [answer('q1', 'b')], at: T(5) }, { type: 'TURN_FAILED', code: 'session_expired' })
    expect(recoveryFor('session_expired')).toBe('restart_with_history')
    expect(reduce(failed, { type: 'RETRY' })).toBe(failed)
    const restarted = reduce(failed, { type: 'RESTART_WITH_HISTORY' })
    expect(restarted.turn).toMatchObject({
      kind: 'running',
      step: 'clarify',
      request: { claudeSessionId: null, step: 'clarify', answers: [answer('q1', 'b'), answer('q2', 'b')], history: before.session?.messages },
    })
    // The pending user message is not part of the history.
    if (restarted.turn.kind === 'running') expect(restarted.turn.request.history).toHaveLength(4)
    expect(restarted.session?.claudeSessionId).toBeNull()
    const ok = reduce(restarted, { type: 'TURN_OK', claudeSessionId: CLAUDE_2, data: clarifyOf('q1'), at: T(6) })
    expect(ok.session?.claudeSessionId).toBe(CLAUDE_2)
    expect(ok.base).toMatchObject({ kind: 'clarify', round: 3 })
  })

  it('RETRY and RESTART_WITH_HISTORY do nothing without an error', () => {
    const s = clarifying('q1')
    expect(reduce(s, { type: 'RETRY' })).toBe(s)
    expect(reduce(s, { type: 'RESTART_WITH_HISTORY' })).toBe(s)
  })

  it('TURN_FAILED and TURN_OK are ignored when no turn is running', () => {
    const s = clarifying('q1')
    expect(reduce(s, { type: 'TURN_FAILED', code: 'timeout' })).toBe(s)
    expect(reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(9) })).toBe(s)
  })

  it('a submit from an error state starts a fresh turn', () => {
    const failed = reduce(generating(), { type: 'TURN_FAILED', code: 'timeout' })
    const s = reduce(failed, { type: 'SUBMIT_ANSWERS', answers: [], at: T(7) })
    expect(s.turn).toMatchObject({ kind: 'running', step: 'clarify' })
  })
})

describe('status helpers (D3)', () => {
  it('maps steps and outcomes to the row status', () => {
    expect(statusBeforeTurn('clarify')).toBe('clarifying')
    expect(statusBeforeTurn('generate')).toBe('generating')
    expect(statusBeforeTurn('refine')).toBe('generating')
    expect(statusAfterOk('clarify')).toBe('clarifying')
    expect(statusAfterOk('generate')).toBe('ready')
    expect(statusAfterOk('refine')).toBe('ready')
    expect(statusAfterFailure('canceled')).toBe('canceled')
    expect(statusAfterFailure('timeout')).toBe('error')
    expect(statusAfterFailure('interrupted')).toBe('error')
  })
})

describe('purity', () => {
  it('does not mutate the input state', () => {
    const s = clarifying('q1', 'q2')
    const snapshot = structuredClone(s)
    reduce(s, { type: 'SUBMIT_ANSWERS', answers: [answer('q1', 'b')], at: T(3) })
    reduce(s, { type: 'GENERATE_NOW', answers: [], at: T(3) })
    expect(s).toEqual(snapshot)
  })
})

describe('initialState from a loaded session (PROM-AC61, E18)', () => {
  const firstTurn = [user('clarify', {}), assistant('clarify', clarifyOf('q1', 'q2'))]

  it('null = a new session on the idea step', () => {
    expect(initialState(null, T(9))).toBe(emptyState)
    expect(viewOf(emptyState)).toBe('idea')
  })

  it('last assistant message is a clarify reply -> the saved clarify step, idle, resume id kept (AC61 clarifying)', () => {
    const s = initialState(loaded(firstTurn), T(9))
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1, answers: [] })
    expect(s.session).toMatchObject({ id: SID, intent: INTENT, libraryItems: ITEMS, claudeSessionId: CLAUDE_1 })
    expect(s.session?.messages).toHaveLength(2)
  })

  it('round count and previous answers come from the messages', () => {
    const a = [answer('q1', 'b'), answer('q2', 'b')]
    const messages = [
      ...firstTurn,
      user('clarify', { answers: a }, T(3)),
      assistant('clarify', clarifyOf('q1'), T(4)),
    ]
    const s = initialState(loaded(messages), T(9))
    expect(s.base).toMatchObject({ kind: 'clarify', round: 2, answers: a })
  })

  it('last assistant message is a generation -> result view, idle (AC61 ready)', () => {
    const messages = [
      ...firstTurn,
      user('generate', { answers: [] }, T(3)),
      assistant('generate', prompt(), T(4)),
    ]
    const s = initialState(loaded(messages), T(9))
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(viewOf(s)).toBe('result')
  })

  it('a refine reply replaces the result; the last valid assistant message wins', () => {
    const messages = [
      ...firstTurn,
      user('generate', { answers: [] }, T(3)),
      assistant('generate', prompt(), T(4)),
      user('refine', { message: 'shorter', files: prompt().files }, T(5)),
      assistant('refine', prompt('# shorter'), T(6)),
    ]
    expect(initialState(loaded(messages), T(9)).base).toEqual({ kind: 'result', result: prompt('# shorter') })
  })

  it('trailing user message -> base from earlier messages + error interrupted with the rebuilt request (AC61 error/generating, E18)', () => {
    const a = [answer('q1', 'b'), answer('q2', 'b')]
    const messages = [...firstTurn, user('generate', { answers: a }, T(3))]
    const s = initialState(loaded(messages), T(9))
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1 })
    expect(s.turn).toMatchObject({
      kind: 'error',
      code: 'interrupted',
      step: 'generate',
      request: { sessionId: SID, claudeSessionId: CLAUDE_1, step: 'generate', libraryItems: ITEMS, intent: INTENT, answers: a },
      userMessage: messages[2],
    })
    expect(s.session?.messages).toHaveLength(2)
    const retried = reduce(s, { type: 'RETRY' })
    expect(retried.turn).toMatchObject({ kind: 'running', step: 'generate' })
    const ok = reduce(retried, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(5) })
    expect(ok.base.kind).toBe('result')
    expect(ok.session?.messages).toHaveLength(4)
  })

  it('a trailing refine message rebuilds message and files; base stays the previous result', () => {
    const files = [{ path: 'prompt.md', content: 'edited' }]
    const messages = [
      ...firstTurn,
      user('generate', { answers: [] }, T(3)),
      assistant('generate', prompt(), T(4)),
      user('refine', { message: 'shorter', files }, T(5)),
    ]
    const s = initialState(loaded(messages), T(9))
    expect(s.base.kind).toBe('result')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', request: { step: 'refine', message: 'shorter', files } })
  })

  it('a session with no valid message is idea + interrupted first clarify turn stamped with the given time', () => {
    for (const raw of [[], null, 'oops', { a: 1 }, undefined]) {
      const s = initialState(loaded(raw), T(9))
      expect(s.base).toEqual({ kind: 'idea' })
      expect(s.turn).toMatchObject({
        kind: 'error',
        code: 'interrupted',
        step: 'clarify',
        request: { step: 'clarify', claudeSessionId: CLAUDE_1, intent: INTENT },
        userMessage: { role: 'user', step: 'clarify', at: T(9) },
      })
    }
  })

  it('garbage mid-array keeps the longest valid prefix and never throws', () => {
    const a = [answer('q1', 'b')]
    const messages = [
      ...firstTurn,
      user('clarify', { answers: a }, T(3)),
      { role: 'assistant', step: 'clarify', payload: { summary: '', questions: 'no' }, at: T(4) },
      user('generate', { answers: [] }, T(5)),
      assistant('generate', prompt(), T(6)),
    ]
    const s = initialState(loaded(messages), T(9))
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1 })
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', request: { step: 'clarify', answers: a } })
    expect(() => initialState(loaded([42, null, 'x', [], {}]), T(9))).not.toThrow()
  })

  it('rejects a generation that is not a single non-blank file (D4 blank file) as an invalid message', () => {
    const messages = [...firstTurn, user('generate', { answers: [] }, T(3)), assistant('generate', prompt('  '), T(4))]
    const s = initialState(loaded(messages), T(9))
    expect(s.base.kind).toBe('clarify')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', step: 'generate' })
  })

  it('enforces role alternation and step order (max 3 clarify rounds)', () => {
    const pair = (n: number): Message[] => [user('clarify', { answers: [] }, T(n)), assistant('clarify', clarifyOf('q1'), T(n))]
    const four = [...pair(1), ...pair(2), ...pair(3), ...pair(4)]
    expect(parseMessages(four)).toHaveLength(6)
    expect(initialState(loaded(four), T(9)).base).toMatchObject({ kind: 'clarify', round: 3 })
    expect(parseMessages([assistant('clarify', clarifyOf('q1'))])).toEqual([])
    expect(parseMessages([user('refine', { message: 'x', files: prompt().files })])).toEqual([])
    expect(parseMessages([user('generate', { answers: [] })])).toEqual([])
  })

  it('a clarify reply with 0 questions as the last message -> interrupted generate (E12 after reload)', () => {
    const s = initialState(loaded([user('clarify', {}), assistant('clarify', clarifyOf())]), T(9))
    expect(s.base).toMatchObject({ kind: 'clarify', round: 1 })
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', step: 'generate', request: { answers: [] } })
    const generating = reduce(s, { type: 'GENERATE_NOW', answers: [], at: T(9) })
    expect(generating.turn).toMatchObject({ kind: 'running', step: 'generate' })
  })

  it('is a function of messages only: the row status is not an input', () => {
    const messages = [...firstTurn, user('generate', { answers: [] }, T(3))]
    const base = initialState(loaded(messages), T(9))
    for (const status of ['clarifying', 'generating', 'ready', 'error', 'canceled']) {
      const withStatus = { ...loaded(messages), status } as LoadedSession
      expect(initialState(withStatus, T(9))).toEqual(base)
    }
  })

  it('an unusable claude_session_id restarts with history instead of --resume', () => {
    const messages = [...firstTurn, user('generate', { answers: [] }, T(3))]
    for (const claude_session_id of [null, 'not-a-uuid']) {
      const s = initialState(loaded(messages, { claude_session_id }), T(9))
      expect(s.session?.claudeSessionId).toBeNull()
      expect(s.turn).toMatchObject({ request: { claudeSessionId: null, history: firstTurn } })
    }
  })
})
