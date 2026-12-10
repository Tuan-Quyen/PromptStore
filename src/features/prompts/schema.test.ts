import { describe, expect, it } from 'vitest'
import { TAGS_LIMIT } from './tags'
import { promptFormSchema, REFS_TOO_MANY, TAGS_INVALID, VARIABLE_META_TOO_LONG, type PromptFormValues } from './schema'

const base: PromptFormValues = {
  title: 'SEO brief',
  description: '',
  categoryId: null,
  isTemplate: false,
  content: 'Write a brief',
  refs: [],
  variables: [],
  tags: [],
}

/** `path: message` of every issue, or null when the value is valid. */
function issues(schema: typeof promptFormSchema, value: PromptFormValues) {
  const result = schema.safeParse(value)
  return result.success ? null : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}

describe('single-body schema (PROM-AC10, E5)', () => {
  const schema = promptFormSchema

  it('accepts a title, a description and a body; the title comes out trimmed', () => {
    const result = schema.safeParse({ ...base, title: '  SEO brief  ' })
    expect(result.success && result.data.title).toBe('SEO brief')
  })

  it('empty or blank title is "Title is required"', () => {
    expect(issues(schema, { ...base, title: '' })).toEqual(['title: Title is required'])
    expect(issues(schema, { ...base, title: '   ' })).toEqual(['title: Title is required'])
  })

  it('title 200 is fine, 201 is refused', () => {
    expect(issues(schema, { ...base, title: 'a'.repeat(200) })).toBeNull()
    expect(issues(schema, { ...base, title: 'a'.repeat(201) })).toEqual(['title: Use 200 characters or fewer'])
  })

  it('description 500 is fine, 501 is refused', () => {
    expect(issues(schema, { ...base, description: 'a'.repeat(500) })).toBeNull()
    expect(issues(schema, { ...base, description: 'a'.repeat(501) })).toEqual([
      'description: Use 500 characters or fewer',
    ])
  })

  it('empty or blank content is "Content is required"; the body is not trimmed', () => {
    expect(issues(schema, { ...base, content: '' })).toEqual(['content: Content is required'])
    expect(issues(schema, { ...base, content: ' \n\t ' })).toEqual(['content: Content is required'])
    const result = schema.safeParse({ ...base, content: '  keep  ' })
    expect(result.success && result.data.content).toBe('  keep  ')
  })

  it('content 100,000 is fine, 100,001 is refused (E5)', () => {
    expect(issues(schema, { ...base, content: 'a'.repeat(100_000) })).toBeNull()
    expect(issues(schema, { ...base, content: 'a'.repeat(100_001) })).toEqual([
      'content: Use 100,000 characters or fewer',
    ])
  })

  it('reports several fields at once', () => {
    expect(issues(schema, { ...base, title: '', content: '' })).toEqual([
      'title: Title is required',
      'content: Content is required',
    ])
  })

  it('refs: 50 are fine, 51 are refused with the limit named (LIB-AC16)', () => {
    const ref = (n: number) => ({ type: 'skill' as const, plugin: '', name: `s${n}` })
    expect(issues(schema, { ...base, refs: Array.from({ length: 50 }, (_, n) => ref(n)) })).toBeNull()
    expect(issues(schema, { ...base, refs: Array.from({ length: 51 }, (_, n) => ref(n)) })).toEqual([`refs: ${REFS_TOO_MANY}`])
  })

  it('refs are never checked against the text (LIB-AC18)', () => {
    expect(issues(schema, { ...base, content: 'plain', refs: [{ type: 'mcp', plugin: '', name: 'github' }] })).toBeNull()
  })
})

describe('variable metadata (PTE-AC17, E10)', () => {
  const entry = (hint: string, example = '') => ({ name: 'city', hint, example })

  it('accepts no entries and entries with 200 characters in each field', () => {
    expect(issues(promptFormSchema, base)).toBeNull()
    expect(issues(promptFormSchema, { ...base, variables: [entry('a'.repeat(200), 'b'.repeat(200))] })).toBeNull()
  })

  it('201 characters is refused on the row field it came from', () => {
    expect(issues(promptFormSchema, { ...base, variables: [entry('a'.repeat(201))] })).toEqual([
      `variables.0.hint: ${VARIABLE_META_TOO_LONG}`,
    ])
    expect(issues(promptFormSchema, { ...base, variables: [entry('', 'b'.repeat(201))] })).toEqual([
      `variables.0.example: ${VARIABLE_META_TOO_LONG}`,
    ])
    expect(VARIABLE_META_TOO_LONG).toBe('Use 200 characters or fewer')
  })

  it('line breaks count as the single space they become', () => {
    const joined = (tail: number) => 'a'.repeat(100) + '\r\n\n' + 'b'.repeat(tail)
    expect(issues(promptFormSchema, { ...base, variables: [entry(joined(99))] })).toBeNull()
    expect(issues(promptFormSchema, { ...base, variables: [entry(joined(100))] })).toHaveLength(1)
  })
})

describe('tags (UIMF-AC1)', () => {
  it('accepts no tags, up to 10 normalized tags and Vietnamese text', () => {
    expect(issues(promptFormSchema, base)).toBeNull()
    expect(issues(promptFormSchema, { ...base, tags: ['debug', 'gỡ lỗi'] })).toBeNull()
    expect(issues(promptFormSchema, { ...base, tags: Array.from({ length: 10 }, (_, i) => `t${i}`) })).toBeNull()
  })

  it('an 11th tag is refused with the limit message', () => {
    expect(issues(promptFormSchema, { ...base, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).toEqual([`tags: ${TAGS_LIMIT}`])
  })

  it('an item that is not in its normalized form is refused on its row', () => {
    for (const bad of ['Debug', ' a', 'a  b', 'a,b', '', 'a'.repeat(33), 'x\u0000']) {
      expect(issues(promptFormSchema, { ...base, tags: ['ok', bad] }), JSON.stringify(bad)).toEqual([`tags.1: ${TAGS_INVALID}`])
    }
  })

  it('a duplicate is refused', () => {
    expect(issues(promptFormSchema, { ...base, tags: ['a', 'a'] })).toEqual([`tags: ${TAGS_INVALID}`])
  })
})
