/** One place for TanStack Query keys; later features add their own entries. */
export const queryKeys = {
  /** Supabase reachability probe (sign-in screen now, shell Settings in T11); staleTime 5 min, never polled. */
  supabaseProbe: ['supabase', 'probe'] as const,
  health: ['bridge', 'health'] as const,
  /** `GET /api/settings` of the paired bridge (Settings dialog, UISET-T11). */
  bridgeSettings: ['bridge', 'settings'] as const,
  /** The Library list; Add, edit, import and remove invalidate it. */
  library: ['library', 'list'] as const,
  /** Every cached Library page; the same writes invalidate it (PAGE). */
  libraryPages: ['library', 'page'] as const,
  /** One Library page: the filters and the page number are the key, so each page caches on its own. */
  libraryPage: <A extends object>(args: A) => ['library', 'page', args] as const,
}
