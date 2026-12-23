import { describe, expect, it } from 'vitest'
import { parseTemplate, renderTemplate, setDefault, unfilledVariables } from './template'

const timed = <T>(fn: () => T): { ms: number; value: T } => {
  const t = performance.now()
  const value = fn()
  return { ms: performance.now() - t, value }
}

describe('QA template: D1 cleared defaults and unfilled (AC25)', () => {
  it('parse gives default null without a pipe, "" for {{a|}}, the rest after the first pipe', () => {
    expect(parseTemplate('{{a}} {{b|}} {{c|x|y}} {{ d | z }}')).toEqual([
      { name: 'a', default: null },
      { name: 'b', default: '' },
      { name: 'c', default: 'x|y' },
      { name: 'd', default: ' z ' },
    ])
  })

  it('{{tone|formal}} cleared renders empty and is not unfilled; {{name}} cleared stays source and is unfilled', () => {
    const t = 'Hi {{name}} be {{tone|formal}}.'
    expect(renderTemplate(t, { name: '', tone: '' })).toBe('Hi {{name}} be .')
    expect(unfilledVariables(t, { name: '', tone: '' })).toEqual(['name'])
    expect(renderTemplate(t, {})).toBe('Hi {{name}} be formal.')
  })

  it('an unfilled occurrence renders its ORIGINAL spelling, one per occurrence', () => {
    expect(renderTemplate('{{ a }}/{{a}}/{{a  }}', { a: '' })).toBe('{{ a }}/{{a}}/{{a  }}')
  })

  it('repeat with first default wins: a later bare occurrence uses the first default (E3)', () => {
    const t = '{{x|one}} {{x}} {{x|two}}'
    expect(renderTemplate(t, {})).toBe('one one one')
    expect(unfilledVariables(t, { x: '' })).toEqual([])
  })

  it('first occurrence without default, later with default: still unfilled when empty', () => {
    const t = '{{x}} {{x|d}}'
    expect(unfilledVariables(t, {})).toEqual(['x'])
    expect(renderTemplate(t, {})).toBe('{{x}} {{x|d}}')
  })

  it('unfilled list keeps first-appearance order, one name per variable', () => {
    expect(unfilledVariables('{{b}} {{a}} {{b}} {{c|1}}', {})).toEqual(['b', 'a'])
  })
})

describe('QA template: literal values (E4) and prototype names', () => {
  it('values with $&, $1, $$, $`, $\' and braces are inserted once, literally', () => {
    const v = "$& $1 $$ $` $' {{x}} {{a}}"
    expect(renderTemplate('[{{a}}] [{{a}}] {{x}}', { a: v })).toBe(`[${v}] [${v}] {{x}}`)
  })

  it('names constructor, __proto__, toString, hasOwnProperty parse and render with {}', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      const t = `{{${name}}}`
      expect(parseTemplate(t)).toEqual([{ name, default: null }])
      expect(renderTemplate(t, {})).toBe(t)
      expect(unfilledVariables(t, {})).toEqual([name])
      const v = Object.fromEntries([[name, 'ok']])
      expect(renderTemplate(t, v)).toBe('ok')
    }
  })

  it('malformed placeholders stay literal and are not variables', () => {
    const t = '{{name {{}} {{1bad}} {{a b}} }}} {a}'
    expect(parseTemplate(t).map((v) => v.name)).toEqual([])
    expect(renderTemplate(t, { a: 'X', name: 'Y' })).toBe(t)
  })

  it('newline inside a default ends the match (stays literal)', () => {
    expect(parseTemplate('{{a|x\ny}}')).toEqual([])
  })

  it('Vietnamese and astral text around placeholders is untouched', () => {
    expect(renderTemplate('Xin chào {{ten}} 😀', { ten: 'Đạt' })).toBe('Xin chào Đạt 😀')
  })
})

describe('QA template: live-preview performance (E5)', () => {
  const BUDGET_MS = 250
  const cases: Array<[string, string]> = [
    ['{{ x50000', '{{'.repeat(50_000)],
    // 100 KB of unclosed '{{a|' must not rescan the same default run from every head (I20).
    ['{{a| x25000 (no closing)', '{{a|'.repeat(25_000)],
    ['{{a| x25000 then a newline', '{{a|'.repeat(25_000) + '\n'],
    ['{{a| x25000 then one }', '{{a|'.repeat(25_000) + '}'],
    ['{{ <spaces> unclosed', '{{' + ' '.repeat(100_000)],
    ['{{a<spaces> x', '{{a' + ' '.repeat(50_000) + '{{a'.repeat(10_000)],
    ['100k plain text', 'x'.repeat(100_000)],
    ['5000 variables', '{{v}} '.repeat(16_000)],
  ]
  for (const [label, text] of cases) {
    it(`parse + render + unfilled of ${label} stays under ${BUDGET_MS} ms`, () => {
      const { ms } = timed(() => {
        parseTemplate(text)
        renderTemplate(text, { v: 'v' })
        unfilledVariables(text, {})
      })
      expect(ms).toBeLessThan(BUDGET_MS)
    })
  }

  for (const tail of ['', '\n', '}']) {
    it(`set default over 25,000 unclosed {{a| with tail ${JSON.stringify(tail)} stays under ${BUDGET_MS} ms`, () => {
      const text = '{{a|'.repeat(25_000) + tail
      const { ms, value } = timed(() => setDefault(text, 'a', 'z'))
      expect(ms).toBeLessThan(BUDGET_MS)
      expect(value).toBe(text)
    })
  }
})
