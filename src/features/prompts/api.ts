import type { PromptRef } from '@shared/library'
import { DELETE_CHUNK, deleteInChunks, type DeleteManyResult } from '@/lib/chunkedDelete'
import { supabase } from '@/lib/supabase'
import type { PromptFilters } from './keys'
import { pageCount, pageRange } from '@/lib/pagination'
import { toIlike } from '@/lib/searchPattern'
import { applyTagEdit, type TagEdit } from './bulkTags'
import { tagCounts } from './tags'
import type { VariableMeta } from './template/variableMeta'

/** What a list card needs. `refs` is the Library reference list (LIB-AC16); the card counts the missing ones (LIB-AC17). */
export type PromptListItem = {
  id: string
  title: string
  description: string
  content: string
  refs: PromptRef[]
  /** Raw `variables` jsonb (Hint and Example per name, PTE-AC18). Read only through `readVariableMeta`: the DB checks just that it is an object (PTE-E9). */
  variables?: unknown
  is_template: boolean
  is_favorite: boolean
  category_id: string | null
  /** Normalized tags in the order the user gave them (UIMF, ADR-0021); `{}` in the DB reads as `[]`. */
  tags: string[]
  /** The Generator session this prompt was saved from and is still linked to (GLINK); null when unlinked (From Generator facet). */
  source_session_id?: string | null
  updated_at: string
}

const LIST_COLUMNS = 'id, title, description, content, refs, variables, is_template, is_favorite, category_id, tags, source_session_id, updated_at'

/** Everything the list query depends on, page included. */
export type PromptPageArgs = PromptFilters & { tags: string[]; page: number }

/** One page of the list: `total` counts the whole view (all filters), `page` is the page served (may differ from the one asked, see `listPage`). */
export type PromptPage = { rows: PromptListItem[]; total: number; page: number }

/**
 * Postgres array literal for `.contains('tags', ...)`: `{"a","b"}`. Every tag is double-quoted with `\` and `"` escaped,
 * because tags may hold spaces, quotes, braces or backslashes (`checkTag` bans only commas and control characters).
 * A string is sent as is (`cs.<literal>`) by supabase-js; an array would be joined with commas, unquoted.
 */
export function tagsLiteral(tags: readonly string[]): string {
  return `{${tags.map((t) => `"${t.replace(/[\\"]/g, (c) => `\\${c}`)}"`).join(',')}}`
}

/** Favorites / category / `q` filters of a view, as the list shows them. `q` matches title or content, case-insensitive, as literal text (PROM-AC17, E9) through the generated `search_text` column. */
function filtered<Q>(query: Q, filters: Partial<PromptFilters>): Q {
  // Typed by what it uses only: the full PostgREST builder type is too deep for TypeScript to pass through a generic constraint.
  type Chain = { eq: (c: string, v: unknown) => Chain; ilike: (c: string, p: string) => Chain }
  let next = query as unknown as Chain
  if (filters.favorites) next = next.eq('is_favorite', true)
  if (filters.categoryId) next = next.eq('category_id', filters.categoryId)
  const q = filters.q?.trim()
  if (q) next = next.ilike('search_text', toIlike(q))
  return next as unknown as Q
}

/** PostgREST answers a `range` that starts past the last row with 416 / PGRST103 (or, as `unverified` here, 200 with no rows). */
const RANGE_NOT_SATISFIABLE = 'PGRST103'

async function selectPage(args: PromptPageArgs, page: number) {
  let query = filtered(supabase.from('prompts').select(LIST_COLUMNS, { count: 'exact' }), args)
  if (args.tags.length) query = query.contains('tags', tagsLiteral(args.tags))
  const { from, to } = pageRange(page)
  return query
    .order('is_favorite', { ascending: false })
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)
}

/**
 * One page of prompts (PAGE_SIZE rows, starred first, then newest edit, `id` last so pages never repeat or skip a row)
 * and the exact count of the view. Past the last page it serves the last one and says so in `page`; an empty view gives page 1.
 */
export async function listPage(args: PromptPageArgs): Promise<PromptPage> {
  const first = await selectPage(args, args.page)
  const past = first.error ? first.error.code === RANGE_NOT_SATISFIABLE : !first.data?.length && args.page > 1
  if (first.error && !past) throw first.error
  if (!past) return { rows: (first.data ?? []) as PromptListItem[], total: first.count ?? 0, page: args.page }
  let head = filtered(supabase.from('prompts').select('id', { count: 'exact', head: true }), args)
  if (args.tags.length) head = head.contains('tags', tagsLiteral(args.tags))
  const counted = await head
  if (counted.error) throw counted.error
  const total = counted.count ?? 0
  if (total === 0) return { rows: [], total: 0, page: 1 }
  const page = pageCount(total)
  const last = await selectPage(args, page)
  if (last.error) throw last.error
  return { rows: (last.data ?? []) as PromptListItem[], total: last.count ?? total, page }
}

/** Tags of every prompt in the view (favorites / category / `q`, no tag filter, no page): the chip counts describe the whole view. `null` reads as `[]`. */
export async function listViewTags(filters: PromptFilters): Promise<{ tags: string[] }[]> {
  const { data, error } = await filtered(supabase.from('prompts').select('tags'), filters)
  if (error) throw error
  return ((data ?? []) as { tags: string[] | null }[]).map((row) => ({ tags: row.tags ?? [] }))
}

/** Every tag of the owner's prompts with how many prompts carry it (suggestions in the tag field). One select of the column; counted here. */
export async function listTags(): Promise<{ tag: string; count: number }[]> {
  const { data, error } = await supabase.from('prompts').select('tags')
  if (error) throw error
  return tagCounts(((data ?? []) as { tags: string[] | null }[]).map((row) => ({ tags: row.tags ?? [] })))
}

/**
 * Sends only `is_favorite`, so the DB keeps `updated_at` (PROM-AC16). Zero rows updated (the prompt is gone or
 * hidden) is a failure, otherwise the star would stay on for a prompt that cannot be starred.
 */
export async function setFavorite(id: string, value: boolean): Promise<void> {
  const { data, error } = await supabase.from('prompts').update({ is_favorite: value }).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Prompt not found')
}

/** A stored prompt with everything the editor needs. */
export type PromptRow = PromptListItem & {
  created_at: string
}

const ROW_COLUMNS = `${LIST_COLUMNS}, created_at`

/** The prompt an edit or save addressed is gone (deleted in another tab, or hidden by RLS). */
export class PromptNotFoundError extends Error {
  constructor() {
    super('Prompt not found')
    this.name = 'PromptNotFoundError'
  }
}

/** One prompt for the editor; `null` = it does not exist (PROM-AC12 not-found state). The caller checks the id is a UUID first. */
export async function get(id: string): Promise<PromptRow | null> {
  const { data, error } = await supabase.from('prompts').select(ROW_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return (data as PromptRow | null) ?? null
}

/** Editable columns of a new prompt (`user_id`, ids and timestamps come from the DB, PROM-AC9). */
export type PromptInput = {
  title: string
  description: string
  category_id: string | null
  is_template: boolean
  content: string
  /** Library references stored with the text (LIB-AC16). Omitted = the DB default `[]`. */
  refs?: PromptRef[]
  /** Hint and Example per name still in the text. Omitted = the DB default `{}` (PTE-E12). */
  variables?: Record<string, VariableMeta>
  /** Normalized tags (`tags.ts`). Omitted = the DB default `{}`. */
  tags?: string[]
  /** The generator session this prompt was saved from (GLINK); one prompt per session, same user (DB: 23505 / 23503). */
  source_session_id?: string
}

/** The prompt linked to a generator session; `null` = none (never saved, deleted, or unlinked). */
export async function getBySourceSession(sessionId: string): Promise<PromptRow | null> {
  const { data, error } = await supabase.from('prompts').select(ROW_COLUMNS).eq('source_session_id', sessionId).maybeSingle()
  if (error) throw error
  return (data as PromptRow | null) ?? null
}

/** Cuts the session link. Zero rows is fine: a prompt that is gone is the state the caller wanted. */
export async function unlinkSession(promptId: string): Promise<void> {
  const { error } = await supabase.from('prompts').update({ source_session_id: null }).eq('id', promptId)
  if (error) throw error
}

export async function create(input: PromptInput): Promise<PromptRow> {
  const { data, error } = await supabase.from('prompts').insert(input).select(ROW_COLUMNS).single()
  if (error) throw error
  return data as PromptRow
}

/**
 * Saves the patch from `toUpdatePatch`; the DB bumps `updated_at` (PROM-AC11). Zero rows touched means the prompt
 * is gone, which must not look like a save (PROM-E8: otherwise last write wins).
 */
export async function update(id: string, patch: Record<string, unknown>, sourceSessionId?: string): Promise<PromptRow> {
  let query = supabase.from('prompts').update(patch).eq('id', id)
  // GLINK: from a generator session, only a prompt still linked to it may be written (a stale tab must not overwrite an unlinked one).
  if (sourceSessionId) query = query.eq('source_session_id', sourceSessionId)
  const { data, error } = await query.select(ROW_COLUMNS).maybeSingle()
  if (error) throw error
  if (!data) throw new PromptNotFoundError()
  return data as PromptRow
}

/** Zero rows deleted means it is already gone, which is the state the caller wanted (PROM-AC12). */
export async function remove(id: string): Promise<void> {
  const { error } = await supabase.from('prompts').delete().eq('id', id)
  if (error) throw error
}

export type RemoveManyResult = DeleteManyResult

/** Deletes prompts in chunks (see `deleteInChunks`); an id the DB did not return is `failed` only if it still exists (RLS kept it). */
export function removeMany(ids: string[]): Promise<RemoveManyResult> {
  return deleteInChunks(
    ids,
    (chunk) => supabase.from('prompts').delete().in('id', chunk).select('id'),
    (missing) => supabase.from('prompts').select('id').in('id', missing),
  )
}

/** Per-prompt outcome of a bulk tag edit. `updated` carries the tags as written, for the cache patch. */
export type EditTagsResult = { updated: { id: string; tags: string[] }[]; unchanged: string[]; overLimit: string[]; failed: string[] }

/**
 * Adds and removes tags on many prompts (PTAG). Not atomic: reads `id, tags` fresh (chunks of `DELETE_CHUNK`), then
 * writes only `tags` per prompt that changes, so `updated_at` and the list order stay (ADR-0021). A prompt that would
 * pass the tag limit is skipped whole. A read or write error, or a prompt that is gone, is `failed`; never throws.
 */
export async function editTagsMany(ids: string[], edit: TagEdit): Promise<EditTagsResult> {
  const result: EditTagsResult = { updated: [], unchanged: [], overLimit: [], failed: [] }
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_CHUNK)
    const read = await supabase.from('prompts').select('id, tags').in('id', chunk).then(
      (r) => r,
      () => ({ data: null, error: true }),
    )
    if (read.error) {
      result.failed.push(...chunk)
      continue
    }
    const current = new Map(((read.data ?? []) as { id: string; tags: string[] | null }[]).map((r) => [r.id, r.tags ?? []]))
    for (const id of chunk) {
      const rowTags = current.get(id)
      if (!rowTags) {
        result.failed.push(id)
        continue
      }
      const next = applyTagEdit(rowTags, edit)
      if (next.overLimit) result.overLimit.push(id)
      else if (!next.changed) result.unchanged.push(id)
      else {
        const write = await supabase.from('prompts').update({ tags: next.tags }).eq('id', id).select('id, tags').maybeSingle().then(
          (r) => r,
          () => ({ data: null, error: true }),
        )
        if (write.error || !write.data) result.failed.push(id)
        else result.updated.push({ id, tags: (write.data as { tags: string[] | null }).tags ?? next.tags })
      }
    }
  }
  return result
}
