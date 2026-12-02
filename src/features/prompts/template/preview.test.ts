import { describe, expect, it } from 'vitest'
import { toSegments } from './preview'

describe('toSegments', () => {
  it('marks only unfilled placeholders', () => {
    expect(toSegments('Hi {{ name }}, {{tone|warm}}!', {})).toEqual([
      { text: 'Hi ', unfilled: false },
      { text: '{{name}}', unfilled: true },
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
})
