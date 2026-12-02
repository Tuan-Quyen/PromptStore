import { describe, expect, it } from 'vitest'
import type { Answer, ClarifyResponse, GenerationResult } from '@shared/generator'
import { initialState, parseMessages, reduce, type MachineEvent, type MachineState } from '../../machine'

/**
 * QA: the machine against its own persistence contract (D2, D3, AC61, E14, E18). The driver below plays the
 * hook: it keeps the "stored" messages exactly as D3 says (user message written before the call, assistant
 * message after a 200) and checks that a reload at ANY point derives the same base and, for an unanswered
 * turn, an `interrupted` error carrying the same request.
 */

const SID = '11111111-1111-4111-8111-111111111111'
const CLAUDE_1 = '6a9448bf-0000-4000-8000-000000000001'
const CLAUDE_2 = '6a9448bf-0000-4000-8000-000000000002'
const T = (n: number) => `2026-12-02T10:00:${String(n).padStart(2, '0')}.000Z`
const INTENT = 'A skill that reviews SQL'

const q = (id: string): ClarifyResponse['questions'][number] => ({
  id,
  text: `Q ${id}?`,
  options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  recommendedOptionId: 'a',
})
const clarifyOf = (...ids: string[]): ClarifyResponse => ({ summary: 'S', assumptions: [], questions: ids.map(q) })
const skill = (c = '# x'): GenerationResult => ({ name: 'sql-review', summary: 's', files: [{ path: 'prompt.md', content: c }] })
const run = (s: MachineState, ...ev: MachineEvent[]) => ev.reduce(reduce, s)
const start = () =>
  run({ session: null, base: { kind: 'idea' }, turn: { kind: 'idle' } }, { type: 'SUBMIT_IDEA', session: { id: SID, intent: INTENT, libraryItems: [] }, at: T(1) })

/** What storage holds while `state` is on screen: committed messages plus the pending user message. */
function stored(state: MachineState): unknown[] {
  const committed = state.session?.messages ?? []
  const t = state.turn
  return t.kind === 'idle' ? committed : [...committed, t.userMessage]
}
const reload = (state: MachineState, at = T(59)) =>
  initialState(
    state.session && {
      id: SID,
      intent: INTENT,
      library_items: state.session.libraryItems,
      claude_session_id: state.session.claudeSessionId,
      messages: stored(state),
    },
    at,
  )

describe('QA machine: reload at any point matches the live state (AC61, E18)', () => {
  it('idle states reload to the same base', () => {
    let s = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1', 'q2'), at: T(2) })
    expect(reload(s).base).toEqual(s.base)
    expect(reload(s).turn).toEqual({ kind: 'idle' })
    s = run(s, { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(4) })
    expect(reload(s).base).toEqual(s.base)
    s = run(s, { type: 'GENERATE_NOW', answers: [], at: T(5) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(6) })
    expect(s.base.kind).toBe('result')
    expect(reload(s).base).toEqual(s.base)
    s = run(s, { type: 'REFINE', message: 'shorter', files: skill().files, at: T(7) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill('# y'), at: T(8) })
    expect(reload(s).base).toEqual(s.base)
  })

  it('a running or errored turn reloads as error(interrupted) with the SAME request, for every step', () => {
    const afterClarify = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1', 'q2'), at: T(2) })
    const answers: Answer[] = [{ questionId: 'q1', optionId: 'b', freeText: null }]
    const running = [
      start(),
      run(afterClarify, { type: 'SUBMIT_ANSWERS', answers, at: T(3) }),
      run(afterClarify, { type: 'GENERATE_NOW', answers, at: T(3) }),
      run(afterClarify, { type: 'GENERATE_NOW', answers, at: T(3) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(4) }, { type: 'REFINE', message: 'm', files: skill().files, at: T(5) }),
    ]
    for (const s of running) {
      const r = reload(s)
      expect(r.turn.kind).toBe('error')
      if (r.turn.kind !== 'error' || s.turn.kind !== 'running') throw new Error('shape')
      expect(r.turn.code).toBe('interrupted')
      expect(r.base).toEqual(s.base)
      expect(r.turn.request).toEqual(s.turn.request)
      expect(r.turn.userMessage).toEqual(s.turn.userMessage)
      // Retry runs it
      expect(reduce(r, { type: 'RETRY' }).turn.kind).toBe('running')
    }
  })

  it('canceling and error turns also reload to the previous base (AC40, AC61)', () => {
    const s = run(start(), { type: 'CANCEL' })
    expect(s.turn.kind).toBe('canceling')
    expect(reload(s).base).toEqual({ kind: 'idea' })
    const failed = run(start(), { type: 'TURN_FAILED', code: 'timeout' })
    expect(reload(failed).turn.kind).toBe('error')
  })

  it('CANCEL_DONE after a canceled clarify submit allows submitting again with the same base', () => {
    const base = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) })
    const s = run(base, { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) }, { type: 'CANCEL' }, { type: 'TURN_FAILED', code: 'aborted' }, { type: 'CANCEL_DONE' })
    expect(s.base).toEqual(base.base)
    expect(s.turn).toEqual({ kind: 'idle' })
    expect(s.session?.messages).toEqual(base.session?.messages)
    expect(run(s, { type: 'SUBMIT_ANSWERS', answers: [], at: T(4) }).turn.kind).toBe('running')
  })
})

describe('QA machine: E12 and the clarify cap (AC33, AC34)', () => {
  it('round 3 reply with 0 questions generates at once; round 3 reply with questions waits for the submit', () => {
    let s = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) })
    for (let r = 2; r <= 3; r++) {
      s = run(s, { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) })
      expect(s.turn.kind === 'running' && s.turn.step).toBe('clarify')
      s = run(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(4) })
      expect(s.base.kind === 'clarify' && s.base.round).toBe(r)
    }
    expect(s.turn.kind).toBe('idle')
    const submitted = run(s, { type: 'SUBMIT_ANSWERS', answers: [], at: T(5) })
    expect(submitted.turn.kind === 'running' && submitted.turn.step).toBe('generate')
    const zero = run(s, { type: 'SUBMIT_ANSWERS', answers: [], at: T(5) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(6) })
    expect(zero.base.kind).toBe('result')
  })

  it('the 4th clarify reply is impossible: a stored 4th clarify user message is dropped on load', () => {
    const msgs: unknown[] = []
    for (let i = 0; i < 3; i++) {
      msgs.push({ role: 'user', step: 'clarify', payload: {}, at: T(i * 2) }, { role: 'assistant', step: 'clarify', payload: clarifyOf('q1'), at: T(i * 2 + 1) })
    }
    msgs.push({ role: 'user', step: 'clarify', payload: { answers: [] }, at: T(9) })
    const s = initialState({ id: SID, intent: INTENT, library_items: [], claude_session_id: CLAUDE_1, messages: msgs }, T(30))
    expect(s.base.kind === 'clarify' && s.base.round).toBe(3)
    expect(s.turn.kind).toBe('idle')
    expect(parseMessages(msgs)).toHaveLength(6)
  })

  it('unanswered and hostile answers fall back to the recommended option; free text wins over an option only when non-blank', () => {
    const base = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1', 'q2', 'q3'), at: T(2) })
    const s = run(base, {
      type: 'GENERATE_NOW',
      at: T(3),
      answers: [
        { questionId: 'q1', optionId: 'zzz', freeText: '   ' },
        { questionId: 'q2', optionId: 'b', freeText: 'my own' },
        { questionId: 'nope', optionId: 'a', freeText: null },
      ],
    })
    if (s.turn.kind !== 'running') throw new Error('shape')
    expect(s.turn.request.answers).toEqual([
      { questionId: 'q1', optionId: 'a', freeText: null },
      { questionId: 'q2', optionId: 'b', freeText: 'my own' },
      { questionId: 'q3', optionId: 'a', freeText: null },
    ])
  })
})

describe('QA machine: errors and restart (D2, E14, E15)', () => {
  it('every bridge code keeps the base; only session_expired offers restart; restart drops the id and sends history', () => {
    const base = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) })
    const codes = ['session_busy', 'schema_violation', 'session_expired', 'claude_failed', 'claude_unavailable', 'timeout', 'canceled', 'unreachable', 'forbidden', 'unauthorized', 'interrupted', 'something_new']
    for (const code of codes) {
      const failed = run(base, { type: 'SUBMIT_ANSWERS', answers: [], at: T(3) }, { type: 'TURN_FAILED', code: code as never })
      expect(failed.base).toEqual(base.base)
      expect(failed.session?.messages).toEqual(base.session?.messages)
      const retried = reduce(failed, { type: 'RETRY' })
      const restarted = reduce(failed, { type: 'RESTART_WITH_HISTORY' })
      if (code === 'session_expired') {
        expect(retried).toBe(failed)
        if (restarted.turn.kind !== 'running') throw new Error('shape')
        expect(restarted.turn.request.claudeSessionId).toBeNull()
        expect(restarted.turn.request.history).toEqual(base.session?.messages)
        expect(restarted.session?.claudeSessionId).toBeNull()
      } else {
        expect(restarted).toBe(failed)
        if (retried.turn.kind !== 'running') throw new Error('shape')
        expect(retried.turn.request.claudeSessionId).toBe(CLAUDE_1)
        expect(retried.turn.request).toEqual((failed.turn as { request: unknown }).request)
      }
    }
  })

  it('history of a restart never contains the pending user message and is capped at 100', () => {
    let s = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) })
    s = run(s, { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(4) })
    for (let i = 0; i < 60; i++) {
      s = run(s, { type: 'REFINE', message: `m${i}`, files: skill().files, at: T(5) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(`# ${i}`), at: T(6) })
    }
    s = run(s, { type: 'REFINE', message: 'last', files: skill().files, at: T(7) }, { type: 'TURN_FAILED', code: 'session_expired' }, { type: 'RESTART_WITH_HISTORY' })
    if (s.turn.kind !== 'running') throw new Error('shape')
    const h = s.turn.request.history!
    expect(h.length).toBeLessThanOrEqual(100)
    expect(JSON.stringify(h)).not.toContain('"last"')
    expect(h[h.length - 1]!.role).toBe('assistant')
    // Fresh Claude id after the restart is stored on success
    const ok = reduce(s, { type: 'TURN_OK', claudeSessionId: CLAUDE_2, data: skill('# z'), at: T(8) })
    expect(ok.session?.claudeSessionId).toBe(CLAUDE_2)
    expect(ok.turn.kind).toBe('idle')
  })

  it('stale events never move the machine (no turn running)', () => {
    const idle = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) })
    for (const e of [{ type: 'TURN_OK', claudeSessionId: CLAUDE_2, data: skill(), at: T(3) }, { type: 'TURN_FAILED', code: 'timeout' }, { type: 'CANCEL' }, { type: 'CANCEL_DONE' }, { type: 'RETRY' }, { type: 'RESTART_WITH_HISTORY' }] as MachineEvent[]) {
      expect(reduce(idle, e)).toBe(idle)
    }
  })

  it('a 200 for the wrong shape is schema_violation and nothing is committed; refine blank main file too (D4)', () => {
    const wrong = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(2) })
    expect(wrong.turn.kind === 'error' && wrong.turn.code).toBe('schema_violation')
    expect(wrong.session?.messages).toEqual([])
    const res = run(start(), { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: clarifyOf('q1'), at: T(2) }, { type: 'GENERATE_NOW', answers: [], at: T(3) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill(), at: T(4) })
    const blank = run(res, { type: 'REFINE', message: 'm', files: skill().files, at: T(5) }, { type: 'TURN_OK', claudeSessionId: CLAUDE_1, data: skill('  '), at: T(6) })
    expect(blank.turn.kind === 'error' && blank.turn.code).toBe('schema_violation')
    expect(blank.base).toEqual(res.base)
  })
})

describe('QA machine: hostile stored messages never throw (AC61)', () => {
  const junk: unknown[] = [
    null, undefined, 5, 'x', [], {}, [null], [5], [{}], [[]],
    [{ role: 'user' }], [{ role: 'user', step: 'clarify', payload: null, at: 't' }],
    [{ role: 'user', step: 'clarify', payload: { answers: 'x' }, at: 't' }],
    [{ role: 'assistant', step: 'clarify', payload: clarifyOf('q1'), at: 't' }],
    [{ role: 'user', step: 'refine', payload: {}, at: 't' }],
    [{ role: 'user', step: 'clarify', payload: {}, at: '' }],
    JSON.parse('[{"role":"user","step":"clarify","payload":{"__proto__":{"x":1}},"at":"t"}]'),
    Array.from({ length: 5000 }, () => ({ role: 'user', step: 'clarify', payload: {}, at: 't' })),
    [{ role: 'user', step: 'clarify', payload: {}, at: 't' }, { role: 'assistant', step: 'generate', payload: skill(), at: 't' }],
    [{ role: 'user', step: 'generate', payload: { answers: [] }, at: 't' }],
  ]
  for (const [i, raw] of junk.entries()) {
    it(`junk #${i} -> a usable state`, () => {
      let s: MachineState | undefined
      expect(() => (s = initialState({ id: SID, intent: INTENT, library_items: [], claude_session_id: 'not-a-uuid', messages: raw }, T(1)))).not.toThrow()
      expect(s?.session?.claudeSessionId).toBeNull()
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'x')).toBe(false)
      expect(() => parseMessages(raw)).not.toThrow()
    })
  }
  it('a stored refine with a trailing user message rebuilds with its own files', () => {
    const msgs = [
      { role: 'user', step: 'clarify', payload: {}, at: T(1) },
      { role: 'assistant', step: 'clarify', payload: clarifyOf(), at: T(2) },
      { role: 'user', step: 'generate', payload: { answers: [] }, at: T(3) },
      { role: 'assistant', step: 'generate', payload: { name: 'p', summary: 's', files: [{ path: 'p.md', content: 'hi' }] }, at: T(4) },
      { role: 'user', step: 'refine', payload: { message: 'more', files: [{ path: 'p.md', content: 'hi' }] }, at: T(5) },
    ]
    const s = initialState({ id: SID, intent: INTENT, library_items: [], claude_session_id: CLAUDE_1, messages: msgs }, T(30))
    expect(s.base.kind).toBe('result')
    if (s.turn.kind !== 'error') throw new Error('shape')
    expect(s.turn.code).toBe('interrupted')
    expect(s.turn.request).toMatchObject({ step: 'refine', message: 'more', claudeSessionId: CLAUDE_1 })
    expect(s.turn.request.history).toBeUndefined()
  })
})
