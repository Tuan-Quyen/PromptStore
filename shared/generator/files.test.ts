import { describe, expect, it } from 'vitest'
import { checkFiles, filesToRecord, mainContent } from './files'

const reason = (r: ReturnType<typeof checkFiles>) => (r.ok ? null : r.reason)

describe('checkFiles', () => {
  it('exactly 1 file', () => {
    expect(checkFiles({ 'a.md': 'hi' })).toEqual({ ok: true })
    expect(reason(checkFiles({}))).toMatch(/exactly 1/)
    expect(reason(checkFiles({ 'a.md': 'x', 'b.md': 'y' }))).toMatch(/exactly 1/)
  })

  it('blank body is rejected (D4)', () => {
    expect(reason(checkFiles({ 'a.md': ' \n\t' }))).toBe('main file is empty')
  })

  it('.json must parse', () => {
    expect(reason(checkFiles({ 'cfg.json': '{' }))).toBe('invalid JSON in cfg.json')
    expect(checkFiles({ 'cfg.json': '[1]' })).toEqual({ ok: true })
  })

  it.each(['../x.md', 'a/../b.md', '/abs.md', 'a\\b.md', 'C:/x.md', 'C:x.md', './a.md', 'a/./b.md', 'a//b.md', 'a/', '', 'é.md', 'a b.md'])(
    'rejects unsafe path %j (PROM-E16)',
    (path) => {
      expect(reason(checkFiles({ [path]: 'x' }))).toMatch(/^unsafe path/)
    },
  )

  it('accepts dotted and nested safe paths', () => {
    expect(checkFiles({ 'a/b/c.md': 'x' })).toEqual({ ok: true })
    expect(checkFiles({ '.hidden-1_2.md': 'y' })).toEqual({ ok: true })
  })

  it('handles __proto__ as a plain path', () => {
    const files = filesToRecord([{ path: '__proto__', content: 'x' }])
    expect(Object.keys(files)).toEqual(['__proto__'])
    expect(checkFiles(files)).toEqual({ ok: true })
  })
})

describe('mainContent', () => {
  it('is the only file, else null', () => {
    expect(mainContent({ 'a.md': 'hi' })).toBe('hi')
    expect(mainContent({})).toBeNull()
    expect(mainContent({ 'a.md': 'x', 'b.md': 'y' })).toBeNull()
  })
})

describe('checkFiles values (I21, I27)', () => {
  it('checkFiles returns a reason for a non-string value and for content over the limit', () => {
    for (const value of [null, 1, {}, undefined, ['x']]) {
      expect(checkFiles({ 'a.md': value })).toEqual({ ok: false, reason: 'main file is not text' })
    }
    expect(checkFiles({ 'a.md': 'x'.repeat(100_000) })).toEqual({ ok: true })
    expect(checkFiles({ 'a.md': 'x'.repeat(100_001) })).toEqual({
      ok: false,
      reason: 'the prompt is longer than 100,000 characters, so delete some text',
    })
  })
})
