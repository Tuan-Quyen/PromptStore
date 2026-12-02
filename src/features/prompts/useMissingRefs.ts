import type { PromptRef } from '@shared/library'
import { countMissing, useLibrary } from '@/features/library'

/**
 * How many of `refs` are missing from the Library (LIB-AC17). 0 while the Library list loads or failed to load:
 * missing is shown only once the list is known (LIB-AC32, LIB-E13).
 */
export function useMissingRefs(refs: readonly PromptRef[]): number {
  const library = useLibrary()
  return countMissing(refs, library.data)
}
