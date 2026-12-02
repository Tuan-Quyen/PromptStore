import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { setFavorite, type PromptListItem } from './api'
import { sortPrompts } from './helpers'
import { promptKeys, type PromptFilters } from './keys'

type Pending = {
  /** What the server holds, as far as this tab knows. */
  confirmed: boolean
  /** What the last click asked for. */
  desired: boolean
}

/**
 * Star toggle with an optimistic update (PROM-AC15) and a last-click-wins race rule (PROM-E6).
 *
 * The click patches every cached list at once (the card moves to the starred block, or leaves the Favorites
 * list). Requests for one prompt run one at a time: a click during a request only updates `desired`, and the
 * next request is sent when the current one settles. So responses cannot arrive out of order, and the UI ends
 * equal to the server. A failed request puts the star back to the confirmed value and shows an error toast.
 */
export function useToggleFavorite() {
  const queryClient = useQueryClient()
  const pending = useRef(new Map<string, Pending>())
  // A revert needs the server's list back, but a refetch while another star is in flight could return that
  // prompt in its old state and undo its optimistic patch. So the last request to settle runs the refetch.
  const needsRefresh = useRef(false)

  const patch = useCallback(
    (id: string, value: boolean) => {
      for (const [key, data] of queryClient.getQueriesData<PromptListItem[]>({ queryKey: promptKeys.lists })) {
        if (!data?.some((p) => p.id === id)) continue
        const filters = key[2] as PromptFilters
        // The Favorites list no longer holds an unstarred prompt.
        const kept = filters.favorites && !value ? data.filter((p) => p.id !== id) : data
        queryClient.setQueryData(
          key,
          sortPrompts(kept.map((p) => (p.id === id ? { ...p, is_favorite: value } : p))),
        )
      }
    },
    [queryClient],
  )

  const drain = useCallback(
    async (id: string, state: Pending) => {
      let reverted = false
      while (state.desired !== state.confirmed) {
        const sent = state.desired
        try {
          await setFavorite(id, sent)
          state.confirmed = sent
        } catch {
          // Nothing left to ask for if a later click already undid this one: UI and server agree.
          if (state.desired !== state.confirmed) {
            toast.error("Couldn't update favorite")
            state.desired = state.confirmed
            patch(id, state.confirmed)
            reverted = true
          }
          break
        }
      }
      pending.current.delete(id)
      // A card removed from the Favorites list while optimistic comes back from the server.
      if (reverted) needsRefresh.current = true
      if (needsRefresh.current && pending.current.size === 0) {
        needsRefresh.current = false
        void queryClient.invalidateQueries({ queryKey: promptKeys.lists })
      }
    },
    [patch, queryClient],
  )

  /** `next` is the state the user asked for; the star shown before the click is its opposite. */
  return useCallback(
    (id: string, next: boolean) => {
      const state = pending.current.get(id)
      if (state) {
        state.desired = next
        patch(id, next)
        return
      }
      const created: Pending = { confirmed: !next, desired: next }
      pending.current.set(id, created)
      // A refetch started before the click could land after the patch and undo it.
      void queryClient.cancelQueries({ queryKey: promptKeys.lists })
      patch(id, next)
      void drain(id, created)
    },
    [drain, patch, queryClient],
  )
}
