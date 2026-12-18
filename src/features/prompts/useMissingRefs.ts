import type { PromptRef } from '@shared/library'
import { countMissing, useLibrary, useLibraryScan } from '@/features/library'

/**
 * How many of `refs` are missing from the Library (LIB-AC17). 0 while the scan loads, failed, or did not read the
 * ref's source in full: missing is shown only on a complete scan (LIB-AC32, LIB-E13, ADR-0022).
 */
export function useMissingRefs(refs: readonly PromptRef[]): number {
  const library = useLibrary()
  const scan = useLibraryScan()
  return countMissing(refs, library.data, scan.data)
}
