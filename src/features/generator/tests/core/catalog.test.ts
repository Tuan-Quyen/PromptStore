import { describe, expect, it } from 'vitest'
import { toCatalog, toCategoryNames } from '../../catalog'
import type { LibraryRow } from '@/features/library'

const c = (name: string, is_system = false) => ({ id: name, name, is_system })

describe('toCategoryNames (GCAT)', () => {
  it('keeps user names, drops the system Other, dedupes case-insensitively and caps at 100', () => {
    expect(toCategoryNames([c('Writing'), c('Other', true), c('writing'), c('Coding')])).toEqual(['Writing', 'Coding'])
    expect(toCategoryNames(undefined)).toEqual([])
    expect(toCategoryNames(Array.from({ length: 150 }, (_, i) => c(`c${i}`)))).toHaveLength(100)
  })
})

const row = (over: Partial<LibraryRow>) =>
  ({ type: 'command', plugin: 'p', name: 'n', description: 'd', ...over }) as LibraryRow

describe('toCatalog argument_hint (GLEAN)', () => {
  it('passes a row argument_hint through to the catalog item', () => {
    expect(toCatalog([row({ argument_hint: '[file]' })])).toEqual([
      { type: 'command', plugin: 'p', name: 'n', description: 'd', argument_hint: '[file]' },
    ])
  })

  it('leaves argument_hint out for rows with none (absent, null or empty)', () => {
    const out = toCatalog([row({ name: 'a' }), row({ name: 'b', argument_hint: null }), row({ name: 'c', argument_hint: '' })])
    expect(out).toHaveLength(3)
    for (const item of out) expect(item.argument_hint ?? null).toBeNull()
  })
})

describe('toCatalog legacy rows (LNOMCP)', () => {
  it('drops a legacy mcp row (and a plugin row), keeping command and skill rows', () => {
    const out = toCatalog([row({ type: 'mcp' as never, name: 'old' }), row({ type: 'plugin' as never, name: 'pl' }), row({ name: 'keep' })])
    expect(out.map((i) => i.name)).toEqual(['keep'])
  })
})
