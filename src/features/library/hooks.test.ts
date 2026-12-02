import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { queryKeys } from '@/lib/queryKeys'
import { list, removeItem, syncLibrary } from './api'
import { runSync, useLibrary, useRemoveLibraryItem, useSyncLibrary } from './hooks'
import { LibrarySaveError, refStatus, type LibraryRow } from './model'

// Patched at the module boundaries (`./api` = Supabase, `@/lib/bridge` = fetch); never the network.
vi.mock('./api', () => ({ list: vi.fn(), removeItem: vi.fn(), syncLibrary: vi.fn() }))
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))

const listMock = vi.mocked(list)
const removeMock = vi.mocked(removeItem)
const syncMock = vi.mocked(syncLibrary)
const scanMock = vi.mocked(scanLibrary)

const scan: ScanResponse = { items: [], skipped: [{ name: 'x', reason: 'unreadable', scope: { kind: 'user_skills' } }], truncated: false }
const row = (id: string): LibraryRow => ({
  id,
  type: 'skill',
  plugin: '',
  marketplace: '',
  name: id,
  description: null,
  transport: null,
  details: {},
  missing: false,
  last_seen_at: '2026-12-02T10:00:00Z',
})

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

describe('useSyncLibrary (LIB-AC5, LIB-AC6, LIB-AC8, LIB-E11, LIB-E14)', () => {
  it('scans, saves that scan, returns the outcome and refreshes the list', async () => {
    scanMock.mockResolvedValue(scan)
    syncMock.mockResolvedValue({ upserted: 3, markedMissing: 1 })
    listMock.mockResolvedValue([row('a')])
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toBeDefined())
    const sync = renderHook(() => useSyncLibrary(), { wrapper })
    listMock.mockResolvedValue([row('a'), row('b')])
    let outcome: unknown
    await act(async () => {
      outcome = await sync.result.current.mutateAsync()
    })
    expect(scanMock).toHaveBeenCalledTimes(1)
    expect(syncMock).toHaveBeenCalledWith(scan)
    expect(outcome).toEqual({ upserted: 3, markedMissing: 1, skipped: scan.skipped, truncated: false })
    await waitFor(() => expect(library.result.current.data).toHaveLength(2))
  })

  it('a bridge failure surfaces as the BridgeError, saves nothing and leaves the cached list as it was (AC8)', async () => {
    const down = new BridgeError('unreachable', 0, 'Bridge unreachable')
    scanMock.mockRejectedValue(down)
    listMock.mockResolvedValue([row('a')])
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toEqual([row('a')]))
    const sync = renderHook(() => useSyncLibrary(), { wrapper })
    await act(async () => {
      await expect(sync.result.current.mutateAsync()).rejects.toBe(down)
    })
    expect(syncMock).not.toHaveBeenCalled()
    expect(library.result.current.data).toEqual([row('a')])
  })

  it('a failed save is a LibrarySaveError that keeps the cause (E14)', async () => {
    const dbError = { code: '23514', message: 'check violation' }
    scanMock.mockResolvedValue(scan)
    syncMock.mockRejectedValue(dbError)
    const { wrapper } = setup()
    const sync = renderHook(() => useSyncLibrary(), { wrapper })
    await act(async () => {
      const error = await sync.result.current.mutateAsync().then(
        () => null,
        (e: unknown) => e,
      )
      expect(error).toBeInstanceOf(LibrarySaveError)
      expect((error as LibrarySaveError).cause).toBe(dbError)
    })
  })

  it('runs once at a time: a second call while one runs shares it, and a later call runs again (E11)', async () => {
    let finish!: () => void
    scanMock.mockImplementation(() => new Promise((resolve) => (finish = () => resolve(scan))))
    syncMock.mockResolvedValue({ upserted: 0, markedMissing: 0 })
    const first = runSync()
    const second = runSync()
    expect(second).toBe(first)
    expect(scanMock).toHaveBeenCalledTimes(1)
    finish()
    await first
    scanMock.mockResolvedValue(scan)
    await runSync()
    expect(scanMock).toHaveBeenCalledTimes(2)
  })

  it('after a failed run the next call starts fresh', async () => {
    scanMock.mockRejectedValueOnce(new BridgeError('unreachable', 0, 'x'))
    await expect(runSync()).rejects.toBeInstanceOf(BridgeError)
    scanMock.mockResolvedValue(scan)
    syncMock.mockResolvedValue({ upserted: 0, markedMissing: 0 })
    await expect(runSync()).resolves.toMatchObject({ upserted: 0 })
  })

  it('refreshes the list after a failure too (the failed save may have changed nothing, but the view must be true)', async () => {
    scanMock.mockResolvedValue(scan)
    syncMock.mockRejectedValue(new Error('db'))
    listMock.mockResolvedValue([])
    const { client, wrapper } = setup()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const sync = renderHook(() => useSyncLibrary(), { wrapper })
    await act(async () => {
      await sync.result.current.mutateAsync().catch(() => undefined)
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.library })
  })
})

describe('useRemoveLibraryItem (LIB-AC28)', () => {
  it('removes through the api and refreshes the list', async () => {
    removeMock.mockResolvedValue(1)
    listMock.mockResolvedValue([row('a'), row('b')])
    const { wrapper } = setup()
    const library = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(library.result.current.data).toHaveLength(2))
    const remove = renderHook(() => useRemoveLibraryItem(), { wrapper })
    listMock.mockResolvedValue([row('a')])
    const target = { id: 'b', type: 'skill' as const, plugin: '', marketplace: '' }
    await act(async () => {
      await remove.result.current.mutateAsync(target)
    })
    expect(removeMock).toHaveBeenCalledWith(target)
    await waitFor(() => expect(library.result.current.data).toEqual([row('a')]))
  })

  it('surfaces a failure to the caller', async () => {
    const failure = new Error('rls')
    removeMock.mockRejectedValue(failure)
    const { wrapper } = setup()
    const remove = renderHook(() => useRemoveLibraryItem(), { wrapper })
    await act(async () => {
      await expect(remove.result.current.mutateAsync({ id: 'b', type: 'skill', plugin: '', marketplace: '' })).rejects.toBe(failure)
    })
  })
})
