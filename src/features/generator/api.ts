import { z } from 'zod'
import type { Message } from '@shared/generator'
import { LibraryItemInputs, type LibraryItemInput } from '@shared/library'
import { supabase } from '@/lib/supabase'
import { parseMessages, type SessionStatus } from './machine'

export type { SessionStatus }

/**
 * `generator_sessions` row (supabase/migrations/0001_init.sql, 0002_library_catalog.sql). `messages` is raw jsonb: parse
 * before use. `library_items` is empty for new sessions (the Library is sent live per turn); sessions from before may hold picks, which are ignored. The
 * `output_type` column is always `prompt` (LIB-AC26) and is neither read nor written here.
 */
export type GeneratorSession = {
  id: string
  intent: string
  library_items: LibraryItemInput[]
  status: SessionStatus
  messages: unknown[]
  claude_session_id: string | null
  created_at: string
  updated_at: string
}

/** What the history page lists (PROM-AC60). */
export type SessionSummary = Pick<GeneratorSession, 'id' | 'intent' | 'status' | 'updated_at'>

const COLUMNS = 'id, intent, library_items, status, messages, claude_session_id, created_at, updated_at'
const SUMMARY_COLUMNS = 'id, intent, status, updated_at'
export const HISTORY_LIMIT = 100

const uuid = z.uuid()

function asSession(row: unknown): GeneratorSession {
  const session = row as GeneratorSession
  // A stored snapshot that no longer parses is treated as "no items": the session still opens (never throws).
  const items = LibraryItemInputs.safeParse(session.library_items)
  return {
    ...session,
    library_items: items.success ? items.data : [],
    messages: Array.isArray(session.messages) ? session.messages : [],
  }
}

/** Inserts the row with status `generating` (the first turn starts at once); the DB defaults `output_type` to `prompt` and `user_id` to `auth.uid()` (PROM-AC29). */
export async function createSession(input: { intent: string }): Promise<GeneratorSession> {
  const { data, error } = await supabase
    .from('generator_sessions')
    .insert({ intent: input.intent, library_items: [], status: 'generating' satisfies SessionStatus })
    .select(COLUMNS)
    .single()
  if (error) throw error
  return asSession(data)
}

/** `null` when the row does not exist (or the id is not a uuid): the "Session not found" state (PROM-AC64). */
export async function getSession(id: string): Promise<GeneratorSession | null> {
  if (!uuid.safeParse(id).success) return null
  const { data, error } = await supabase.from('generator_sessions').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? asSession(data) : null
}

export type SessionPatch = { status?: SessionStatus; claude_session_id?: string | null }

/**
 * Appends `message` to the stored `messages` and writes the WHOLE array back with `patch` in one update
 * (read in this tab, last write wins, PROM-E8). A user message replaces a trailing user message instead of
 * adding a second one (a retried turn, D3); anything after an invalid message is dropped first, so the
 * stored array stays a valid prefix. Returns the written messages.
 * Read-modify-write: await each call before issuing the next for the same session (two in flight lose one).
 */
export async function appendMessage(id: string, message: Message, patch: SessionPatch = {}): Promise<Message[]> {
  const read = await supabase.from('generator_sessions').select('messages').eq('id', id).maybeSingle()
  if (read.error) throw read.error
  if (!read.data) throw new Error('Session not found')
  const stored = parseMessages((read.data as { messages: unknown }).messages)
  const last = stored[stored.length - 1]
  const base = message.role === 'user' && last?.role === 'user' ? stored.slice(0, -1) : stored
  const messages = [...base, message]
  const { error } = await supabase
    .from('generator_sessions')
    .update({ messages, ...patch })
    .eq('id', id)
  if (error) throw error
  return messages
}

export async function setStatus(id: string, status: SessionStatus): Promise<void> {
  const { error } = await supabase.from('generator_sessions').update({ status }).eq('id', id)
  if (error) throw error
}

/** Newest 100 by `updated_at` (PROM-AC60); no pagination or search. */
export async function listSessions(): Promise<SessionSummary[]> {
  const { data, error } = await supabase
    .from('generator_sessions')
    .select(SUMMARY_COLUMNS)
    .order('updated_at', { ascending: false })
    .limit(HISTORY_LIMIT)
  if (error) throw error
  return (data ?? []) as SessionSummary[]
}

/** Zero rows deleted (already gone in another tab) is success (PROM-E22); saved prompts are unaffected. */
export async function deleteSession(id: string): Promise<void> {
  const { error } = await supabase.from('generator_sessions').delete().eq('id', id)
  if (error) throw error
}
