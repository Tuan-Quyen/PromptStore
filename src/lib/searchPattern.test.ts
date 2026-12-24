import { describe, expect, it } from 'vitest'
import { toSearchFilter } from './searchPattern'

/** Expected `or()` list for a value as it must appear between the quotes. */
const both = (v: string) => `title.imatch."${v}",content.imatch."${v}"`

describe('toSearchFilter (PROM-E9)', () => {
  it('filters title and content with the same quoted value', () => {
    expect(toSearchFilter('seo')).toBe(both('seo'))
  })

  // String.raw: what is written is what is sent. A regex backslash is doubled by the or() quoting.
  it.each([
    ['*', String.raw`\\*`],
    ['.', String.raw`\\.`],
    ['{{name}}', String.raw`\\{\\{name\\}\\}`],
    ['^$|+?', String.raw`\\^\\$\\|\\+\\?`],
    ['f(x)[0]', String.raw`f\\(x\\)\\[0\\]`],
    ['\\', String.raw`\\\\`],
    ['"', String.raw`\"`],
  ])('escapes %j for the regex and then for the quoted value', (input, value) => {
    expect(toSearchFilter(input)).toBe(both(value))
  })

  it.each(['100%', 'snake_case', 'a,b', "it's", 'TIẾNG VIỆT'])('sends %j as is: nothing in it is special inside the quotes', (input) => {
    expect(toSearchFilter(input)).toBe(both(input))
  })
})
