import { z } from 'zod'
import type { ScanResponse, SkipScope } from '@shared/library'
import { supabase } from '@/lib/supabase'
import type { LibraryRow } from './model'

const COLUMNS = 'id, type, plugin, marketplace, name, description, transport, details, missing, last_seen_at'

/**
 * Every Library row of the signed-in admin. No user filter on purpose: RLS scopes the table (LIB-AC27), and a
 * client-side `user_id` could only ever narrow it. Unsorted; ordering is `buildLibraryView`.
 */
export async function list(): Promise<LibraryRow[]> {
  const { data, error } = await supabase.from('library_items').select(COLUMNS)
  if (error) throw error
  return (data ?? []) as LibraryRow[]
}

const syncResultSchema = z.object({ upserted: z.number().int(), marked_missing: z.number().int() })
export type SyncResult = { upserted: number; markedMissing: number }

/**
 * Scopes a skipped source leaves unread (LIB-E22), once each; `none` protects nothing, so it is not sent.
 * `synced_plugins` is not a DB keep kind (sync_library rejects it); every synced plugin has a marketplace, so its
 * rows are protected by `installed_plugins` (marketplace <> '') and that is what is sent (LSYN-AC4).
 */
export function keepScopes(skipped: ScanResponse['skipped']): SkipScope[] {
  const seen = new Map<string, SkipScope>()
  for (const { scope: raw } of skipped) {
    const scope: SkipScope = raw.kind === 'synced_plugins' ? { kind: 'installed_plugins' } : raw
    if (scope.kind !== 'none') seen.set(JSON.stringify(scope), scope)
  }
  return [...seen.values()]
}

/**
 * Saves one scan through RPC `sync_library` (one transaction): upserts every item (LIB-AC5, no duplicates) and,
 * only when the scan was complete (`truncated` is false), marks rows absent from it as missing (LIB-AC6) except
 * those a skipped source protects (`keep`, LIB-E22). Items are projected field by field, so nothing but the
 * scanned metadata is sent; `user_id` is never sent (the DB uses `auth.uid()`). Throws the PostgREST error as is.
 */
export async function syncLibrary(scan: ScanResponse): Promise<SyncResult> {
  const items = scan.items.map((item) => ({
    type: item.type,
    marketplace: item.marketplace,
    plugin: item.plugin,
    name: item.name,
    description: item.description,
    transport: item.transport,
    details: item.details,
  }))
  const { data, error } = await supabase.rpc('sync_library', {
    items,
    mark_missing: !scan.truncated,
    keep: keepScopes(scan.skipped),
  })
  if (error) throw error
  const parsed = syncResultSchema.safeParse(data)
  if (!parsed.success) throw new Error('Unexpected sync response')
  return { upserted: parsed.data.upserted, markedMissing: parsed.data.marked_missing }
}

/**
 * Removes a Library item (LIB-AC28): a plugin takes its commands, skills and servers with it (one statement on
 * marketplace + plugin), any other item goes by id. RLS scopes both. Resolves with the number of rows removed;
 * 0 means it was already gone, which is the state the caller wanted.
 */
export async function removeItem(row: Pick<LibraryRow, 'id' | 'type' | 'plugin' | 'marketplace'>): Promise<number> {
  const base = supabase.from('library_items').delete()
  const query = row.type === 'plugin' ? base.eq('marketplace', row.marketplace).eq('plugin', row.plugin) : base.eq('id', row.id)
  const { data, error } = await query.select('id')
  if (error) throw error
  return data?.length ?? 0
}
