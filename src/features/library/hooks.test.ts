import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItemDraft } from '@shared/library'
import { queryKeys } from '@/lib/queryKeys'
import { importItems, list, removeItems, saveItems } from './api'
import { useImportItems, useLibrary, useRemoveLibraryItems, useSaveItems } from './hooks'
import { LibraryFullError, refStatus, type LibraryRow } from './model'

// Patched at the module boundary (`./api` = Supabase); never the network.
vi.mock('./api', () => ({ list: vi.fn(), removeItems: vi.fn(), importItems: vi.fn(), saveItems: vi.fn() }))

const listMock = vi.mocked(list)
const removeMock = vi.mocked(removeItems)
const importMock = vi.mocked(importItems)
const saveMock = vi.mocked(saveItems)

const row = (id: string): LibraryRow => ({ id, type: 'skill', plugin: '', name: id, description: null, transport: null })
const draft = (name: string): LibraryItemDraft => ({ type: 'skill', plugin: '', name, description: null, transport: null })
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`r${i}`))

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return { client, wrapper }
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useLibrary (LIB-AC27, LIB-AC32)', () => {
  it('loads the rows; before that data is undefined, which refStatus reads as unknown', async () => {
    let resolve!: (rows: LibraryRow[]) => void
    listMock.mockReturnValue(new Promise((r) => (resolve = r)))
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    expect(result.current.data).toBeUndefined()
    expect(refStatus({ type: 'skill', plugin: '', name: 'a' }, result.current.data)).toBe('unknown')
    resolve([row('a')])
    await waitFor(() => expect(result.current.data).toEqual([row('a')]))
    expect(refStatus({ type: 'skill', plugin: '', name: 'a' }, result.current.data)).toBe('present')
  })

  it('a failed load keeps data undefined (unknown, never "missing") and does not retry on its own', async () => {
    listMock.mockRejectedValue(new Error('network'))
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
    expect(refStatus({ type: 'skill', plugin: '', name: 'a' }, result.current.data)).toBe('unknown')
    expect(listMock).toHaveBeenCalledTimes(1)
  })

  it('shares one load between components that mount close together', async () => {
    listMock.mockResolvedValue([row('a')])
    const { wrapper } = setup()
    const first = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(first.result.current.data).toBeDefined())
    renderHook(() => useLibrary(), { wrapper })
    expect(listMock).toHaveBeenCalledTimes(1)
  })
})

describe('useImportItems (LMAN-AC9, LMAN-AC17)', () => {
  it('imports the drafts in one call, returns the rows actually inserted and refreshes the list', async () => {
    importMock.mockResolvedValue([row('pdf')])
    const { client, wrapper } = setup()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const imported = renderHook(() => useImportItems(), { wrapper })
    let result: unknown
    await act(async () => {
      result = await imported.result.current.mutateAsync([draft('pdf'), draft('github')])
    })
    expect(importMock).toHaveBeenCalledTimes(1)
    expect(importMock).toHaveBeenCalledWith([draft('pdf'), draft('github')])
    expect(result).toEqual([row('pdf')])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.library })
  })

  it('refuses the whole import when it does not fit: "Only 20 more items fit", nothing sent', async () => {
    listMock.mockResolvedValue(rows(480))
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toHaveLength(480))
    const imported = renderHook(() => useImportItems(), { wrapper })
    await act(async () => {
      const error = await imported.result.current.mutateAsync(Array.from({ length: 30 }, (_, i) => draft(`n${i}`))).then(
        () => null,
        (e: unknown) => e,
      )
      expect(error).toBeInstanceOf(LibraryFullError)
      expect((error as Error).message).toBe('Only 20 more items fit')
    })
    expect(importMock).not.toHaveBeenCalled()
  })
})
describe('useSaveItems (LMAN-AC7, AC17, AC30: merge upsert)', () => {
  it('saves the drafts in one call, returns the rows and refreshes the list', async () => {
    saveMock.mockResolvedValue([row('pdf')])
    const { client, wrapper } = setup()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const saved = renderHook(() => useSaveItems(), { wrapper })
    let result: unknown
    await act(async () => {
      result = await saved.result.current.mutateAsync([draft('pdf')])
    })
    expect(saveMock).toHaveBeenCalledTimes(1)
    expect(saveMock).toHaveBeenCalledWith([draft('pdf')])
    expect(result).toEqual([row('pdf')])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.library })
  })

  it('counts New only: 500 items, 3 updates and 0 new still saves (updates take no slot)', async () => {
    listMock.mockResolvedValue(rows(500))
    saveMock.mockResolvedValue([])
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toHaveLength(500))
    const saved = renderHook(() => useSaveItems(), { wrapper })
    await act(async () => {
      await saved.result.current.mutateAsync([draft('r0'), draft('r1'), draft('r2')])
    })
    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('refuses when the New ones do not fit: 480 items, 30 new and 5 updates says "Only 20 more items fit", nothing sent', async () => {
    listMock.mockResolvedValue(rows(480))
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toHaveLength(480))
    const saved = renderHook(() => useSaveItems(), { wrapper })
    const drafts = [...Array.from({ length: 30 }, (_, i) => draft(`n${i}`)), ...Array.from({ length: 5 }, (_, i) => draft(`r${i}`))]
    await act(async () => {
      const error = await saved.result.current.mutateAsync(drafts).then(
        () => null,
        (e: unknown) => e,
      )
      expect(error).toBeInstanceOf(LibraryFullError)
      expect((error as Error).message).toBe('Only 20 more items fit')
    })
    expect(saveMock).not.toHaveBeenCalled()
  })

  it('a database error is thrown as is and the list still refreshes', async () => {
    saveMock.mockRejectedValue({ code: '23514' })
    const { client, wrapper } = setup()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const saved = renderHook(() => useSaveItems(), { wrapper })
    await act(async () => {
      await expect(saved.result.current.mutateAsync([draft('a')])).rejects.toMatchObject({ code: '23514' })
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.library })
  })
})
describe('useRemoveLibraryItems (LMAN-AC6)', () => {
  it('deletes through the api by id and refreshes the list', async () => {
    removeMock.mockResolvedValue({ deleted: ['b'], failed: [] })
    listMock.mockResolvedValue([row('a'), row('b')])
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toHaveLength(2))
    const remove = renderHook(() => useRemoveLibraryItems(), { wrapper })
    listMock.mockResolvedValue([row('a')])
    await act(async () => {
      await remove.result.current.mutateAsync({ ids: ['b'] })
    })
    expect(removeMock).toHaveBeenCalledWith(['b'])
    await waitFor(() => expect(library.result.current.data).toEqual([row('a')]))
  })

  it('surfaces a failure to the caller', async () => {
    const failure = new Error('rls')
    removeMock.mockRejectedValue(failure)
    const { wrapper } = setup()
    const remove = renderHook(() => useRemoveLibraryItems(), { wrapper })
    await act(async () => {
      await expect(remove.result.current.mutateAsync({ ids: ['b'] })).rejects.toBe(failure)
    })
  })
})
