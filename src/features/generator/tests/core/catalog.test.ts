import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { loadTagNames, toCategoryNames, toTagNames } from '../../catalog'
import { promptKeys } from '@/features/prompts/keys'

const c = (name: string, is_system = false) => ({ id: name, name, is_system })

describe('toCategoryNames (GCAT)', () => {
  it('keeps user names, drops the system Other, dedupes case-insensitively and caps at 100', () => {
    expect(toCategoryNames([c('Writing'), c('Other', true), c('writing'), c('Coding')])).toEqual(['Writing', 'Coding'])
    expect(toCategoryNames(undefined)).toEqual([])
    expect(toCategoryNames(Array.from({ length: 150 }, (_, i) => c(`c${i}`)))).toHaveLength(100)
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
