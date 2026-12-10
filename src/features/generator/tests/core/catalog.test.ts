import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { loadTagNames, toCatalog, toCategoryNames, toTagNames } from '../../catalog'
import { promptKeys } from '@/features/prompts/keys'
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

describe('toTagNames (PTAG)', () => {
  it('keeps names in the given order, skips the ones not in normal form, dedupes and caps at 50', () => {
    expect(toTagNames([{ tag: 'debug' }, { tag: 'Bad Case' }, { tag: 'a,b' }, { tag: 'debug' }, { tag: 'code review' }])).toEqual(['debug', 'code review'])
    expect(toTagNames(undefined)).toEqual([])
    expect(toTagNames(Array.from({ length: 80 }, (_, i) => ({ tag: `t${i}` })))).toHaveLength(50)
  })
})

describe('loadTagNames (PTAG)', () => {
  it('reads the cached tag list and returns its names', async () => {
    const client = new QueryClient()
    client.setQueryData(promptKeys.tags, [{ tag: 'debug', count: 3 }, { tag: 'api', count: 1 }])
    expect(await loadTagNames(client)).toEqual(['debug', 'api'])
  })

  it('is [] when the list cannot be loaded, so the turn still runs', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const fetchQuery = vi.spyOn(client, 'fetchQuery').mockRejectedValue(new Error('offline'))
    expect(await loadTagNames(client)).toEqual([])
    expect(fetchQuery).toHaveBeenCalled()
  })
})
