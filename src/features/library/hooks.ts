import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { LibraryItemDraft } from '@shared/library'
import { queryKeys } from '@/lib/queryKeys'
import { importItems, list, removeItems, saveItems } from './api'
import { checkRoom, countNew, type LibraryRow } from './model'

/**
 * The Library list. `data` is `undefined` while loading and after a failed first load, which is exactly what
 * `refStatus` reads as "unknown". A refetch that fails keeps the last loaded rows.
 */
export function useLibrary() {
  return useQuery({
    queryKey: queryKeys.library,
    queryFn: list,
    retry: false,
    // Several components read this list (page, picker, prompt cards); one mounting later must not refetch it.
    // Every write below refreshes it through invalidateQueries, which ignores staleTime.
    staleTime: 30_000,
  })
}

/** Rows in the loaded list; 0 when it has not loaded (the cap is then not checked: the table has none). */
const loadedCount = (client: QueryClient) => client.getQueryData<LibraryRow[]>(queryKeys.library)?.length ?? 0

/**
 * Imports the drafts in one statement; resolves with the rows actually inserted (existing items are skipped).
 * Refused as a whole with `LibraryFullError` when they do not all fit under the 500 cap.
 */
export function useImportItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'import'],
    mutationFn: (drafts: LibraryItemDraft[]) => {
      checkRoom(loadedCount(queryClient), drafts.length)
      return importItems(drafts)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  })
}

/**
 * Saves the drafts as a merge upsert; resolves with the rows written. Only the New ones need room: refused as a
 * whole with `LibraryFullError` when they do not fit under the 500 cap; updates take no slot.
 */
export function useSaveItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'save'],
    mutationFn: (drafts: LibraryItemDraft[]) => {
      const rows = queryClient.getQueryData<LibraryRow[]>(queryKeys.library) ?? []
      checkRoom(rows.length, countNew(drafts, rows))
      return saveItems(drafts)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  })
}

/** Deletes Library rows by id; the list refetches after any outcome, partial failures included. */
export function useRemoveLibraryItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'delete'],
    mutationFn: ({ ids }: { ids: string[] }) => removeItems(ids),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  })
}
