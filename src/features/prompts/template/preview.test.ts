import { describe, expect, it } from 'vitest'
import { toSegments } from './preview'

describe('toSegments', () => {
  it('marks only unfilled placeholders', () => {
    expect(toSegments('Hi {{ name }}, {{tone|warm}}!', {})).toEqual([
      { text: 'Hi ', unfilled: false },
      { text: '{{ name }}', unfilled: true },
      { text: ', warm!', unfilled: false },
    ])
  })
  it('does not mark a typed value that looks like a placeholder (E4)', () => {
    expect(toSegments('Hi {{name}}', { name: '{{name}}' })).toEqual([{ text: 'Hi {{name}}', unfilled: false }])
  })
  it('marks every occurrence of a repeated unfilled variable', () => {
    expect(toSegments('{{a}}-{{a}}', {}).filter((s) => s.unfilled)).toHaveLength(2)
  })
  it('returns the content as one segment when there are no variables', () => {
    expect(toSegments('plain', {})).toEqual([{ text: 'plain', unfilled: false }])
  })
  it('keeps U+E000 and U+E001 typed in the content or in a default (I30)', () => {
    const content = 'A \uE000x\uE001 {{d|\uE000y\uE001}}'
    expect(toSegments(content, {})).toEqual([{ text: 'A \uE000x\uE001 \uE000y\uE001', unfilled: false }])
  })
  it('drops empty segments', () => {
    expect(toSegments('{{a|}}', {})).toEqual([])
    expect(toSegments('{{a}}', {})).toEqual([{ text: '{{a}}', unfilled: true }])
  })
})
