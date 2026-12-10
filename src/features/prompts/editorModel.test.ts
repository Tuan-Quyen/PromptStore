import { describe, expect, it } from 'vitest'
import type { PromptRef } from '@shared/library'
import { PromptNotFoundError } from './api'
import {
  addRef,
  insertAtSelection,
  removeRef,
  saveErrorMessage,
  SAVE_FAILED,
  toCreateInput,
  toFormValues,
  toUpdatePatch,
} from './editorModel'
import { makePrompt } from './fakePromptsDb'
import { CONTENT_MAX, type PromptFormValues } from './schema'

const values = (overrides: Partial<PromptFormValues> = {}): PromptFormValues => ({
  title: 'T',
  description: 'D',
  categoryId: null,
  isTemplate: false,
  content: 'Body',
  refs: [],
  variables: [],
  tags: [],
  ...overrides,
})

const feature: PromptRef = { type: 'command', plugin: 'technical-team', name: 'feature' }
const github: PromptRef = { type: 'mcp', plugin: '', name: 'github' }

describe('toFormValues', () => {
  it('a new prompt starts empty with the default category and no refs', () => {
    expect(toFormValues(null, 'c1')).toEqual(values({ title: '', description: '', content: '', categoryId: 'c1' }))
    expect(toFormValues(null).categoryId).toBeNull()
  })

  it('a stored prompt gives its text and its refs back together (LIB-AC16)', () => {
    const form = toFormValues(makePrompt({ category_id: 'c9', refs: [feature, github] }))
    expect(form.categoryId).toBe('c9')
    expect(form.refs).toEqual([feature, github])
  })

  it('a row without a refs column reads as no refs', () => {
    const row = { ...makePrompt(), refs: undefined } as unknown as ReturnType<typeof makePrompt>
    expect(toFormValues(row).refs).toEqual([])
  })
})

describe('toFormValues: variable metadata (PTE-AC18, AC24, E9)', () => {
  it('reads the stored object into sorted entries', () => {
    const row = makePrompt({ variables: { b: { hint: 'B', example: '' }, a: { hint: '', example: 'x' } } })
    expect(toFormValues(row).variables).toEqual([
      { name: 'a', hint: '', example: 'x' },
      { name: 'b', hint: 'B', example: '' },
    ])
  })

  it('{} (the migration default), a missing column and bad data all read as no entries', () => {
    expect(toFormValues(makePrompt({ variables: {} })).variables).toEqual([])
    expect(toFormValues({ ...makePrompt(), variables: undefined }).variables).toEqual([])
    expect(toFormValues(makePrompt({ variables: 'oops' })).variables).toEqual([])
    expect(toFormValues(makePrompt({ variables: { a: { hint: 5, example: null } } })).variables).toEqual([])
  })

  it('keeps __proto__ and constructor as plain names', () => {
    const variables = JSON.parse('{"__proto__":{"hint":"p","example":""},"constructor":{"hint":"","example":"c"}}')
    expect(toFormValues(makePrompt({ variables })).variables).toEqual([
      { name: '__proto__', hint: 'p', example: '' },
      { name: 'constructor', hint: '', example: 'c' },
    ])
  })
})

describe('toCreateInput / toUpdatePatch: variable metadata (PTE-AC18, AC24, E2, E10, E15)', () => {
  const meta = (name: string, hint = '', example = '') => ({ name, hint, example })

  it('stores the entries of names in the content, pruning the rest (E2)', () => {
    const form = values({ content: 'Hi {{city}}', variables: [meta('city', 'Where', 'Da Nang'), meta('gone', 'x')] })
    const expected = { city: { hint: 'Where', example: 'Da Nang' } }
    expect(toCreateInput(form).variables).toEqual(expected)
    expect(toUpdatePatch(form).variables).toEqual(expected)
  })

  it('nothing to keep sends {}, not undefined (AC24)', () => {
    expect(toUpdatePatch(values({ content: 'Hi {{city}}', variables: [meta('city')] })).variables).toEqual({})
    expect(toCreateInput(values()).variables).toEqual({})
  })

  it('collapses line breaks and trims (E10)', () => {
    const form = values({ content: '{{a}}', variables: [meta('a', ' one\r\ntwo\nthree ', '')] })
    expect(toUpdatePatch(form).variables).toEqual({ a: { hint: 'one two three', example: '' } })
  })

  it('a __proto__ name survives as an own key of the sent object', () => {
    const form = values({ content: '{{__proto__}}', variables: [meta('__proto__', 'h')] })
    const sent = toUpdatePatch(form).variables
    expect(Object.keys(sent)).toEqual(['__proto__'])
    expect(JSON.parse(JSON.stringify(sent))).toEqual(JSON.parse('{"__proto__":{"hint":"h","example":""}}'))
  })

  it('metadata stays while the name is in the content, even with the template off (E15)', () => {
    const form = values({ isTemplate: false, content: '{{a}}', variables: [meta('a', 'h')] })
    expect(toUpdatePatch(form).variables).toEqual({ a: { hint: 'h', example: '' } })
  })
})

describe('toCreateInput', () => {
  it('sends the editable columns and the refs, never a kind or files (PROM-AC9, LIB-AC16, AC25)', () => {
    const input = toCreateInput(
      values({ title: 'SEO brief', content: 'Write a brief', categoryId: 'c1', isTemplate: true, refs: [github] }),
    )
    expect(input).toEqual({
      title: 'SEO brief',
      description: 'D',
      category_id: 'c1',
      is_template: true,
      content: 'Write a brief',
      refs: [github],
      variables: {},
      tags: [],
    })
  })
})

describe('toUpdatePatch', () => {
  it('sends text and refs together, never is_favorite, kind or files (LIB-AC16)', () => {
    const patch = toUpdatePatch(values({ content: 'New', refs: [feature] }))
    expect(patch).toEqual({
      title: 'T',
      description: 'D',
      category_id: null,
      is_template: false,
      content: 'New',
      refs: [feature],
      variables: {},
      tags: [],
    })
    expect(Object.keys(patch)).not.toEqual(expect.arrayContaining(['is_favorite', 'kind', 'files']))
  })

  it('a removed chip is a shorter list; the text is the same (LIB-AC18)', () => {
    const patch = toUpdatePatch(values({ content: 'Run /technical-team:feature', refs: [] }))
    expect(patch.refs).toEqual([])
    expect(patch.content).toBe('Run /technical-team:feature')
  })
})

describe('tags in the form model (UIMF-AC1)', () => {
  it('a stored prompt gives its tags back; a new one, a row without the column and a null start empty', () => {
    expect(toFormValues(makePrompt({ tags: ['debug', 'gỡ lỗi'] })).tags).toEqual(['debug', 'gỡ lỗi'])
    expect(toFormValues(null).tags).toEqual([])
    expect(toFormValues({ ...makePrompt(), tags: undefined } as unknown as ReturnType<typeof makePrompt>).tags).toEqual([])
    expect(toFormValues({ ...makePrompt(), tags: null } as unknown as ReturnType<typeof makePrompt>).tags).toEqual([])
  })

  it('create and update send the tags, in order', () => {
    const form = values({ tags: ['b', 'a'] })
    expect(toCreateInput(form).tags).toEqual(['b', 'a'])
    expect(toUpdatePatch(form).tags).toEqual(['b', 'a'])
  })

  it('removing every tag sends [] (not undefined), so the DB clears them', () => {
    expect(toUpdatePatch(values({ tags: [] })).tags).toEqual([])
  })
})

describe('insertAtSelection (LIB-AC13, E9)', () => {
  it('puts the text at the caret and the caret after it', () => {
    expect(insertAtSelection('Run  now', 4, 4, '/p:feature')).toEqual({ content: 'Run /p:feature now', caret: 14 })
  })

  it('replaces the selection', () => {
    expect(insertAtSelection('Run XXX now', 4, 7, '/p:feature')).toEqual({ content: 'Run /p:feature now', caret: 14 })
  })

  it('a backwards or out-of-range selection is clamped', () => {
    expect(insertAtSelection('abc', 9, 9, 'Z')).toEqual({ content: 'abcZ', caret: 4 })
    expect(insertAtSelection('abc', 2, 1, 'Z')).toEqual({ content: 'aZc', caret: 2 })
  })

  it('into an empty body', () => {
    expect(insertAtSelection('', 0, 0, 'x')).toEqual({ content: 'x', caret: 1 })
  })

  it('exactly 100,000 characters is allowed; one more inserts nothing', () => {
    const text = 'abcde'
    expect(insertAtSelection('a'.repeat(CONTENT_MAX - 5), 0, 0, text)?.content).toHaveLength(CONTENT_MAX)
    expect(insertAtSelection('a'.repeat(CONTENT_MAX - 4), 0, 0, text)).toBeNull()
  })

  it('a replaced selection frees room for the new text', () => {
    expect(insertAtSelection('a'.repeat(CONTENT_MAX), 0, 5, 'abcde')?.content).toHaveLength(CONTENT_MAX)
  })
})

describe('addRef / removeRef (LIB-AC16, AC18)', () => {
  it('adds a ref at the end', () => {
    expect(addRef([feature], github)).toEqual([feature, github])
  })

  it('the same identity twice stays one chip', () => {
    expect(addRef([feature], { ...feature })).toEqual([feature])
  })

  it('stores only type, plugin and name, so a picker item keeps its description out', () => {
    const item = { ...github, description: 'GitHub server' } as PromptRef
    expect(addRef([], item)).toEqual([github])
    expect(addRef([], item)[0]).not.toHaveProperty('description')
  })

  it('removes by identity and leaves the others', () => {
    expect(removeRef([feature, github], { ...feature })).toEqual([github])
    expect(removeRef([feature], github)).toEqual([feature])
  })
})

describe('saveErrorMessage (PROM-E7, errors.ts mapping)', () => {
  it('an unclassified failure is the editor copy', () => {
    expect(saveErrorMessage({ code: 'XX000', message: 'boom' })).toBe(SAVE_FAILED)
  })
  it('a network failure uses the mapped text and says the input is kept', () => {
    expect(saveErrorMessage(new TypeError('Failed to fetch'))).toBe(
      "Can't reach Supabase. Check your connection and try again. Your changes are kept.",
    )
  })
  it('an expired session is named', () => {
    expect(saveErrorMessage({ status: 401, message: 'x' })).toBe('Session expired. Sign in again. Your changes are kept.')
  })
  it('a prompt deleted elsewhere is named', () => {
    expect(saveErrorMessage(new PromptNotFoundError())).toBe('This prompt no longer exists. Your changes are kept.')
  })
})
