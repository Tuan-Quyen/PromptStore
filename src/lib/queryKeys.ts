/** One place for TanStack Query keys; later features add their own entries. */
export const queryKeys = {
  /** Supabase reachability probe (sign-in screen now, shell Settings in T11); staleTime 5 min, never polled. */
  supabaseProbe: ['supabase', 'probe'] as const,
  health: ['bridge', 'health'] as const,
  /** `GET /api/settings` of the paired bridge (Settings dialog, UISET-T11). */
  bridgeSettings: ['bridge', 'settings'] as const,
  /** The Library: one scan of Claude user scope on this machine (ADR-0022); every consumer reads it. */
  libraryScan: ['library', 'scan'] as const,
}
