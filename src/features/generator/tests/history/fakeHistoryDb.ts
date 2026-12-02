import { fakeSupabase } from '@/features/auth/fakeSupabase'
import type { GeneratorSession } from '../../api'

// In-memory `public.generator_sessions`, patched at the `supabase.from` boundary (the `fakeSupabase` double).
// Models what the history page and the session page rely on: `select ... order(updated_at desc) limit`,
// `select ... eq(id) maybeSingle`, and `delete ... eq(id)`, where deleting zero rows is not an error.

type DbError = { code: string; message: string; details: string; hint: string }
const networkError: DbError = { code: '', message: 'TypeError: Failed to fetch', details: '', hint: '' }

export function createFakeHistoryDb() {
  const failNext: Array<'list' | 'delete'> = []
  /** While set, `delete` waits for it before it runs (a slow request). */
  let deleteGate: Promise<void> | null = null
  const db = {
    rows: [] as GeneratorSession[],
    /** What the UI asked for, in call order: `list:<limit>`, `get:<id>`, `delete:<id>`. */
    calls: [] as string[],
    add(overrides: Partial<GeneratorSession> = {}): GeneratorSession {
      const row: GeneratorSession = {
        id: crypto.randomUUID(),
        intent: 'A reviewer for pull requests',
        library_items: [],
        status: 'clarifying',
        messages: [],
        claude_session_id: null,
        created_at: '2026-12-01T10:00:00+00:00',
        updated_at: '2026-12-01T10:00:00+00:00',
        ...overrides,
      }
      db.rows.push(row)
      return row
    },
    /** Makes the next list (or delete) call fail with a network error. */
    fail: (key: 'list' | 'delete') => void failNext.push(key),
    /** Holds every delete until the returned function is called. */
    holdDeletes() {
      let release: () => void = () => {}
      deleteGate = new Promise<void>((resolve) => (release = resolve))
      return () => {
        deleteGate = null
        release()
      }
    },
    install() {
      const previous = fakeSupabase.from.getMockImplementation()
      fakeSupabase.from.mockImplementation((table: string) =>
        table === 'generator_sessions' ? new Query() : previous?.(table),
      )
    },
  }

  class Query implements PromiseLike<unknown> {
    private op: 'select' | 'delete' = 'select'
    private id: unknown
    private limitTo: number | null = null
    private single = false

    select() {
      return this
    }
    delete() {
      this.op = 'delete'
      return this
    }
    order() {
      return this
    }
    limit(n: number) {
      this.limitTo = n
      return this
    }
    eq(column: string, value: unknown) {
      if (column !== 'id') throw new Error(`fake: eq on ${column}`)
      this.id = value
      return this
    }
    maybeSingle() {
      this.single = true
      return this
    }

    private exec(): { data: unknown; error: DbError | null } {
      if (this.op === 'delete') {
        db.calls.push(`delete:${this.id}`)
        if (failNext[0] === 'delete') {
          failNext.shift()
          return { data: null, error: networkError }
        }
        db.rows = db.rows.filter((r) => r.id !== this.id)
        return { data: null, error: null }
      }
      if (this.single) {
        db.calls.push(`get:${this.id}`)
        const row = db.rows.find((r) => r.id === this.id)
        return { data: row ? structuredClone(row) : null, error: null }
      }
      db.calls.push(`list:${this.limitTo}`)
      if (failNext[0] === 'list') {
        failNext.shift()
        return { data: null, error: networkError }
      }
      const sorted = [...db.rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      return { data: structuredClone(sorted.slice(0, this.limitTo ?? undefined)), error: null }
    }

    then<R1 = unknown, R2 = never>(
      onfulfilled?: ((value: unknown) => R1 | PromiseLike<R1>) | null,
      onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
    ) {
      return Promise.resolve()
        .then(() => (this.op === 'delete' && deleteGate ? deleteGate : undefined))
        .then(() => this.exec())
        .then(onfulfilled, onrejected)
    }
  }

  return db
}

export type FakeHistoryDb = ReturnType<typeof createFakeHistoryDb>
