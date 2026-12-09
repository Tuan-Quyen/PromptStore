import { z } from 'zod'
import type { ScanResponse, SkipScope } from '@shared/library'
import { deleteInChunks, type DeleteManyResult } from '@/lib/chunkedDelete'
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

export type RemoveItemsResult = DeleteManyResult

/** The ids of a picked plugin's children, by plugin id. A plugin is only deleted once all of them are. */
export type PluginChildren = Readonly<Record<string, readonly string[]>>

const deleteRows = (ids: string[]) =>
  deleteInChunks(
    ids,
    (chunk) => supabase.from('library_items').delete().in('id', chunk).select('id'),
    (missing) => supabase.from('library_items').select('id').in('id', missing),
  )

/**
 * Deletes Library rows by id in chunks (UISET-AC2, see `deleteInChunks`). RLS scopes the table to the owner. There
 * is no transaction, so a plugin row (a key of `plugins`) goes last and only when every one of its children was
 * deleted, never leaving children without their plugin; otherwise it stays and is `failed` (UISET F12).
 */
export async function removeItems(ids: string[], plugins: PluginChildren = {}): Promise<RemoveItemsResult> {
  const asked = new Set(ids)
  const parents = ids.filter((id) => id in plugins)
  const first = await deleteRows(ids.filter((id) => !(id in plugins)))
  const done = new Set(first.deleted)
  const ready = parents.filter((id) => plugins[id]!.every((child) => asked.has(child) && done.has(child)))
  const second = await deleteRows(ready)
  const blocked = parents.filter((id) => !ready.includes(id))
  return { deleted: [...first.deleted, ...second.deleted], failed: [...first.failed, ...second.failed, ...blocked] }
}
