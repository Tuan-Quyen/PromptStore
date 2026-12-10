import type { PromptRef } from '@shared/library'
import { deleteInChunks, type DeleteManyResult } from '@/lib/chunkedDelete'
import { supabase } from '@/lib/supabase'
import type { PromptFilters } from './keys'
import { toIlike } from './searchPattern'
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
  updated_at: string
}

const LIST_COLUMNS = 'id, title, description, content, refs, variables, is_template, is_favorite, category_id, updated_at'

/**
 * Prompts for the list, starred first then newest edit (PROM-AC16). `q` matches title or content,
 * case-insensitive, as literal text (PROM-AC17, E9) through the generated `search_text` column.
 */
export async function list(filters: Partial<PromptFilters> = {}): Promise<PromptListItem[]> {
  let query = supabase.from('prompts').select(LIST_COLUMNS)
  if (filters.favorites) query = query.eq('is_favorite', true)
  if (filters.categoryId) query = query.eq('category_id', filters.categoryId)
  const q = filters.q?.trim()
  if (q) query = query.ilike('search_text', toIlike(q))
  const { data, error } = await query
    .order('is_favorite', { ascending: false })
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as PromptListItem[]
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
