import { describe, expect, it } from 'vitest'
import { likeToRegExp } from '@/features/prompts/fakePromptsDb'
import { toIlike } from './searchPattern'

describe('toIlike (PROM-E9)', () => {
  it('wraps plain text so it matches anywhere', () => {
    expect(toIlike('seo')).toBe('%seo%')
  })

  it.each([
    ['100%', '%100\\%%'],
    ['snake_case', '%snake\\_case%'],
    ['a\\b', '%a\\\\b%'],
    ['\\%_', '%\\\\\\%\\_%'],
  ])('escapes LIKE metacharacters in %j', (input, expected) => {
    expect(toIlike(input)).toBe(expected)
  })

  it.each(['a,b', 'say "hi"', "it's", 'f(x)', 'a.b', '[x]'])('leaves %j alone (one filter value, not an or() list)', (input) => {
    expect(toIlike(input)).toBe(`%${input}%`)
  })

  it('sends "*" as the one-character wildcard: PostgREST would turn a raw "*" into "%" (E9 limit, no literal form exists)', () => {
    expect(toIlike('a*b')).toBe('%a_b%')
    expect(likeToRegExp(toIlike('a*b')).test('xx a*b yy')).toBe(true)
    expect(likeToRegExp(toIlike('a*b')).test('a-b')).toBe(true) // documented over-match
    expect(likeToRegExp(toIlike('a*b')).test('a--b')).toBe(false) // but never "anything"
  })

  it('round trip through LIKE semantics: the escaped text matches itself and no wildcard match leaks', () => {
    for (const input of ['100%', 'a_c', 'a\\b', '%', '_', '\\']) {
      const re = likeToRegExp(toIlike(input))
      expect(re.test(`xx ${input} yy`)).toBe(true)
    }
    // "%" is a literal percent sign, not "anything"; "_" is a literal underscore, not "one character".
    expect(likeToRegExp(toIlike('%')).test('plain text')).toBe(false)
    expect(likeToRegExp(toIlike('a_c')).test('abc')).toBe(false)
  })
})
