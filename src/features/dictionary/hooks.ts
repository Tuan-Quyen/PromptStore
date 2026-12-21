import { queryOptions, useQuery } from '@tanstack/react-query'
import { loadDictionary } from './api'
import { dictionaryKeys } from './keys'

/**
 * The dictionary is reference data: one read per page load, shared by the Dictionary page and the Generator. Memory only, so
 * a reload picks up a new seed. No refetch on focus or reconnect; the default retry stays.
 */
export const dictionaryQuery = () =>
  queryOptions({
    queryKey: dictionaryKeys.all,
    queryFn: loadDictionary,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

export function useDictionary() {
  return useQuery(dictionaryQuery())
}
