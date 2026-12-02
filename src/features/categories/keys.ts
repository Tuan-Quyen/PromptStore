/** TanStack Query keys of this feature (feature-local on purpose; `src/lib/queryKeys.ts` is not extended). */
export const categoryKeys = {
  all: ['categories'] as const,
  seed: ['categories', 'seed'] as const,
  list: ['categories', 'list'] as const,
  promptCount: (id: string) => ['categories', 'promptCount', id] as const,
}

/**
 * Prefix every prompts query key must start with. A category rename or delete changes what prompt rows show
 * (name, category after the move to Other), so the mutations invalidate this prefix.
 */
export const PROMPTS_KEY_PREFIX = ['prompts'] as const
