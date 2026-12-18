import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { queryKeys } from '@/lib/queryKeys'
import { emptyScan, scanOfRows } from './fakeScan'
import { useLibrary, useLibraryScan } from './hooks'
import { refStatus } from './model'

// Patched at the bridge boundary (`scanLibrary`); never the network, never Supabase.
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const scanMock = vi.mocked(scanLibrary)

const SCAN = scanOfRows([{ type: 'skill', plugin: '', name: 'a' }])
const REF = { type: 'skill', plugin: '', name: 'a' } as const

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return { client, wrapper }
}

beforeEach(() => {
  scanMock.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('useLibrary (LIB-AC27, LIB-AC32, ADR-0022)', () => {
  it('loads the scan as entries; before that data is undefined, which refStatus reads as unknown', async () => {
    let resolve!: (scan: typeof SCAN) => void
    scanMock.mockReturnValue(new Promise((r) => (resolve = r)))
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    expect(result.current.data).toBeUndefined()
    expect(refStatus(REF, result.current.data)).toBe('unknown')
    resolve(SCAN)
    await waitFor(() => expect(result.current.data?.map((r) => r.id)).toEqual(['skill||a']))
    expect(refStatus(REF, result.current.data)).toBe('present')
  })

  it('a failed scan keeps data undefined (unknown, never "missing") and does not retry a bridge error that is not "unreachable"', async () => {
    scanMock.mockRejectedValue(new BridgeError('internal_error', 500, 'x'))
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
    expect(refStatus(REF, result.current.data)).toBe('unknown')
    expect(scanMock).toHaveBeenCalledTimes(1)
  })

  it('retries once, after a second, when the bridge looked unreachable', async () => {
    scanMock.mockRejectedValueOnce(new BridgeError('unreachable', 0, 'x')).mockResolvedValue(SCAN)
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined(), { timeout: 3000 })
    expect(scanMock).toHaveBeenCalledTimes(2)
  })

  it('shares one scan between components that mount close together, and the raw scan with the entries', async () => {
    scanMock.mockResolvedValue(SCAN)
    const { wrapper, client } = setup()
    const first = renderHook(() => useLibrary(), { wrapper })
    await waitFor(() => expect(first.result.current.data).toBeDefined())
    const raw = renderHook(() => useLibraryScan(), { wrapper })
    expect(raw.result.current.data).toEqual(SCAN)
    expect(client.getQueryData(queryKeys.libraryScan)).toEqual(SCAN)
    expect(scanMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the last scan when a rescan fails', async () => {
    scanMock.mockResolvedValue(SCAN)
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibraryScan(), { wrapper })
    await waitFor(() => expect(result.current.data).toEqual(SCAN))
    expect(result.current.isError).toBe(false) // a field that is never read is not re-rendered for
    scanMock.mockRejectedValue(new BridgeError('internal_error', 500, 'x'))
    await act(async () => {
      await result.current.refetch()
    })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toEqual(SCAN)
  })

  it('on the hosted build it never scans: data stays undefined (unknown)', async () => {
    vi.stubGlobal('__BRIDGE_ENABLED__', false)
    const { wrapper } = setup()
    const { result } = renderHook(() => useLibrary(), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.data).toBeUndefined()
    expect(result.current.fetchStatus).toBe('idle')
    expect(scanMock).not.toHaveBeenCalled()
    expect(emptyScan().skills).toEqual([])
  })
})
