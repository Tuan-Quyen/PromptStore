import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'

type Reply = { data?: unknown; error?: unknown }
type Query = { table: string; calls: { method: string; args: unknown[] }[] }

// A chainable fake of the supabase query builder: every method records itself and returns the builder,
// awaiting it (or maybeSingle/single) yields the next queued reply. Never talks to a real project.
const fake = vi.hoisted(() => ({ queries: [] as Query[], replies: [] as Reply[] }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const query: Query = { table, calls: [] }
      fake.queries.push(query)
      const reply = fake.replies.shift() ?? { data: null, error: null }
      const builder: unknown = new Proxy(
        {},
        {
          get: (_target, method: string) => {
            if (method === 'then') return (resolve: (v: Reply) => unknown) => resolve({ data: null, error: null, ...reply })
            return (...args: unknown[]) => {
              query.calls.push({ method, args })
              return builder
            }
          },
        },
      )
      return builder
    },
  },
}))

import {
  appendMessage,
  createSession,
  deleteSession,
  getSession,
  HISTORY_LIMIT,
  listSessions,
  setStatus,
} from '../../api'

const id = crypto.randomUUID()
const reply = (r: Reply) => fake.replies.push(r)
const call = (q: Query, method: string) => q.calls.find((c) => c.method === method)?.args
const dbError = { code: '42501', message: 'rls' }

const userMsg = (step: Message['step'], payload: Message['payload'], at = 't1'): Message => ({
  role: 'user',
  step,
  payload,
  at,
})
const FILES = [{ path: 'prompt.md', content: 'Review this.' }]
const generated = { name: 'reviewer', summary: 's', files: FILES }
const assistantGenerate = (at = 't2'): Message => ({ role: 'assistant', step: 'generate', payload: generated, at })
const refineMsg = (message: string, at: string): Message => userMsg('refine', { message, files: FILES }, at)
/** A pre-GNOCL clarify reply: any payload, only ever read back. */
const assistantClarify = (at = 't2'): Message => ({ role: 'assistant', step: 'clarify', payload: { summary: 's', assumptions: [], questions: [] }, at })

beforeEach(() => {
  fake.queries.length = 0
  fake.replies.length = 0
})

describe('createSession', () => {
  it('inserts the intent and an empty library_items (the Library is sent live per turn; user_id comes from the DB) and returns the row', async () => {
    const row = { id, intent: 'x', library_items: [], status: 'generating', messages: [], claude_session_id: null }
    reply({ data: row })
    await expect(createSession({ intent: 'x' })).resolves.toEqual(row)
    const q = fake.queries[0]
    expect(q.table).toBe('generator_sessions')
    expect(call(q, 'insert')).toEqual([{ intent: 'x', library_items: [], status: 'generating' }])
    expect(call(q, 'select')).toEqual([expect.not.stringContaining('output_type')])
    expect(call(q, 'single')).toBeDefined()
  })

  it('inserts the new session with status generating, not clarifying (GNOCL)', async () => {
    reply({ data: { id, intent: 'x', library_items: [], status: 'generating', messages: [], claude_session_id: null } })
    await createSession({ intent: 'x' })
    expect(call(fake.queries[0], 'insert')).toEqual([{ intent: 'x', library_items: [], status: 'generating' }])
  })

  it('throws the Postgrest error', async () => {
    reply({ error: dbError })
    await expect(createSession({ intent: 'x' })).rejects.toBe(dbError)
  })
})

describe('getSession', () => {
  it('uses maybeSingle and returns null for no row (PROM-AC64)', async () => {
    reply({ data: null })
    await expect(getSession(id)).resolves.toBeNull()
    const q = fake.queries[0]
    expect(call(q, 'maybeSingle')).toBeDefined()
    expect(call(q, 'eq')).toEqual(['id', id])
  })

  it('returns the row; messages that are not an array become []', async () => {
    reply({ data: { id, intent: 'x', messages: 'oops' } })
    await expect(getSession(id)).resolves.toMatchObject({ id, messages: [] })
  })

  it('returns the stored library items; an invalid snapshot becomes [] so the session still opens', async () => {
    const items = [{ type: 'skill', plugin: '', name: 'review', description: null }]
    reply({ data: { id, intent: 'x', library_items: items, messages: [] } })
    await expect(getSession(id)).resolves.toMatchObject({ library_items: items })
    reply({ data: { id, intent: 'x', library_items: [{ type: 'plugin', name: 'p' }], messages: [] } })
    await expect(getSession(id)).resolves.toMatchObject({ library_items: [] })
    reply({ data: { id, intent: 'x', library_items: null, messages: [] } })
    await expect(getSession(id)).resolves.toMatchObject({ library_items: [] })
    expect(call(fake.queries[0], 'select')).toEqual([expect.stringContaining('library_items')])
  })

  it('returns null for a non-uuid id without a request', async () => {
    await expect(getSession('not-a-uuid')).resolves.toBeNull()
    expect(fake.queries).toHaveLength(0)
  })

  it('throws a request error', async () => {
    reply({ error: dbError })
    await expect(getSession(id)).rejects.toBe(dbError)
  })
})

describe('appendMessage', () => {
  it('appends to the stored array and writes the whole array with the patch in one update', async () => {
    const first = userMsg('generate', {})
    const second = assistantGenerate()
    reply({ data: { messages: [first] } })
    const written = await appendMessage(id, second, { status: 'ready', claude_session_id: 'abc' })
    expect(written).toEqual([first, second])
    const [read, write] = fake.queries
    expect(read.table).toBe('generator_sessions')
    expect(call(read, 'maybeSingle')).toBeDefined()
    expect(call(write, 'update')).toEqual([{ messages: [first, second], status: 'ready', claude_session_id: 'abc' }])
    expect(call(write, 'eq')).toEqual(['id', id])
  })

  it('appends to an empty or non-array messages value', async () => {
    reply({ data: { messages: null } })
    const msg = userMsg('generate', {})
    await expect(appendMessage(id, msg)).resolves.toEqual([msg])
    expect(call(fake.queries[1], 'update')).toEqual([{ messages: [msg] }])
  })

  it('replaces a trailing user message with a new user message (a retried turn, D3)', async () => {
    const first = userMsg('generate', {})
    const answered = assistantGenerate()
    reply({ data: { messages: [first, answered, refineMsg('old', 't3')] } })
    const fresh = refineMsg('new', 't4')
    await expect(appendMessage(id, fresh, { status: 'generating' })).resolves.toEqual([first, answered, fresh])
  })

  it('appends an assistant message after a trailing user message (does not replace it)', async () => {
    const first = userMsg('generate', {})
    reply({ data: { messages: [first] } })
    const reply1 = assistantGenerate()
    await expect(appendMessage(id, reply1)).resolves.toEqual([first, reply1])
  })

  it('drops everything after the first invalid stored message before appending', async () => {
    const first = userMsg('generate', {})
    const answered = assistantGenerate()
    reply({ data: { messages: [first, answered, { junk: true }, refineMsg('x', 't8')] } })
    const next = refineMsg('next', 't9')
    await expect(appendMessage(id, next)).resolves.toEqual([first, answered, next])
  })

  it('keeps the clarify messages of a session saved before GNOCL', async () => {
    const legacy = [userMsg('clarify', {}), assistantClarify()]
    reply({ data: { messages: legacy } })
    const next = userMsg('generate', {}, 't9')
    await expect(appendMessage(id, next)).resolves.toEqual([...legacy, next])
  })

  it('throws when the session is gone and writes nothing', async () => {
    reply({ data: null })
    await expect(appendMessage(id, userMsg('generate', {}))).rejects.toThrow('Session not found')
    expect(fake.queries).toHaveLength(1)
  })

  it('throws the read error and the write error', async () => {
    reply({ error: dbError })
    await expect(appendMessage(id, userMsg('generate', {}))).rejects.toBe(dbError)
    reply({ data: { messages: [] } })
    reply({ error: dbError })
    await expect(appendMessage(id, userMsg('generate', {}))).rejects.toBe(dbError)
  })
})

describe('setStatus', () => {
  it('updates only the status of the row', async () => {
    await setStatus(id, 'canceled')
    const q = fake.queries[0]
    expect(call(q, 'update')).toEqual([{ status: 'canceled' }])
    expect(call(q, 'eq')).toEqual(['id', id])
  })

  it('throws a request error', async () => {
    reply({ error: dbError })
    await expect(setStatus(id, 'error')).rejects.toBe(dbError)
  })
})

describe('listSessions (PROM-AC60)', () => {
  it('selects the listed columns, newest first, limit 100', async () => {
    const rows = [{ id, intent: 'x', status: 'ready', updated_at: 't' }]
    reply({ data: rows })
    await expect(listSessions()).resolves.toEqual(rows)
    const q = fake.queries[0]
    expect(q.table).toBe('generator_sessions')
    expect(call(q, 'select')).toEqual(['id, intent, status, updated_at'])
    expect(call(q, 'order')).toEqual(['updated_at', { ascending: false }])
    expect(call(q, 'limit')).toEqual([100])
    expect(HISTORY_LIMIT).toBe(100)
  })

  it('returns [] for no data and throws a request error', async () => {
    reply({ data: null })
    await expect(listSessions()).resolves.toEqual([])
    reply({ error: dbError })
    await expect(listSessions()).rejects.toBe(dbError)
  })
})

describe('deleteSession (PROM-E22)', () => {
  it('deletes by id without .single(), so 0 rows deleted resolves', async () => {
    await expect(deleteSession(id)).resolves.toBeUndefined()
    const q = fake.queries[0]
    expect(call(q, 'delete')).toEqual([])
    expect(call(q, 'eq')).toEqual(['id', id])
    expect(call(q, 'single')).toBeUndefined()
    expect(call(q, 'maybeSingle')).toBeUndefined()
  })

  it('throws a request error (the row stays, PROM-AC63)', async () => {
    reply({ error: dbError })
    await expect(deleteSession(id)).rejects.toBe(dbError)
  })
})
