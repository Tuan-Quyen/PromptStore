import { describe, expect, it } from 'vitest'
import {
  collapseLineBreaks,
  metaFor,
  readVariableMeta,
  setVariableMeta,
  toStoredVariables,
  VARIABLE_META_MAX,
  type VariableMetaEntry,
} from './variableMeta'

const entry = (name: string, hint = '', example = ''): VariableMetaEntry => ({ name, hint, example })
const json = (text: string) => JSON.parse(text) as unknown

describe('readVariableMeta (PTE-E9, AC24)', () => {
  it('reads valid entries sorted by name', () => {
    expect(readVariableMeta({ b: { hint: 'B', example: 'b' }, a: { hint: 'A', example: '' } })).toEqual([
      entry('a', 'A', ''),
      entry('b', 'B', 'b'),
    ])
  })

  it('{} and non-objects read as no entries', () => {
    for (const raw of [{}, null, undefined, 'x', 5, true, [], [{ hint: 'x' }]]) expect(readVariableMeta(raw)).toEqual([])
  })

  it('drops keys that are not valid names', () => {
    expect(readVariableMeta({ '1bad': { hint: 'x' }, 'a b': { hint: 'x' }, '': { hint: 'x' }, ok: { hint: 'x' } })).toEqual([
      entry('ok', 'x'),
    ])
  })

  it('drops values that are not objects', () => {
    expect(readVariableMeta({ a: 'x', b: null, c: 5, d: ['hint'], e: { hint: 'ok' } })).toEqual([entry('e', 'ok')])
  })

  it('reads a non-string hint or example as empty; both empty drops the entry', () => {
    expect(readVariableMeta({ a: { hint: 5, example: 'e' }, b: { hint: {}, example: null }, c: {} })).toEqual([
      entry('a', '', 'e'),
    ])
  })

  it('keeps keys that are not in any content (pruned only on save)', () => {
    expect(readVariableMeta({ gone: { hint: 'x' } })).toEqual([entry('gone', 'x')])
  })

  it('__proto__ and constructor are ordinary names; the prototype is not read', () => {
    const raw = json('{"__proto__":{"hint":"p"},"constructor":{"example":"c"}}')
    expect(readVariableMeta(raw)).toEqual([entry('__proto__', 'p'), entry('constructor', '', 'c')])
    const inherited = Object.create({ inherited: { hint: 'x' } }) as unknown
    expect(readVariableMeta(inherited)).toEqual([])
  })
})

describe('toStoredVariables (PTE-E2, E3, E10, E15, AC24)', () => {
  it('keeps entries whose name is in the content', () => {
    expect(toStoredVariables([entry('city', 'Where', 'Da Nang')], 'Hi {{city}}')).toEqual({
      city: { hint: 'Where', example: 'Da Nang' },
    })
  })

  it('drops names that left the content (E2), with defaults and spacing in the content', () => {
    expect(toStoredVariables([entry('a', 'x'), entry('b', 'y')], '{{ a|d }} text')).toEqual({
      a: { hint: 'x', example: '' },
    })
  })

  it('invalid forms in the content do not keep an entry (E3)', () => {
    expect(toStoredVariables([entry('a', 'x')], '{{a b}} {{a {{1a}}')).toEqual({})
  })

  it('drops entries with both fields empty, whitespace included', () => {
    expect(toStoredVariables([entry('a'), entry('b', '  ', '\n')], '{{a}} {{b}}')).toEqual({})
  })

  it('nothing kept is {} (AC24)', () => {
    expect(toStoredVariables([], '{{a}}')).toEqual({})
    expect(toStoredVariables([entry('a', 'x')], 'plain')).toEqual({})
  })

  it('line breaks become one space and the text is trimmed (E10)', () => {
    expect(toStoredVariables([entry('a', '  one\r\ntwo\n\nthree  ', '\nx\n')], '{{a}}')).toEqual({
      a: { hint: 'one two three', example: 'x' },
    })
  })

  it('__proto__ and constructor survive as own keys and do not touch the prototype', () => {
    const stored = toStoredVariables([entry('__proto__', 'p'), entry('constructor', '', 'c')], '{{__proto__}} {{constructor}}')
    expect(Object.keys(stored).sort()).toEqual(['__proto__', 'constructor'])
    expect(Object.getPrototypeOf(stored)).toBe(Object.prototype)
    expect(Object.hasOwn(stored, '__proto__')).toBe(true)
    expect(json(JSON.stringify(stored))).toEqual(
      json('{"__proto__":{"hint":"p","example":""},"constructor":{"hint":"","example":"c"}}'),
    )
  })

  it('read and store round-trip', () => {
    const raw = { a: { hint: 'x', example: 'y' }, b: { hint: '', example: 'z' } }
    expect(toStoredVariables(readVariableMeta(raw), '{{a}} {{b}}')).toEqual(raw)
  })

  it('does not mutate its input', () => {
    const entries = [entry('a', ' x\n')]
    toStoredVariables(entries, '{{a}}')
    expect(entries).toEqual([entry('a', ' x\n')])
  })
})

describe('setVariableMeta / metaFor', () => {
  it('appends a new entry', () => {
    expect(setVariableMeta([], 'a', { hint: 'h' })).toEqual([entry('a', 'h')])
  })

  it('updates one field and keeps the other, at the same position', () => {
    const before = [entry('a', 'h', 'e'), entry('b', 'x')]
    expect(setVariableMeta(before, 'a', { example: 'new' })).toEqual([entry('a', 'h', 'new'), entry('b', 'x')])
    expect(before).toEqual([entry('a', 'h', 'e'), entry('b', 'x')])
  })

  it('clearing the last non-empty field removes the entry, so typing then clearing is not dirty', () => {
    const typed = setVariableMeta([], 'a', { hint: 'h' })
    expect(setVariableMeta(typed, 'a', { hint: '' })).toEqual([])
    expect(setVariableMeta([entry('a', 'h', 'e')], 'a', { hint: '' })).toEqual([entry('a', '', 'e')])
  })

  it('setting an absent entry to empty adds nothing', () => {
    expect(setVariableMeta([entry('b', 'x')], 'a', { hint: '' })).toEqual([entry('b', 'x')])
  })

  it('works with __proto__ and constructor', () => {
    const next = setVariableMeta(setVariableMeta([], '__proto__', { hint: 'p' }), 'constructor', { example: 'c' })
    expect(next).toEqual([entry('__proto__', 'p'), entry('constructor', '', 'c')])
    expect(metaFor(next, '__proto__')).toEqual({ hint: 'p', example: '' })
    expect(metaFor(next, 'toString')).toEqual({ hint: '', example: '' })
  })

  it('metaFor of an absent name is empty', () => {
    expect(metaFor([], 'a')).toEqual({ hint: '', example: '' })
    expect(metaFor([entry('a', 'h', 'e')], 'a')).toEqual({ hint: 'h', example: 'e' })
  })
})

describe('collapseLineBreaks', () => {
  it('turns each run of line breaks into one space', () => {
    expect(collapseLineBreaks('a\r\nb\n\nc\rd')).toBe('a b c d')
    expect(VARIABLE_META_MAX).toBe(200)
  })
})
