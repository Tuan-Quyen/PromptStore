import { supabase } from '@/lib/supabase'

export type Category = { id: string; name: string; is_system: boolean }

const COLUMNS = 'id, name, is_system'

/**
 * Calls RPC `ensure_default_categories` (PROM-AC19): idempotent, creates the 6 defaults only for a user with
 * no category. Called once per session after the admin gate (see `useSeedCategories`).
 */
export async function ensureDefaults(): Promise<void> {
  const { error } = await supabase.rpc('ensure_default_categories')
  if (error) throw error
}

/** Unsorted; the sidebar order (A-Z, Other last) is `sortCategories` (PROM-D21). */
export async function list(): Promise<Category[]> {
  const { data, error } = await supabase.from('categories').select(COLUMNS)
  if (error) throw error
  return (data ?? []) as Category[]
}

/** `name` must already be trimmed and validated by the caller (M1 dba F5: the DB keeps names as given). */
export async function create(name: string): Promise<Category> {
  const { data, error } = await supabase.from('categories').insert({ name }).select(COLUMNS).single()
  if (error) throw error
  return data as Category
}

export async function rename(id: string, name: string): Promise<Category> {
  const { data, error } = await supabase.from('categories').update({ name }).eq('id', id).select(COLUMNS).single()
  if (error) throw error
  return data as Category
}

/** The DB moves the category's prompts to "Other" and refuses the system row (ADR-0005, PROM-AC22, AC22a). */
export async function remove(id: string): Promise<void> {
  const { error } = await supabase.from('categories').delete().eq('id', id)
  if (error) throw error
}

/** Prompts currently in the category; the delete dialog states it before confirming (PROM-AC22). */
export async function promptCount(id: string): Promise<number> {
  const { count, error } = await supabase
    .from('prompts')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', id)
  if (error) throw error
  return count ?? 0
}
