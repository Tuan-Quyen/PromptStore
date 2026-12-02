import { describe, expect, it } from 'vitest'
import { checkFiles, filesToRecord, isSafePath, mainContent, PromptResult, SafePath, TurnRequest } from './index'

describe('QA SafePath table (E16, N3)', () => {
  const ok = ['a.md', 'a/b.md', '.claude-plugin/plugin.json', '.mcp.json', 'A_b-c.1/x', '...', 'a..b', 'a/.hidden']
  const bad = [
    '', '/a', 'a/', 'a//b', 'a\\b', 'C:x', 'C:/x', '../a', 'a/..', 'a/../b', './a.md', 'a/./b', '.', '..', 'a b',
    'đánh-giá.md', 'a\u0000b', 'a\nb', 'a:b', 'a*b', 'a/b/', '~/a',
  ]
  for (const p of ok) {
    it(`accepts ${JSON.stringify(p)}`, () => {
      expect(isSafePath(p)).toBe(true)
      expect(SafePath.safeParse(p).success).toBe(true)
    })
  }
  for (const p of bad) {
    it(`rejects ${JSON.stringify(p)}`, () => {
      expect(isSafePath(p)).toBe(false)
      expect(SafePath.safeParse(p).success).toBe(false)
    })
  }
  it('length 200 ok, 201 rejected; non-strings rejected', () => {
    expect(isSafePath('a'.repeat(200))).toBe(true)
    expect(isSafePath('a'.repeat(201))).toBe(false)
    for (const v of [undefined, null, 1, {}, ['a']]) expect(isSafePath(v)).toBe(false)
  })
})

describe('QA checkFiles reasons (AC59, AC38a, D4)', () => {
  it('first-failure reasons per case', () => {
    expect(checkFiles({ 'a.md': 'x', 'b.md': 'y' })).toEqual({ ok: false, reason: 'a prompt needs exactly 1 file' })
    expect(checkFiles({})).toEqual({ ok: false, reason: 'a prompt needs exactly 1 file' })
    expect(checkFiles({ '../x': 'y' })).toEqual({ ok: false, reason: 'unsafe path: ../x' })
    expect(checkFiles({ 'p.md': '   ' })).toEqual({ ok: false, reason: 'main file is empty' })
    expect(checkFiles({ '.mcp.json': '{bad' })).toEqual({ ok: false, reason: 'invalid JSON in .mcp.json' })
    expect(checkFiles({ 'p.md': 'x' })).toEqual({ ok: true })
  })
})

// F8 (non-blocking): checkFiles throws TypeError for a non-string file value from stored jsonb; no passing test possible.

describe('QA files record and duplicates (E16)', () => {
  it('filesToRecord keeps __proto__ and constructor as own keys, no prototype change', () => {
    const rec = filesToRecord([{ path: '__proto__', content: 'p' }, { path: 'constructor', content: 'c' }])
    expect(Object.keys(rec)).toEqual(['__proto__', 'constructor'])
    expect(Object.getPrototypeOf(rec)).toBe(Object.prototype)
  })
  it('duplicate path in the array is rejected before the record is built', () => {
    const files = [{ path: 'p.md', content: 'a' }, { path: 'p.md', content: 'b' }]
    expect(PromptResult.safeParse({ name: 'x', summary: 's', files }).success).toBe(false)
  })
  it('mainContent: the only file, null for 0 or 2 files', () => {
    expect(mainContent({ 'p.md': 'x' })).toBe('x')
    expect(mainContent({ a: 'x', b: 'y' })).toBeNull()
    expect(mainContent({})).toBeNull()
  })
})

describe('QA PromptResult boundaries (AC35, AC38)', () => {
  const base = { name: 'my-prompt', summary: 's' }
  const file = (content: string, path = 'p.md') => ({ path, content })
  it('content 100000 ok, 100001 rejected; 1 file ok, 2 rejected', () => {
    expect(PromptResult.safeParse({ ...base, files: [file('x'.repeat(100_000))] }).success).toBe(true)
    expect(PromptResult.safeParse({ ...base, files: [file('x'.repeat(100_001))] }).success).toBe(false)
    expect(PromptResult.safeParse({ ...base, files: [file('x'), file('y', 'q.md')] }).success).toBe(false)
  })
  it('name: kebab only, 64 ok, 65 rejected, trailing dash and uppercase rejected', () => {
    const f = [file('x')]
    expect(PromptResult.safeParse({ ...base, name: 'a'.repeat(64), files: f }).success).toBe(true)
    for (const name of ['a'.repeat(65), 'A', 'a--b', 'a-', '-a', 'a_b', '', 'đ']) {
      expect(PromptResult.safeParse({ ...base, name, files: f }).success).toBe(false)
    }
  })
})

describe('QA TurnRequest (N1, N7)', () => {
  const sid = '11111111-1111-4111-8111-111111111111'
  const turn = { sessionId: sid, claudeSessionId: null, step: 'clarify', intent: 'x' }
  it('claudeSessionId must be a uuid or null: argv-injection shapes rejected', () => {
    for (const bad of ['--dangerously-skip-permissions', '', '--x', 'abc', ' ' + sid, undefined, 5]) {
      expect(TurnRequest.safeParse({ ...turn, claudeSessionId: bad }).success).toBe(false)
    }
    expect(TurnRequest.safeParse({ ...turn, claudeSessionId: sid }).success).toBe(true)
  })
  it('answers 4/5; freeText 2000/2001; message 4000/4001/empty; history 100/101', () => {
    const a = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ questionId: `q${i}`, optionId: null, freeText: 'x'.repeat(i === 0 ? 2000 : 1) }))
    expect(TurnRequest.safeParse({ ...turn, answers: a(4) }).success).toBe(true)
    expect(TurnRequest.safeParse({ ...turn, answers: a(5) }).success).toBe(false)
    expect(TurnRequest.safeParse({ ...turn, answers: [{ questionId: 'q', optionId: null, freeText: 'x'.repeat(2001) }] }).success).toBe(false)
    expect(TurnRequest.safeParse({ ...turn, message: 'x'.repeat(4000) }).success).toBe(true)
    expect(TurnRequest.safeParse({ ...turn, message: 'x'.repeat(4001) }).success).toBe(false)
    expect(TurnRequest.safeParse({ ...turn, message: '' }).success).toBe(false)
    const h = (n: number) => Array.from({ length: n }, () => ({ role: 'user', step: 'clarify', payload: {}, at: 't' }))
    expect(TurnRequest.safeParse({ ...turn, history: h(100) }).success).toBe(true)
    expect(TurnRequest.safeParse({ ...turn, history: h(101) }).success).toBe(false)
  })
})
