import type { Message } from '@shared/generator'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import type { GeneratorSession, SessionStatus } from '../../api'

// In-memory stand-in for `public.generator_sessions`, patched at the `supabase.from` boundary (the `fakeSupabase`
// double), in the style of `fakePromptsDb`. Other tables go to whatever `from` implementation was installed before
// (the prompts and categories fake), so the app shell and the save dialog keep working in the same test.
// It models what the generator api relies on: DB defaults (`messages` = [], uuid ids; `status` comes from the insert),
// `insert ... select ... single`, `select ... eq(id) maybeSingle`, `update ... eq(id)` returning no row.

export type FakeSessionRow = GeneratorSession

type DbError = { code: string; message: string; details: string; hint: string }
const networkError: DbError = { code: '', message: 'TypeError: Failed to fetch', details: '', hint: '' }

export function createFakeSessionsDb() {
  const failNext: Array<'get' | 'update'> = []
  const db = {
    rows: [] as FakeSessionRow[],
    /** What the UI asked for, in call order: `insert`, `get:<id>`, `update:<id>:<columns>`. */
    calls: [] as string[],

    add(overrides: Partial<FakeSessionRow> = {}): FakeSessionRow {
      const now = '2026-12-01T10:00:00+00:00'
      const row: FakeSessionRow = {
        id: crypto.randomUUID(),
        intent: 'A reviewer for pull requests',
        library_items: [],
        status: 'generating' as SessionStatus,
        messages: [],
        claude_session_id: null,
        created_at: now,
        updated_at: now,
        ...overrides,
      }
      db.rows.push(row)
      return row
    },
    row: (id: string) => db.rows.find((r) => r.id === id),
    /** The stored messages of a row, typed. */
    messages: (id: string) => (db.row(id)?.messages ?? []) as Message[],
    /** Makes the next `get` (or `update`) call fail with a network error. */
    fail: (key: 'get' | 'update') => void failNext.push(key),
    install() {
      const previous = fakeSupabase.from.getMockImplementation()
      fakeSupabase.from.mockImplementation((table: string) =>
        table === 'generator_sessions' ? new SessionQuery() : previous?.(table),
      )
    },
  }

  class SessionQuery implements PromiseLike<unknown> {
    private op: 'select' | 'insert' | 'update' = 'select'
    private payload: Record<string, unknown> = {}
    private id: unknown

    select() {
      return this
    }
    insert(payload: Record<string, unknown>) {
      this.op = 'insert'
      this.payload = payload
      return this
    }
    update(payload: Record<string, unknown>) {
      this.op = 'update'
      this.payload = payload
      return this
    }
    eq(column: string, value: unknown) {
      if (column !== 'id') throw new Error(`fake: eq on ${column}`)
      this.id = value
      return this
    }
    single() {
      return this
    }
    maybeSingle() {
      return this
    }

    private exec(): { data: unknown; error: DbError | null } {
      if (this.op === 'insert') {
        db.calls.push('insert')
        return { data: structuredClone(db.add(this.payload as Partial<FakeSessionRow>)), error: null }
      }
      if (this.op === 'update') {
        db.calls.push(`update:${this.id}:${Object.keys(this.payload).join(',')}`)
        if (failNext[0] === 'update') {
          failNext.shift()
          return { data: null, error: networkError }
        }
        const row = db.row(this.id as string)
        if (row) Object.assign(row, structuredClone(this.payload), { updated_at: new Date().toISOString() })
        return { data: null, error: null }
      }
      db.calls.push(`get:${this.id}`)
      if (failNext[0] === 'get') {
        failNext.shift()
        return { data: null, error: networkError }
      }
      const row = db.row(this.id as string)
      return { data: row ? structuredClone(row) : null, error: null }
    }

    then<R1 = unknown, R2 = never>(
      onfulfilled?: ((value: unknown) => R1 | PromiseLike<R1>) | null,
      onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
    ) {
      return Promise.resolve()
        .then(() => this.exec())
        .then(onfulfilled, onrejected)
    }
  }

  return db
}

export type FakeSessionsDb = ReturnType<typeof createFakeSessionsDb>
