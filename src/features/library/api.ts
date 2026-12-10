import type { LibraryItemDraft } from '@shared/library'
import { deleteInChunks, type DeleteManyResult } from '@/lib/chunkedDelete'
import { supabase } from '@/lib/supabase'
import type { LibraryRow } from './model'

const COLUMNS = 'id, type, plugin, name, description, argument_hint, transport'

/** The identity of a row as the schema defines it (`library_items_identity_key`, supabase/migrations/0002). */
const IDENTITY = 'user_id,marketplace,plugin,type,name'

/** The columns of a draft, field by field: nothing else reaches the table, and `user_id` is the DB default (`auth.uid()`). */
const fields = (d: LibraryItemDraft) => ({
  type: d.type,
  plugin: d.plugin,
  name: d.name,
  description: d.description,
  argument_hint: d.argument_hint ?? null,
  transport: d.transport,
})

/** A new row: `marketplace = ''`, so its identity is the `refKey` (type + plugin + name). */
const newRow = (d: LibraryItemDraft) => ({ ...fields(d), marketplace: '' })

/**
 * Every Library row of the signed-in admin. No user filter on purpose: RLS scopes the table, and a client-side
 * `user_id` could only ever narrow it. Rows of type `plugin` (legacy rows) are skipped. Unsorted;
 * ordering is `buildLibraryView`.
 */
export async function list(): Promise<LibraryRow[]> {
  const { data, error } = await supabase.from('library_items').select(COLUMNS).neq('type', 'plugin')
  if (error) throw error
  return (data ?? []) as LibraryRow[]
}

/**
 * Imports items in ONE statement (`insert ... on conflict do nothing` on the identity columns): atomic, an item
 * that is already there is skipped, never updated. Resolves with the rows actually inserted, so the caller can
 * report "Imported n items" from `.length`.
 */
export async function importItems(drafts: readonly LibraryItemDraft[]): Promise<LibraryRow[]> {
  if (drafts.length === 0) return []
  const { data, error } = await supabase
    .from('library_items')
    .upsert(drafts.map(newRow), { onConflict: IDENTITY, ignoreDuplicates: true })
    .select(COLUMNS)
  if (error) throw error
  return (data ?? []) as LibraryRow[]
}

/**
 * Saves items as a merge in ONE statement (`insert ... on conflict do update` on the identity columns, no
 * ignoreDuplicates): a new item is inserted, an existing one gets the sent columns, its `id` kept so prompt refs
 * keep working. The caller never sends a null description or argument_hint for an item that has one (`classify`). Atomic;
 * resolves with every row written. `user_id` is the DB default.
 */
export async function saveItems(drafts: readonly LibraryItemDraft[]): Promise<LibraryRow[]> {
  if (drafts.length === 0) return []
  const { data, error } = await supabase.from('library_items').upsert(drafts.map(newRow), { onConflict: IDENTITY }).select(COLUMNS)
  if (error) throw error
  return (data ?? []) as LibraryRow[]
}

export type RemoveItemsResult = DeleteManyResult

/** Deletes Library rows by id in chunks (see `deleteInChunks`). RLS scopes the table to the owner; no transaction. */
export function removeItems(ids: string[]): Promise<RemoveItemsResult> {
  return deleteInChunks(
    ids,
    (chunk) => supabase.from('library_items').delete().in('id', chunk).select('id'),
    (missing) => supabase.from('library_items').select('id').in('id', missing),
  )
}
