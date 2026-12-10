import { describe, expect, it } from 'vitest'
import {
  Answer,
  BridgeErrorBody,
  CancelRequest,
  ClarifyResponse,
  GeneratedFile,
  GenerationResult,
  Message,
  Question,
  TurnRequest,
  PromptResult,
} from './schemas'
import { SafePath, isSafePath } from './safePath'

const ok = (s: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => s.safeParse(v).success
const rep = (n: number, ch = 'a') => ch.repeat(n)
const uuid = '123e4567-e89b-42d3-a456-426614174000'

const question = (over: object = {}) => ({
  id: 'q1',
  text: 'Which tone?',
  options: [
    { id: 'a', label: 'Formal' },
    { id: 'b', label: 'Casual' },
  ],
  recommendedOptionId: 'a',
  ...over,
})

describe('SafePath (PROM-E16)', () => {
  it.each(['a.md', 'a/b/c.md', '.claude-plugin/plugin.json', 'A_b-1.2'])('accepts %s', (p) => {
    expect(ok(SafePath, p)).toBe(true)
    expect(isSafePath(p)).toBe(true)
  })
  it.each(['', '..', '../a', 'a/..', 'a/../b', '.', './a', '/a', 'a\\b', 'C:/a', 'C:\\a', 'a//b', 'a/', 'a b', 'é'])(
    'rejects %j',
    (p) => {
      expect(ok(SafePath, p)).toBe(false)
      expect(isSafePath(p)).toBe(false)
    },
  )
  it('limits length to 200', () => {
    expect(ok(SafePath, rep(200))).toBe(true)
    expect(ok(SafePath, rep(201))).toBe(false)
    expect(isSafePath(42)).toBe(false)
  })
})

describe('GeneratedFile', () => {
  it('content <= 100000, may be empty', () => {
    expect(ok(GeneratedFile, { path: 'a.md', content: rep(100_000) })).toBe(true)
    expect(ok(GeneratedFile, { path: 'a.md', content: rep(100_001) })).toBe(false)
    expect(ok(GeneratedFile, { path: 'a.md', content: '' })).toBe(true)
    expect(ok(GeneratedFile, { path: '../a.md', content: 'x' })).toBe(false)
  })
})

describe('Question', () => {
  it('options 2..6', () => {
    const opt = (i: number) => ({ id: `o${i}`, label: `L${i}` })
    expect(ok(Question, question({ options: [opt(1)], recommendedOptionId: 'o1' }))).toBe(false)
    expect(ok(Question, question({ options: [opt(1), opt(2)], recommendedOptionId: 'o1' }))).toBe(true)
    const six = [1, 2, 3, 4, 5, 6].map(opt)
    expect(ok(Question, question({ options: six, recommendedOptionId: 'o6' }))).toBe(true)
    expect(ok(Question, question({ options: [...six, opt(7)], recommendedOptionId: 'o6' }))).toBe(false)
  })
  it('recommendedOptionId must be an option id (AC35: no recommended option)', () => {
    expect(ok(Question, question({ recommendedOptionId: 'zzz' }))).toBe(false)
    const without: Record<string, unknown> = question()
    delete without.recommendedOptionId
    expect(ok(Question, without)).toBe(false)
  })
  it('option ids are unique', () => {
    const dup = [
      { id: 'a', label: 'x' },
      { id: 'a', label: 'y' },
    ]
    expect(ok(Question, question({ options: dup }))).toBe(false)
  })
  it('text and label are non-empty', () => {
    expect(ok(Question, question({ text: '' }))).toBe(false)
    expect(ok(Question, question({ options: [{ id: 'a', label: '' }, { id: 'b', label: 'x' }] }))).toBe(false)
  })
})

describe('ClarifyResponse', () => {
  const base = { summary: 's', assumptions: [], questions: [] as unknown[] }
  it('summary 1..2000', () => {
    expect(ok(ClarifyResponse, { ...base, summary: '' })).toBe(false)
    expect(ok(ClarifyResponse, { ...base, summary: rep(2000) })).toBe(true)
    expect(ok(ClarifyResponse, { ...base, summary: rep(2001) })).toBe(false)
  })
  it('assumptions <= 10', () => {
    expect(ok(ClarifyResponse, { ...base, assumptions: Array(10).fill('a') })).toBe(true)
    expect(ok(ClarifyResponse, { ...base, assumptions: Array(11).fill('a') })).toBe(false)
  })
  it('questions 0..4 (AC35: 5 questions rejected)', () => {
    expect(ok(ClarifyResponse, base)).toBe(true)
    expect(ok(ClarifyResponse, { ...base, questions: Array(4).fill(question()) })).toBe(true)
    expect(ok(ClarifyResponse, { ...base, questions: Array(5).fill(question()) })).toBe(false)
  })
})

describe('Answer', () => {
  it('nullable option and freeText, freeText <= 2000', () => {
    expect(ok(Answer, { questionId: 'q1', optionId: null, freeText: null })).toBe(true)
    expect(ok(Answer, { questionId: 'q1', optionId: 'a', freeText: rep(2000) })).toBe(true)
    expect(ok(Answer, { questionId: 'q1', optionId: 'a', freeText: rep(2001) })).toBe(false)
    expect(ok(Answer, { questionId: 'q1', freeText: null })).toBe(false)
  })
})

describe('GenerationResult', () => {
  const file = (path: string, content = 'x') => ({ path, content })
  const result = (files: unknown[], over: object = {}) => ({ name: 'my-thing', summary: 's', files, ...over })

  it('name is kebab-case 1..64', () => {
    for (const name of ['a', 'my-thing', 'a1-b2', rep(64)]) expect(ok(GenerationResult, result([file('a.md')], { name }))).toBe(true)
    for (const name of ['', 'My-Thing', 'a_b', '-a', 'a-', 'a--b', 'a b', rep(65)])
      expect(ok(GenerationResult, result([file('a.md')], { name }))).toBe(false)
  })
  it('summary is required and <= 2000', () => {
    expect(ok(GenerationResult, result([file('a.md')], { summary: '' }))).toBe(false)
    expect(ok(GenerationResult, result([file('a.md')], { summary: rep(2001) }))).toBe(false)
  })
  it('files 1..50', () => {
    expect(ok(GenerationResult, result([]))).toBe(false)
    expect(ok(GenerationResult, result(Array.from({ length: 50 }, (_, i) => file(`f${i}.md`))))).toBe(true)
    expect(ok(GenerationResult, result(Array.from({ length: 51 }, (_, i) => file(`f${i}.md`))))).toBe(false)
  })

  describe('PromptResult refines', () => {
    const s = PromptResult
    it('exactly 1 file', () => {
      expect(ok(s, result([file('a.md')]))).toBe(true)
      expect(ok(s, result([]))).toBe(false)
      expect(ok(s, result([file('a.md'), file('b.md')]))).toBe(false)
    })
    it('.json must parse', () => {
      expect(ok(s, result([file('a.json', '{oops')]))).toBe(false)
      expect(ok(s, result([file('a.json', '{}')]))).toBe(true)
    })
    it('two files with the same path are rejected', () => {
      expect(ok(s, result([file('a.md'), file('a.md', 'y')]))).toBe(false)
    })
    it('blank body is rejected (D4)', () => {
      const r = s.safeParse(result([file('p.md', '  ')]))
      expect(r.success).toBe(false)
      expect(r.error?.issues[0].message).toBe('main file is empty')
    })
    it.each(['../x.md', '/abs.md', 'a\\b.md', 'C:/x.md', './a.md'])('unsafe path %s fails at the file', (path) => {
      expect(ok(s, result([file(path)]))).toBe(false)
    })
    it('__proto__ path does not corrupt the check', () => {
      expect(ok(s, result([file('__proto__')]))).toBe(true)
    })
  })
})

describe('Message', () => {
  const msg = { role: 'user', step: 'clarify', payload: { answers: [] }, at: '2026-12-02T00:00:00.000Z' }
  it('accepts a valid message', () => {
    expect(ok(Message, msg)).toBe(true)
    expect(ok(Message, { ...msg, role: 'assistant', payload: { name: 'x' } })).toBe(true)
  })
  it('rejects bad role, step, missing payload or at', () => {
    expect(ok(Message, { ...msg, role: 'system' })).toBe(false)
    expect(ok(Message, { ...msg, step: 'done' })).toBe(false)
    expect(ok(Message, { role: 'user', step: 'clarify', at: 'x' })).toBe(false)
    expect(ok(Message, { ...msg, at: '' })).toBe(false)
  })
})

describe('TurnRequest', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'clarify', intent: 'write a poem' }
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `f${i}.md`, content: 'x' }))

  it('accepts a minimal request', () => {
    expect(ok(TurnRequest, base)).toBe(true)
  })
  it('sessionId is a uuid', () => {
    expect(ok(TurnRequest, { ...base, sessionId: 'nope' })).toBe(false)
  })
  it('claudeSessionId is a uuid or null (N1)', () => {
    expect(ok(TurnRequest, { ...base, claudeSessionId: uuid })).toBe(true)
    expect(ok(TurnRequest, { ...base, claudeSessionId: '--dangerous-flag' })).toBe(false)
    expect(ok(TurnRequest, { ...base, claudeSessionId: '' })).toBe(false)
    const missing: Record<string, unknown> = { ...base }
    delete missing.claudeSessionId
    expect(ok(TurnRequest, missing)).toBe(false)
  })
  it('step is an enum', () => {
    expect(ok(TurnRequest, { ...base, step: 'other' })).toBe(false)
  })
  it('libraryItems takes up to 500 items, refuses 501 and duplicates', () => {
    const item = (i: number) => ({ type: 'command', plugin: 'p', name: `c${i}`, description: null })
    expect(TurnRequest.parse(base).libraryItems).toEqual([])
    expect(ok(TurnRequest, { ...base, libraryItems: Array.from({ length: 500 }, (_, i) => item(i)) })).toBe(true)
    expect(ok(TurnRequest, { ...base, libraryItems: Array.from({ length: 501 }, (_, i) => item(i)) })).toBe(false)
    expect(ok(TurnRequest, { ...base, libraryItems: [item(1), item(1)] })).toBe(false)
    expect(ok(TurnRequest, { ...base, libraryItems: [{ ...item(1), type: 'plugin' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, libraryItems: [{ ...item(1), name: 'bad name' }] })).toBe(false)
    expect('outputType' in TurnRequest.parse({ ...base, outputType: 'skill' })).toBe(false)
  })
  it('intent 1..4000 (AC30)', () => {
    expect(ok(TurnRequest, { ...base, intent: '' })).toBe(false)
    expect(ok(TurnRequest, { ...base, intent: rep(4000) })).toBe(true)
    expect(ok(TurnRequest, { ...base, intent: rep(4001) })).toBe(false)
  })
  it('message 1..4000', () => {
    expect(ok(TurnRequest, { ...base, message: '' })).toBe(false)
    expect(ok(TurnRequest, { ...base, message: rep(4000) })).toBe(true)
    expect(ok(TurnRequest, { ...base, message: rep(4001) })).toBe(false)
  })
  it('answers <= 4, freeText <= 2000', () => {
    const a = { questionId: 'q', optionId: 'o', freeText: null }
    expect(ok(TurnRequest, { ...base, answers: Array(4).fill(a) })).toBe(true)
    expect(ok(TurnRequest, { ...base, answers: Array(5).fill(a) })).toBe(false)
    expect(ok(TurnRequest, { ...base, answers: [{ ...a, freeText: rep(2001) }] })).toBe(false)
  })
  it('files reuse GeneratedFile: 1..50, content <= 100000, safe paths', () => {
    expect(ok(TurnRequest, { ...base, files: files(1) })).toBe(true)
    expect(ok(TurnRequest, { ...base, files: files(50) })).toBe(true)
    expect(ok(TurnRequest, { ...base, files: files(0) })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: files(51) })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: [{ path: 'a.md', content: rep(100_001) }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: [{ path: '../a.md', content: 'x' }] })).toBe(false)
  })
  it('history <= 100 messages', () => {
    const m = { role: 'user', step: 'clarify', payload: 'x', at: 't' }
    expect(ok(TurnRequest, { ...base, history: Array(100).fill(m) })).toBe(true)
    expect(ok(TurnRequest, { ...base, history: Array(101).fill(m) })).toBe(false)
  })
})

describe('CancelRequest and BridgeErrorBody', () => {
  it('cancel needs a uuid', () => {
    expect(ok(CancelRequest, { sessionId: uuid })).toBe(true)
    expect(ok(CancelRequest, { sessionId: 'x' })).toBe(false)
  })
  it('error body shape', () => {
    expect(ok(BridgeErrorBody, { error: { code: 'timeout', message: 'm' } })).toBe(true)
    expect(ok(BridgeErrorBody, { error: { code: 'timeout' } })).toBe(false)
    expect(ok(BridgeErrorBody, { code: 'timeout' })).toBe(false)
  })
})

describe('category suggestion (GCAT)', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'x' }
  const result = { name: 'a', summary: 's', files: [{ path: 'prompt.md', content: 'x' }] }

  it('a turn carries category names and a result may name one category or null', () => {
    expect(ok(TurnRequest, base)).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: ['Writing', 'Coding'] })).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: Array.from({ length: 100 }, (_, i) => `c${i}`) })).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: Array.from({ length: 101 }, (_, i) => `c${i}`) })).toBe(false)
    expect(ok(TurnRequest, { ...base, categories: [''] })).toBe(false)
    expect(ok(TurnRequest, { ...base, categories: ['a'.repeat(41)] })).toBe(false)
    expect(ok(GenerationResult, result)).toBe(true)
    expect(ok(GenerationResult, { ...result, category: 'Writing' })).toBe(true)
    expect(ok(GenerationResult, { ...result, category: null })).toBe(true)
    expect(ok(GenerationResult, { ...result, category: 3 })).toBe(false)
    expect(GenerationResult.parse({ ...result, category: 'Writing' }).category).toBe('Writing')
  })
})
