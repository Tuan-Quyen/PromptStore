import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SkippedEntry } from '@shared/library'
import { scanLibrary } from '@/lib/bridge'
import { queryKeys } from '@/lib/queryKeys'
import { list, removeItems, syncLibrary, type PluginChildren } from './api'
import { LibrarySaveError } from './model'

/**
 * The Library list. `data` is `undefined` while loading and after a failed first load, which is exactly what
 * `refStatus` reads as "unknown" (LIB-AC32). A refetch that fails keeps the last loaded rows.
 */
export function useLibrary() {
  return useQuery({
    queryKey: queryKeys.library,
    queryFn: list,
    retry: false,
    // Several components read this list (page, picker, prompt cards); one mounting later must not refetch it.
    // Sync and remove refresh it through invalidateQueries, which ignores staleTime.
    staleTime: 30_000,
  })
}

export type SyncOutcome = {
  upserted: number
  markedMissing: number
  skipped: SkippedEntry[]
  truncated: boolean
}

async function runSyncOnce(): Promise<SyncOutcome> {
  const scan = await scanLibrary()
  try {
    const result = await syncLibrary(scan)
    return { ...result, skipped: scan.skipped, truncated: scan.truncated }
  } catch (error) {
    throw new LibrarySaveError(error)
  }
}

let inflight: Promise<SyncOutcome> | null = null

/** One run at a time, app-wide: a second call while one runs shares it (LIB-E11). */
export function runSync(): Promise<SyncOutcome> {
  if (!inflight) {
    inflight = runSyncOnce().finally(() => {
      inflight = null
    })
  }
  return inflight
}

/**
 * Sync: bridge scan, then RPC save. Bridge failures reach the caller as `BridgeError` (LIB-AC8, the list is
 * untouched); a failed save as `LibrarySaveError` (LIB-E14). The list refetches after either outcome.
 */
export function useSyncLibrary() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: runSync,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  })
}

/** Deletes Library rows by id (UISET-AC2; `plugins` maps a picked plugin to its children, F12); the list refetches after any outcome, partial failures included. */
export function useRemoveLibraryItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'delete'],
    mutationFn: ({ ids, plugins }: { ids: string[]; plugins?: PluginChildren }) => removeItems(ids, plugins),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  })
}
