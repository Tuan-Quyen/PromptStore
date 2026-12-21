import { describe, expect, it } from 'vitest'
import type { GenerationResult, Message } from '@shared/generator'
import type { KeywordPick } from '@shared/dictionary'
import type { LinkRef } from '@shared/library'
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
const KEYWORDS: KeywordPick[] = [
  { domain: 'Databases', keyword: 'PostgreSQL' },
  { domain: 'Core technical', keyword: 'Index' },
]
const LINKS: LinkRef[] = [
  { type: 'skill', plugin: 'technical-team', name: 'feature' },
  { type: 'mcp', plugin: '', name: 'github' },
]
const T = (n: number) => `2026-12-02T10:00:0${n}.000Z`

const prompt = (content = 'Review this SQL with /technical-team:feature.'): GenerationResult => ({
  name: 'sql-review',
  summary: 'Reviews SQL',
  files: [{ path: 'prompt.md', content }],
})
/** What a pre-GNOCL clarify reply looked like; the app never builds or validates one any more. */
const clarifyReply = { summary: 'Summary', assumptions: [], questions: [{ id: 'q1', text: 'Which?', options: [], recommendedOptionId: 'a' }] }

const idea = { id: SID, intent: INTENT }

function run(state: MachineState, ...events: MachineEvent[]): MachineState {
  return events.reduce(reduce, state)
}

/** idea -> generate turn running. */
function generating(): MachineState {
  return run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }, { type: 'PICKS_CHOSEN', keywords: KEYWORDS, links: LINKS })
}

function resulting(): MachineState {
  return reduce(generating(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(2) })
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
  claude_session_id: CLAUDE_1,
  messages,
  ...over,
})
const legacyPair = (n = 1): Message[] => [user('clarify', {}, T(n)), assistant('clarify', clarifyReply, T(n))]

describe('keywords and links of the turn (DICT)', () => {
  it('a new generate turn starts as {} and choosing; PICKS_CHOSEN puts the picks on the request and the stored message and ends choosing', () => {
    const first = reduce(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) })
    expect(first.turn).toMatchObject({ kind: 'running', choosing: true, userMessage: { payload: {} } })
    expect(first.turn.kind === 'running' && first.turn.request).not.toHaveProperty('keywords')
    const s = generating()
    expect(s.turn).toMatchObject({ kind: 'running', choosing: false })
    expect(s.turn.kind === 'running' && s.turn.request).toMatchObject({ keywords: KEYWORDS, links: LINKS })
    expect(s.turn.kind === 'running' && s.turn.userMessage.payload).toEqual({ keywords: KEYWORDS, links: LINKS })
    expect(s.session).not.toHaveProperty('libraryItems')
  })

  it('PICKS_CHOSEN does not start another run: the run count stays', () => {
    const first = reduce(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) })
    expect(reduce(first, { type: 'PICKS_CHOSEN', keywords: KEYWORDS, links: LINKS }).runs).toBe(first.runs)
  })

  it('keywords [] (the step answered, nothing fits) are stored; keywords absent (the step failed) store links alone', () => {
    const none = run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }, { type: 'PICKS_CHOSEN', keywords: [], links: [] })
    expect(none.turn.kind === 'running' && none.turn.userMessage.payload).toEqual({ keywords: [], links: [] })
    const failed = run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }, { type: 'PICKS_CHOSEN', links: [] })
    expect(failed.turn.kind === 'running' && failed.turn.userMessage.payload).toEqual({ links: [] })
    expect(failed.turn.kind === 'running' && failed.turn.request).not.toHaveProperty('keywords')
  })

  it('PICKS_CHOSEN is ignored when the picks are already there or the turn is canceling', () => {
    const s = generating()
    expect(reduce(s, { type: 'PICKS_CHOSEN', keywords: [], links: [] })).toBe(s)
    const canceling = run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }, { type: 'CANCEL' })
    expect(reduce(canceling, { type: 'PICKS_CHOSEN', keywords: KEYWORDS, links: [] })).toBe(canceling)
  })

  it('Retry resends chosen keywords as stored; without them the keyword step is tried again; both start a new run', () => {
    const chosen = run(generating(), { type: 'TURN_FAILED', code: 'timeout' }, { type: 'RETRY' })
    expect(chosen.turn).toMatchObject({ kind: 'running', choosing: false })
    expect(chosen.runs).toBe(generating().runs + 1)
    const failedStep = run(emptyState, { type: 'SUBMIT_IDEA', session: idea, at: T(1) }, { type: 'PICKS_CHOSEN', links: [] }, { type: 'TURN_FAILED', code: 'timeout' }, { type: 'RETRY' })
    expect(failedStep.turn).toMatchObject({ kind: 'running', choosing: true })
  })

  it('a refine turn carries no picks', () => {
    const refined = run(resulting(), { type: 'REFINE', message: 'shorter', files: prompt().files, at: T(5) })
    expect(refined.turn.kind === 'running' && refined.turn.request).not.toHaveProperty('keywords')
    expect(refined.turn.kind === 'running' && refined.turn.request).not.toHaveProperty('links')
  })

  it('a restart with history keeps the picks and does not choose again', () => {
    const failed = reduce(generating(), { type: 'TURN_FAILED', code: 'session_expired' })
    const restarted = reduce(failed, { type: 'RESTART_WITH_HISTORY' })
    expect(restarted.turn.kind === 'running' && restarted.turn.request).toMatchObject({ keywords: KEYWORDS, links: LINKS, claudeSessionId: null })
    expect(restarted.turn).toMatchObject({ choosing: false })
  })

  it('a stored unanswered generate message rebuilds its picks; a message without picks (before DICT) rebuilds none', () => {
    const withPicks = initialState(loaded([user('generate', { keywords: KEYWORDS, links: LINKS })]), T(9))
    expect(withPicks.turn).toMatchObject({ kind: 'error', code: 'interrupted', choosing: false, request: { keywords: KEYWORDS, links: LINKS } })
    const old = initialState(loaded([user('generate', {})]), T(9))
    expect(old.turn.kind === 'error' && old.turn.request).not.toHaveProperty('keywords')
    expect(old.turn).toMatchObject({ choosing: true })
  })

  it('more than 12 stored keywords, a duplicate pick or a bad shape ends the valid prefix', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ domain: 'Databases', keyword: `k${i}` }))
    for (const keywords of [many, [KEYWORDS[0], KEYWORDS[0]], [{ domain: '', keyword: 'x' }]]) {
      const s = initialState(loaded([user('generate', { keywords } as never)]), T(9))
      expect(s.turn.kind === 'error' && s.turn.userMessage.payload).toEqual({})
    }
  })

  it('a generate reply with two files is a schema violation (exactly one prompt file)', () => {
    const two: GenerationResult = { ...prompt(), files: [...prompt().files, { path: 'extra.md', content: 'x' }] }
    const s = reduce(generating(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: two, at: T(4) })
    expect(s.turn).toMatchObject({ kind: 'error', code: 'schema_violation' })
  })

  it('a stored two-file generate reply is dropped as an invalid message on load', () => {
    const two = { ...prompt(), files: [...prompt().files, { path: 'extra.md', content: 'x' }] }
    const s = initialState(loaded([user('generate', {}), assistant('generate', two)]), T(9))
    expect(s.base.kind).toBe('idea')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', step: 'generate' })
  })
})

describe('idea -> result (GNOCL)', () => {
  it('SUBMIT_IDEA starts one generate turn for the new session, no answers, no resume id', () => {
    const s = generating()
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.turn).toMatchObject({
      kind: 'running',
      step: 'generate',
      request: { sessionId: SID, claudeSessionId: null, step: 'generate', keywords: KEYWORDS, links: LINKS, intent: INTENT },
      userMessage: { role: 'user', step: 'generate', payload: {}, at: T(1) },
    })
    expect(s.turn.kind === 'running' && s.turn.request).not.toHaveProperty('answers')
    expect(s.session).toMatchObject({ id: SID, claudeSessionId: null, messages: [] })
    expect(viewOf(s)).toBe('generating')
  })

  it('TURN_OK commits user+assistant, stores the resume id and ends in the result view', () => {
    const s = resulting()
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(s.session?.claudeSessionId).toBe(CLAUDE_1)
    expect(s.session?.messages.map((m) => `${m.role}:${m.step}`)).toEqual(['user:generate', 'assistant:generate'])
    expect(viewOf(s)).toBe('result')
  })

  it('SUBMIT_IDEA is ignored once the idea has moved on', () => {
    const s = resulting()
    expect(reduce(s, { type: 'SUBMIT_IDEA', session: idea, at: T(5) })).toBe(s)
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
    expect(next.session?.messages).toHaveLength(4)
  })

  it('REFINE is ignored before a result', () => {
    expect(reduce(emptyState, { type: 'REFINE', message: 'x', files: [], at: T(5) })).toBe(emptyState)
  })
})

describe('one request per session (PROM-E15)', () => {
  const events: MachineEvent[] = [
    { type: 'SUBMIT_IDEA', session: idea, at: T(8) },
    { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(8) },
  ]

  it('every submit event is a no-op while running (same state reference)', () => {
    const states = [
      generating(),
      reduce(resulting(), { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(3) }),
    ]
    for (const s of states) {
      expect(isBusy(s)).toBe(true)
      for (const ev of events) expect(reduce(s, ev)).toBe(s)
    }
  })

  it('every submit event is a no-op while canceling (D5)', () => {
    const s = reduce(generating(), { type: 'CANCEL' })
    expect(s.turn.kind).toBe('canceling')
    expect(isBusy(s)).toBe(true)
    for (const ev of events) expect(reduce(s, ev)).toBe(s)
  })

  it('is not busy when idle or in error', () => {
    expect(isBusy(resulting())).toBe(false)
    expect(isBusy(reduce(generating(), { type: 'TURN_FAILED', code: 'timeout' }))).toBe(false)
  })
})

describe('cancel (PROM-AC40, D5)', () => {
  it('CANCEL -> canceling, and only CANCEL_DONE returns to the unchanged base with nothing committed', () => {
    const before = resulting()
    const running = reduce(before, { type: 'REFINE', message: 'x', files: prompt().files, at: T(5) })
    const canceling = reduce(running, { type: 'CANCEL' })
    expect(canceling.turn).toMatchObject({ kind: 'canceling', step: 'refine' })
    const done = reduce(canceling, { type: 'CANCEL_DONE' })
    expect(done).toEqual({ ...before, runs: before.runs + 1, turn: { kind: 'idle' } })
    expect(done.session?.messages).toBe(before.session?.messages)
  })

  it('cancel of the first generate returns to the idea; of a refine to the result', () => {
    const gen = run(generating(), { type: 'CANCEL' })
    expect(viewOf(gen)).toBe('generating')
    expect(viewOf(reduce(gen, { type: 'CANCEL_DONE' }))).toBe('idea')
    const ref = run(resulting(), { type: 'REFINE', message: 'x', files: [{ path: 'a.md', content: 'x' }], at: T(5) }, { type: 'CANCEL' })
    expect(viewOf(reduce(ref, { type: 'CANCEL_DONE' }))).toBe('result')
  })

  it('ignores TURN_OK and TURN_FAILED while canceling (the abort must not flip to error)', () => {
    const canceling = run(generating(), { type: 'CANCEL' })
    expect(reduce(canceling, { type: 'TURN_FAILED', code: 'aborted' })).toBe(canceling)
    expect(reduce(canceling, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(9) })).toBe(canceling)
  })

  it('CANCEL, CANCEL_DONE are no-ops when not applicable', () => {
    const s = resulting()
    expect(reduce(s, { type: 'CANCEL' })).toBe(s)
    expect(reduce(s, { type: 'CANCEL_DONE' })).toBe(s)
  })

  it('after canceling the first generate the user can submit the idea again', () => {
    const s = run(generating(), { type: 'CANCEL' }, { type: 'CANCEL_DONE' })
    const again = reduce(s, { type: 'SUBMIT_IDEA', session: idea, at: T(6) })
    expect(again.turn).toMatchObject({ kind: 'running', step: 'generate' })
  })
})

describe('errors and recovery', () => {
  it('TURN_FAILED keeps the base and the session, and the request for retry', () => {
    const running = generating()
    const s = reduce(running, { type: 'TURN_FAILED', code: 'timeout' })
    expect(s.base).toBe(running.base)
    expect(s.session).toBe(running.session)
    expect(s.turn).toMatchObject({ kind: 'error', code: 'timeout', step: 'generate' })
    expect(viewOf(s)).toBe('idea')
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
    const before = resulting()
    const files = prompt().files
    const failed = run(before, { type: 'REFINE', message: 'm', files, at: T(5) }, { type: 'TURN_FAILED', code: 'session_expired' })
    expect(recoveryFor('session_expired')).toBe('restart_with_history')
    expect(reduce(failed, { type: 'RETRY' })).toBe(failed)
    const restarted = reduce(failed, { type: 'RESTART_WITH_HISTORY' })
    expect(restarted.turn).toMatchObject({
      kind: 'running',
      step: 'refine',
      request: { claudeSessionId: null, step: 'refine', history: before.session?.messages },
    })
    // The pending user message is not part of the history.
    if (restarted.turn.kind === 'running') expect(restarted.turn.request.history).toHaveLength(2)
    expect(restarted.session?.claudeSessionId).toBeNull()
    const ok = reduce(restarted, { type: 'TURN_OK', claudeSessionId: CLAUDE_2, data: prompt('v2'), at: T(6) })
    expect(ok.session?.claudeSessionId).toBe(CLAUDE_2)
    expect(ok.base).toEqual({ kind: 'result', result: prompt('v2') })
  })

  it('RETRY and RESTART_WITH_HISTORY do nothing without an error', () => {
    const s = resulting()
    expect(reduce(s, { type: 'RETRY' })).toBe(s)
    expect(reduce(s, { type: 'RESTART_WITH_HISTORY' })).toBe(s)
  })

  it('TURN_FAILED and TURN_OK are ignored when no turn is running', () => {
    const s = resulting()
    expect(reduce(s, { type: 'TURN_FAILED', code: 'timeout' })).toBe(s)
    expect(reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(9) })).toBe(s)
  })

  it('a submit from an error state starts a fresh turn', () => {
    const failed = reduce(generating(), { type: 'TURN_FAILED', code: 'timeout' })
    const s = reduce(failed, { type: 'SUBMIT_IDEA', session: idea, at: T(7) })
    expect(s.turn).toMatchObject({ kind: 'running', step: 'generate' })
  })
})

describe('status helpers (D3)', () => {
  it('maps outcomes to the row status', () => {
    expect(statusBeforeTurn()).toBe('generating')
    expect(statusAfterOk()).toBe('ready')
    expect(statusAfterFailure('canceled')).toBe('canceled')
    expect(statusAfterFailure('timeout')).toBe('error')
    expect(statusAfterFailure('interrupted')).toBe('error')
  })
})

describe('purity', () => {
  it('does not mutate the input state', () => {
    const s = resulting()
    const snapshot = structuredClone(s)
    reduce(s, { type: 'REFINE', message: 'x', files: prompt().files, at: T(3) })
    expect(s).toEqual(snapshot)
  })
})

describe('initialState from a loaded session (PROM-AC61, E18)', () => {
  it('null = a new session on the idea step', () => {
    expect(initialState(null, T(9))).toBe(emptyState)
    expect(viewOf(emptyState)).toBe('idea')
  })

  it('last assistant message is a generation -> result view, idle (AC61 ready)', () => {
    const s = initialState(loaded([user('generate', {}), assistant('generate', prompt())]), T(9))
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(viewOf(s)).toBe('result')
  })

  it('a stored generate message that still carries answers loads (sessions saved before GNOCL)', () => {
    const s = initialState(loaded([...legacyPair(), user('generate', { answers: [{ questionId: 'q1', optionId: 'a', freeText: null }] }, T(3)), assistant('generate', prompt(), T(4))]), T(9))
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(s.session?.messages).toHaveLength(4)
  })

  it('a refine reply replaces the result; the last valid assistant message wins', () => {
    const messages = [
      user('generate', {}, T(3)),
      assistant('generate', prompt(), T(4)),
      user('refine', { message: 'shorter', files: prompt().files }, T(5)),
      assistant('refine', prompt('# shorter'), T(6)),
    ]
    expect(initialState(loaded(messages), T(9)).base).toEqual({ kind: 'result', result: prompt('# shorter') })
  })

  it('clarify messages before the result are kept and the result loads (GNOCL)', () => {
    const messages = [...legacyPair(1), ...legacyPair(2), user('generate', { answers: [] }, T(3)), assistant('generate', prompt(), T(4))]
    const s = initialState(loaded(messages), T(9))
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'result', result: prompt() })
    expect(s.session?.messages).toHaveLength(6)
    const refine = reduce(s, { type: 'REFINE', message: 'shorter', files: prompt().files, at: T(5) })
    expect(refine.turn).toMatchObject({ kind: 'running', step: 'refine', request: { claudeSessionId: CLAUDE_1 } })
  })

  it('last reply is a clarify response -> idea, idle, messages and resume id kept; SUBMIT_IDEA resumes with a generate turn (GNOCL)', () => {
    const s = initialState(loaded(legacyPair()), T(9))
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.session).toMatchObject({ claudeSessionId: CLAUDE_1 })
    expect(s.session?.messages).toHaveLength(2)
    const go = reduce(s, { type: 'SUBMIT_IDEA', session: idea, at: T(9) })
    expect(go.turn).toMatchObject({
      kind: 'running',
      step: 'generate',
      request: { claudeSessionId: CLAUDE_1, step: 'generate', intent: INTENT },
      userMessage: { role: 'user', step: 'generate', payload: {} },
    })
    expect(go.turn.kind === 'running' && go.turn.request).not.toHaveProperty('answers')
    const done = reduce(go, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(9) })
    expect(done.base.kind).toBe('result')
    expect(done.session?.messages.map((m) => `${m.role}:${m.step}`)).toEqual(['user:clarify', 'assistant:clarify', 'user:generate', 'assistant:generate'])
  })

  it('a trailing clarify user message is dropped and interrupts a generate turn', () => {
    const s = initialState(loaded([...legacyPair(), user('clarify', { answers: [] }, T(3))]), T(9))
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.session?.messages).toHaveLength(2)
    expect(s.turn).toMatchObject({
      kind: 'error',
      code: 'interrupted',
      step: 'generate',
      request: { step: 'generate', claudeSessionId: CLAUDE_1 },
      userMessage: { role: 'user', step: 'generate', at: T(9) },
    })
  })

  it('trailing user message -> base from earlier messages + error interrupted with the rebuilt request (AC61 error/generating, E18)', () => {
    const messages = [user('generate', {})]
    const s = initialState(loaded(messages), T(9))
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.turn).toMatchObject({
      kind: 'error',
      code: 'interrupted',
      step: 'generate',
      request: { sessionId: SID, claudeSessionId: CLAUDE_1, step: 'generate', intent: INTENT },
      userMessage: messages[0],
    })
    expect(s.session?.messages).toHaveLength(0)
    const retried = reduce(s, { type: 'RETRY' })
    expect(retried.turn).toMatchObject({ kind: 'running', step: 'generate' })
    const ok = reduce(retried, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: prompt(), at: T(5) })
    expect(ok.base.kind).toBe('result')
    expect(ok.session?.messages).toHaveLength(2)
  })

  it('a trailing refine message rebuilds message and files; base stays the previous result', () => {
    const files = [{ path: 'prompt.md', content: 'edited' }]
    const messages = [
      user('generate', {}, T(3)),
      assistant('generate', prompt(), T(4)),
      user('refine', { message: 'shorter', files }, T(5)),
    ]
    const s = initialState(loaded(messages), T(9))
    expect(s.base.kind).toBe('result')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', request: { step: 'refine', message: 'shorter', files } })
  })

  it('a session with no valid message is idea + interrupted first generate turn stamped with the given time', () => {
    for (const raw of [[], null, 'oops', { a: 1 }, undefined]) {
      const s = initialState(loaded(raw), T(9))
      expect(s.base).toEqual({ kind: 'idea' })
      expect(s.turn).toMatchObject({
        kind: 'error',
        code: 'interrupted',
        step: 'generate',
        request: { step: 'generate', claudeSessionId: CLAUDE_1, intent: INTENT },
        userMessage: { role: 'user', step: 'generate', at: T(9) },
      })
    }
  })

  it('garbage mid-array keeps the longest valid prefix and never throws', () => {
    const messages = [...legacyPair(), { role: 'user', step: 'bogus', payload: {}, at: T(3) }, assistant('generate', prompt(), T(6))]
    const s = initialState(loaded(messages), T(9))
    expect(s.base).toEqual({ kind: 'idea' })
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.session?.messages).toHaveLength(2)
    expect(() => initialState(loaded([42, null, 'x', [], {}]), T(9))).not.toThrow()
  })

  it('rejects a generation that is not a single non-blank file (D4 blank file) as an invalid message', () => {
    const messages = [user('generate', {}, T(3)), assistant('generate', prompt('  '), T(4))]
    const s = initialState(loaded(messages), T(9))
    expect(s.base.kind).toBe('idea')
    expect(s.turn).toMatchObject({ kind: 'error', code: 'interrupted', step: 'generate' })
  })

  it('enforces role alternation and step order', () => {
    const four = [...legacyPair(1), ...legacyPair(2), ...legacyPair(3), ...legacyPair(4)]
    expect(parseMessages(four)).toHaveLength(8) // clarify is read leniently, any number of rounds
    expect(parseMessages([assistant('generate', prompt())])).toEqual([])
    expect(parseMessages([user('refine', { message: 'x', files: prompt().files })])).toEqual([])
    expect(parseMessages([...legacyPair(), user('generate', {}), assistant('generate', prompt()), user('clarify', {})])).toHaveLength(4)
  })

  it('is a function of messages only: the row status is not an input', () => {
    const messages = [user('generate', {})]
    const base = initialState(loaded(messages), T(9))
    for (const status of ['clarifying', 'generating', 'ready', 'error', 'canceled']) {
      const withStatus = { ...loaded(messages), status } as LoadedSession
      expect(initialState(withStatus, T(9))).toEqual(base)
    }
  })

  it('an unusable claude_session_id restarts with history instead of --resume', () => {
    const messages = [...legacyPair(), user('generate', {}, T(3))]
    for (const claude_session_id of [null, 'not-a-uuid']) {
      const s = initialState(loaded(messages, { claude_session_id }), T(9))
      expect(s.session?.claudeSessionId).toBeNull()
      expect(s.turn).toMatchObject({ request: { claudeSessionId: null, history: legacyPair() } })
    }
  })
})
