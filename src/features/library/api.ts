import type { LibraryItemDraft } from '@shared/library'
import { deleteInChunks, type DeleteManyResult } from '@/lib/chunkedDelete'
import { pageCount, pageRange } from '@/lib/pagination'
import { toIlike } from '@/lib/searchPattern'
import { supabase } from '@/lib/supabase'
import type { LibraryPage, LibraryPageArgs, LibraryRow } from './model'

const COLUMNS = 'id, type, plugin, name, description, argument_hint'

/** The identity of a row as the schema defines it (`library_items_identity_key`, supabase/migrations/0002). */
const IDENTITY = 'user_id,marketplace,plugin,type,name'

/** The columns of a draft, field by field: nothing else reaches the table, and `user_id` is the DB default (`auth.uid()`). */
const fields = (d: LibraryItemDraft) => ({
  type: d.type,
  plugin: d.plugin,
  name: d.name,
  description: d.description,
  argument_hint: d.argument_hint ?? null,
})

/** A new row: `marketplace = ''`, so its identity is the `refKey` (type + plugin + name). */
const newRow = (d: LibraryItemDraft) => ({ ...fields(d), marketplace: '' })

/**
 * Every Library row of the signed-in admin. No user filter on purpose: RLS scopes the table, and a client-side
 * `user_id` could only ever narrow it. Rows of any other type (legacy `plugin` rows, `mcp` rows) are skipped. Unsorted;
 * ordering is `buildLibraryView`.
 */
export async function list(): Promise<LibraryRow[]> {
  const { data, error } = await supabase.from('library_items').select(COLUMNS).in('type', ['command', 'skill'])
  if (error) throw error
  return (data ?? []) as LibraryRow[]
}

/**
 * The value of `.or()` that matches `q` in the name or the description, case-insensitive and literal (PROM-E9).
 * The LIKE pattern comes from `toIlike`; each of the two filters carries it as one double-quoted value, so commas,
 * parentheses, dots and colons stay part of the value. Inside the quotes only `\` and `"` are special to PostgREST
 * and get a backslash; this runs after `toIlike`, whose own `\` escapes are doubled here. `*` is already `_` there.
 */
export function orSearch(q: string): string {
  const value = `"${toIlike(q.trim()).replace(/[\\"]/g, (c) => `\\${c}`)}"`
  return `name.ilike.${value},description.ilike.${value}`
}

/** PostgREST answers a `range` past the last row with this code (HTTP 416). */
const RANGE_NOT_SATISFIABLE = 'PGRST103'

type PageFilters = Pick<LibraryPageArgs, 'q' | 'type' | 'plugins'>
const TYPES = ['command', 'skill']

/** One query of the filtered view: a page of rows with the exact count, or (`head`) the count alone. */
function viewQuery({ q, type, plugins }: PageFilters, head: boolean) {
  let query = head
    ? supabase.from('library_items').select('id', { count: 'exact', head: true })
    : supabase.from('library_items').select(COLUMNS, { count: 'exact' })
  query = query.in('type', type === 'all' ? TYPES : [type])
  if (plugins.length) query = query.in('plugin', plugins)
  if (q.trim()) query = query.or(orSearch(q))
  return query
}

/** How many commands the filtered view holds (head count, same filters, `type = command`). */
async function countCommands(filters: PageFilters): Promise<number> {
  const { count, error } = await viewQuery(filters, true).eq('type', 'command')
  if (error) throw error
  return count ?? 0
}

async function fetchPage(filters: PageFilters, page: number) {
  const { from, to } = pageRange(page)
  const { data, count, error } = await viewQuery(filters, false)
    .order('type', { ascending: true })
    .order('name', { ascending: true })
    .order('plugin', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to)
  return { rows: (data ?? []) as LibraryRow[], count, error }
}

/**
 * One page of 20 of the Library list, filters applied by the DB: type, plugin (any of) and search (name OR
 * description, `orSearch`). Order: type (commands first), name, plugin, id; `id` makes pages stable. A page past the
 * end serves the last page, an empty view serves page 1 with nothing; `page` is the page served, so the screen can
 * write it back. `commands` / `skills` are the section totals of the whole view: one extra head count for type
 * `all`, none for a single type. Errors are thrown as is.
 */
export async function listPage({ page, ...filters }: LibraryPageArgs): Promise<LibraryPage> {
  let served = page
  let result = await fetchPage(filters, served)
  const past = result.error?.code === RANGE_NOT_SATISFIABLE || (!result.error && result.rows.length === 0 && page > 1)
  if (past) {
    const { count, error } = await viewQuery(filters, true)
    if (error) throw error
    served = pageCount(count ?? 0)
    if (!count) return { rows: [], total: 0, commands: 0, skills: 0, page: 1 }
    result = await fetchPage(filters, served)
  }
  if (result.error) throw result.error
  const total = result.count ?? result.rows.length
  const commands = filters.type === 'all' ? await countCommands(filters) : filters.type === 'command' ? total : 0
  return { rows: result.rows, total, commands, skills: total - commands, page: served }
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
