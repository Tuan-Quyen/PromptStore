import { describe, expect, it } from 'vitest'
import {
  BridgeErrorBody,
  CancelRequest,
  GeneratedFile,
  GenerationResult,
  LibraryChoice,
  Message,
  PromptSpec,
  TurnRequest,
  PromptResult,
} from './schemas'
import { SafePath, isSafePath } from './safePath'

const ok = (s: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => s.safeParse(v).success
const rep = (n: number, ch = 'a') => ch.repeat(n)
const uuid = '123e4567-e89b-42d3-a456-426614174000'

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
  // `clarify` stays a valid stored step: sessions saved before GNOCL hold such messages (read only).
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
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'write a poem' }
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
  it('libraryResumed is an optional boolean with no default', () => {
    expect(ok(TurnRequest, { ...base, libraryResumed: true })).toBe(true)
    expect(ok(TurnRequest, { ...base, libraryResumed: 'yes' })).toBe(false)
    expect(TurnRequest.parse(base).libraryResumed).toBeUndefined()
  })
  it('step is an enum', () => {
    expect(ok(TurnRequest, { ...base, step: 'other' })).toBe(false)
  })
  it('TurnRequest rejects step clarify', () => {
    expect(ok(TurnRequest, { ...base, step: 'clarify' })).toBe(false)
    expect(ok(TurnRequest, { ...base, step: 'generate' })).toBe(true)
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
  it('answers from an older client are dropped, not carried', () => {
    expect(TurnRequest.parse({ ...base, answers: [{ questionId: 'q', optionId: 'o', freeText: null }] })).not.toHaveProperty('answers')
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

describe('tag suggestion (PTAG)', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'x' }
  const result = { name: 'a', summary: 's', files: [{ path: 'prompt.md', content: 'x' }] }
  const tagsOf = (tags: unknown) => GenerationResult.parse({ ...result, tags }).tags

  it('a generation result may carry up to 3 normalized tags', () => {
    expect(GenerationResult.parse(result).tags).toBeUndefined()
    expect(tagsOf(['debug', 'frontend', 'code review'])).toEqual(['debug', 'frontend', 'code review'])
    // normalized: NFC, lowercase, single spaces, trimmed
    expect(tagsOf(['  Code   Review ', 'DEBUG'])).toEqual(['code review', 'debug'])
    // invalid and duplicate tags are dropped silently, never a parse error
    expect(tagsOf(['a,b', '', 'x'.repeat(33), 'zero​width', 3, null, 'Debug', 'debug', 'test'])).toEqual(['debug', 'test'])
    // capped at 3, first kept
    expect(tagsOf(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c'])
    // not an array reads as no suggestion
    expect(tagsOf('debug')).toBeUndefined()
    expect(tagsOf([])).toEqual([])
    // idempotent: a stored result parses to the same list
    const once = tagsOf(['B', 'a', 'B'])
    expect(tagsOf(once)).toEqual(once)
    expect(ok(PromptResult, { ...result, tags: ['Debug', 3] })).toBe(true)
  })

  it('a 20-emoji tag (40 UTF-16 units, 20 code points) is a valid turn tag and a valid result tag; 33 code points is not', () => {
    const emoji20 = '😀'.repeat(20)
    expect(ok(TurnRequest, { ...base, tags: [emoji20] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: ['😀'.repeat(32)] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: ['😀'.repeat(33)] })).toBe(false)
    expect(tagsOf([emoji20, '😀'.repeat(33), 'ok'])).toEqual([emoji20, 'ok'])
    expect(ok(GenerationResult, { ...result, tags: ['😀'.repeat(33)] })).toBe(true)
  })

  it('a turn carries up to 50 existing tag names', () => {
    expect(ok(TurnRequest, base)).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: [] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: Array.from({ length: 50 }, (_, i) => `t${i}`) })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: Array.from({ length: 51 }, (_, i) => `t${i}`) })).toBe(false)
    expect(ok(TurnRequest, { ...base, tags: [''] })).toBe(false)
    expect(ok(TurnRequest, { ...base, tags: ['a'.repeat(33)] })).toBe(false)
  })
})

describe('LibraryChoice (GSPLIT P1 answer)', () => {
  const pick = { reference: '/tt:feature', narrowing: 'security only', item_description: 'Run a feature' }
  const none = { items: [], missing_items: [], note: 'several fit' }
  const chosen = { items: [pick], missing_items: ['/x:gone'], note: null }

  it('accepts a choice, and the null choice with its note', () => {
    expect(ok(LibraryChoice, chosen)).toBe(true)
    expect(ok(LibraryChoice, none)).toBe(true)
    expect(LibraryChoice.parse(chosen)).toEqual(chosen)
  })
  it('accepts several items, one per stage, in order', () => {
    const several = { ...chosen, items: [pick, { reference: '/tt:review', narrowing: null, item_description: null }] }
    expect(LibraryChoice.parse(several)).toEqual(several)
    expect(ok(LibraryChoice, { ...chosen, items: Array.from({ length: 20 }, () => pick) })).toBe(true)
    expect(ok(LibraryChoice, { ...chosen, items: Array.from({ length: 21 }, () => pick) })).toBe(false)
  })
  it('every key is required: nullable, never optional', () => {
    for (const key of Object.keys(chosen)) {
      const rest: Record<string, unknown> = { ...chosen }
      delete rest[key]
      expect(ok(LibraryChoice, rest)).toBe(false)
    }
    for (const key of Object.keys(pick)) {
      const rest: Record<string, unknown> = { ...pick }
      delete rest[key]
      expect(ok(LibraryChoice, { ...chosen, items: [rest] })).toBe(false)
    }
  })
  it('rejects undefined for a nullable key, wrong types and a null reference', () => {
    expect(ok(LibraryChoice, { ...chosen, note: undefined })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, items: [{ ...pick, reference: 3 }] })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, items: [{ ...pick, reference: null }] })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, items: 'x' })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, missing_items: 'x' })).toBe(false)
  })
  it('empty strings in LibraryChoice and PromptSpec read as null', () => {
    const got = LibraryChoice.parse({
      items: [{ reference: '', narrowing: 'n', item_description: 'd' }, { reference: '/tt:feature', narrowing: '', item_description: '' }],
      missing_items: ['', '/x:gone'],
      note: '',
    })
    expect(got).toEqual({ items: [{ reference: '/tt:feature', narrowing: null, item_description: null }], missing_items: ['/x:gone'], note: null })
    expect(PromptSpec.parse({ prompt_body: 'b', assumptions: ['', 'a', ''] })).toEqual({ prompt_body: 'b', assumptions: ['a'] })
    // the required keys stay required, and an empty prompt body is still no prompt
    expect(ok(PromptSpec, { prompt_body: '', assumptions: [] })).toBe(false)
    expect(ok(LibraryChoice, { items: [], missing_items: [] })).toBe(false)
  })
  it('bounds: strings up to 4000, at most 20 missing items', () => {
    expect(ok(LibraryChoice, { ...chosen, note: rep(4000) })).toBe(true)
    expect(ok(LibraryChoice, { ...chosen, note: rep(4001) })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, items: [{ ...pick, narrowing: rep(4001) }] })).toBe(false)
    expect(ok(LibraryChoice, { ...chosen, missing_items: Array.from({ length: 20 }, (_, i) => `/x:m${i}`) })).toBe(true)
    expect(ok(LibraryChoice, { ...chosen, missing_items: Array.from({ length: 21 }, (_, i) => `/x:m${i}`) })).toBe(false)
  })
  it('has no cross-field checks: a narrowing is accepted whatever the other items say', () => {
    expect(ok(LibraryChoice, { ...none, note: null, items: [{ reference: '/a', narrowing: 'only security', item_description: null }] })).toBe(true)
  })
})

describe('PromptSpec (GSPLIT P2 answer)', () => {
  const spec = { prompt_body: '## Mục tiêu\nx', assumptions: ['a'] }

  it('accepts a body with or without assumptions', () => {
    expect(ok(PromptSpec, spec)).toBe(true)
    expect(ok(PromptSpec, { ...spec, assumptions: [] })).toBe(true)
  })
  it('both keys are required', () => {
    expect(ok(PromptSpec, { prompt_body: 'x' })).toBe(false)
    expect(ok(PromptSpec, { assumptions: [] })).toBe(false)
  })
  it('the body is 1..100000 characters', () => {
    expect(ok(PromptSpec, { ...spec, prompt_body: '' })).toBe(false)
    expect(ok(PromptSpec, { ...spec, prompt_body: rep(100_000) })).toBe(true)
    expect(ok(PromptSpec, { ...spec, prompt_body: rep(100_001) })).toBe(false)
  })
  it('assumptions: at most 20, each 1..4000 characters', () => {
    expect(ok(PromptSpec, { ...spec, assumptions: Array.from({ length: 20 }, () => 'a') })).toBe(true)
    expect(ok(PromptSpec, { ...spec, assumptions: Array.from({ length: 21 }, () => 'a') })).toBe(false)
    expect(ok(PromptSpec, { ...spec, assumptions: [rep(4001)] })).toBe(false)
  })
})
