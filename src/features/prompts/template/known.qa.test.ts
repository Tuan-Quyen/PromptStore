import { describe, expect, it } from 'vitest'
import { toSegments } from './preview'
import { renderTemplate } from './template'

// QA regression tests of prompt-store-builder (qa r1): the preview shows exactly what Copy sends.
const joined = (segments: Array<{ text: string }>) => segments.map((s) => s.text).join('')

describe('F1 __proto__ variable (AC24, AC26)', () => {
  it('F1 preview shows the typed value of {{__proto__}} as Copy does', () => {
    const values = Object.fromEntries([['__proto__', 'x']])
    expect(renderTemplate('A {{__proto__}}', values)).toBe('A x')
    expect(joined(toSegments('A {{__proto__}}', values))).toBe('A x')
  })

  it('F1b an unfilled {{__proto__}} stays visible and marked in the preview', () => {
    const segments = toSegments('A {{__proto__}}', {})
    expect(segments).toContainEqual({ text: '{{__proto__}}', unfilled: true })
  })
})

describe('N1 preview equals Copy for private-use characters (AC24, AC26, E4)', () => {
  it('N1 a value holding U+E000 appears in the preview as Copy sends it', () => {
    const values = { x: '\uE000b\uE001' }
    expect(joined(toSegments('A {{x}}', values))).toBe(renderTemplate('A {{x}}', values))
  })
})

describe('N1b spaced placeholder (AC26)', () => {
  it('N1b preview of an unfilled {{ a }} matches the text Copy sends', () => {
    expect(joined(toSegments('A {{ a }}', {}))).toBe(renderTemplate('A {{ a }}', {}))
  })
})
