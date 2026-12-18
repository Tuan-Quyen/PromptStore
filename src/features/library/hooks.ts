import { queryOptions, skipToken, useQuery } from '@tanstack/react-query'
import { HEALTH_RETRY_DELAY_MS, scanLibrary, shouldRetryHealth } from '@/lib/bridge'
import { queryKeys } from '@/lib/queryKeys'
import { flattenScan } from './model'

/**
 * The Library is one scan of Claude user scope on this machine (ADR-0022); nothing is stored. Every consumer reads this
 * query: the page, the picker, the ref chips, the Generator. A scan under 30 s old is reused; a window refocus rescans.
 * On the hosted build the query never runs and `scanLibrary` is not in the bundle: its data stays `undefined`, which
 * `refStatus` reads as "unknown".
 */
export const libraryScanQuery = () =>
  queryOptions({
    queryKey: queryKeys.libraryScan,
    queryFn: __BRIDGE_ENABLED__ ? ({ signal }) => scanLibrary(signal) : skipToken,
    staleTime: 30_000,
    retry: shouldRetryHealth,
    retryDelay: HEALTH_RETRY_DELAY_MS,
    refetchOnWindowFocus: true,
  })

/**
 * The scan as it came back: skills, plugins with their children, MCP names, claude.ai connectors, what was skipped.
 * `fresh` scans on every mount (the Library page); a failed refetch keeps the last data.
 */
export function useLibraryScan({ fresh = false }: { fresh?: boolean } = {}) {
  return useQuery({ ...libraryScanQuery(), ...(fresh ? { refetchOnMount: 'always' as const } : {}) })
}

/**
 * The scan flattened to referenceable entries (`flattenScan`). `data` is `undefined` while loading and after a failed
 * first scan, which `refStatus` reads as "unknown".
 */
export function useLibrary() {
  return useQuery({ ...libraryScanQuery(), select: flattenScan })
}
