import { useQuery } from '@tanstack/react-query'
import { probeSupabase, type ProbeFailure, type SupabaseConfig } from '@/lib/connection/supabaseConfig'
import { queryKeys } from '@/lib/queryKeys'

export const PROBE_STALE_MS = 5 * 60_000

export type SupabaseProbeState =
  | { state: 'checking' }
  | { state: 'connected' }
  | { state: 'error'; failure: ProbeFailure['status'] }

/**
 * Shared Supabase reachability probe: runs on mount, is kept 5 minutes and never polled.
 * The sign-in screen uses it now; the shell Settings view (UISET-T11) reuses it. `config = null` stays `checking`.
 */
export function useSupabaseProbe(config: { url: string; publishableKey: string } | null): SupabaseProbeState & {
  recheck: () => void
} {
  const query = useQuery({
    queryKey: queryKeys.supabaseProbe,
    enabled: config !== null,
    staleTime: PROBE_STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: ({ signal }) => probeSupabase(config as SupabaseConfig, signal),
  })
  const recheck = () => void query.refetch()
  if (!query.data || query.isFetching) return { state: 'checking', recheck }
  if (query.data.status === 'connected') return { state: 'connected', recheck }
  return { state: 'error', failure: query.data.status, recheck }
}
