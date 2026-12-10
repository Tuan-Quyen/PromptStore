import { PROMPTS_KEY_PREFIX } from '@/features/categories'

/** What the list query depends on; part of its key so each filter combination caches on its own. */
export type PromptFilters = { categoryId: string | null; favorites: boolean; q: string }

/** TanStack Query keys of this feature. All start with `PROMPTS_KEY_PREFIX` so a category rename or delete refreshes them. */
export const promptKeys = {
  all: PROMPTS_KEY_PREFIX,
  lists: [...PROMPTS_KEY_PREFIX, 'list'] as const,
  /** One prompt for the editor. Outside `lists`, so star patches (which read `key[2]` as filters) never touch it. */
  detail: (id: string) => [...PROMPTS_KEY_PREFIX, 'detail', id] as const,
  /** The prompt a generator session is linked to (GLINK). Outside `lists`, like `detail`. */
  bySession: (sessionId: string) => [...PROMPTS_KEY_PREFIX, 'session', sessionId] as const,
  /** Every tag of the owner with its count, for suggestions. Outside `lists`: `useToggleFavorite` reads `key[2]` of every `lists` key as filters. */
  tags: [...PROMPTS_KEY_PREFIX, 'tags'] as const,
  list: (filters: PromptFilters) => [...PROMPTS_KEY_PREFIX, 'list', filters] as const,
}
