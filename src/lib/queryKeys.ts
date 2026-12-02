/** One place for TanStack Query keys; later features add their own entries. */
export const queryKeys = {
  health: ['bridge', 'health'] as const,
  /** The Library list; Sync and remove invalidate it. */
  library: ['library', 'list'] as const,
}
