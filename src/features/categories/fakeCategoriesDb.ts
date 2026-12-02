import { fakeSupabase } from '@/features/auth/fakeSupabase'

// In-memory stand-in for the Supabase categories/prompts tables, patched at the `supabase.from` / `supabase.rpc`
// boundary (the `fakeSupabase` double). It models the DB rules of ADR-0005 the UI relies on: unique
// lower(btrim(name)), the protected system row (P0001), reassign-to-Other on delete, and the idempotent seed RPC.

export type Row = { id: string; name: string; is_system: boolean }
export type PromptRow = { id: string; category_id: string | null }
export type FakeError = { code: string; message: string; details: string; hint: string }

export type FailKey = 'rpc' | 'list' | 'insert' | 'update' | 'delete' | 'count'

export const DEFAULT_NAMES = ['Engineer', 'Research', 'Marketing', 'Video', 'Writing'] as const

export const pgError = (code: string, message: string): FakeError => ({ code, message, details: '', hint: '' })
export const duplicateError = pgError('23505', 'duplicate key value violates unique constraint "categories_user_name_key"')
export const protectedError = pgError('P0001', 'system_category_protected')
export const networkError = { code: '', message: 'TypeError: Failed to fetch', details: '', hint: '' }

const fold = (name: string) => name.trim().toLowerCase()

export function createFakeCategoriesDb() {
  let nextId = 1
  const newId = () => `c${nextId++}`
  const failures = new Map<FailKey, FakeError[]>()
  const holds = new Map<FailKey, Promise<void>>()

  const db = {
    categories: [] as Row[],
    prompts: [] as PromptRow[],
    /** Ordered log of what the UI asked for, e.g. `rpc`, `list`, `insert:Design`. */
    calls: [] as string[],

    /** Makes the next `times` calls of `key` fail with `error`. */
    fail(key: FailKey, error: FakeError = networkError, times = 1) {
      failures.set(key, Array.from({ length: times }, () => error))
    },
    /** Parks the next call of `key` until the returned function is called. */
    hold(key: FailKey): () => void {
      let release!: () => void
      holds.set(
        key,
        new Promise<void>((resolve) => {
          release = resolve
        }),
      )
      return release
    },
    add(name: string, opts: { is_system?: boolean } = {}): Row {
      const row = { id: newId(), name, is_system: opts.is_system ?? false }
      db.categories.push(row)
      return row
    },
    addPrompts(categoryId: string | null, n: number) {
      for (let i = 0; i < n; i++) db.prompts.push({ id: `p${db.prompts.length + 1}`, category_id: categoryId })
    },
    names: () => db.categories.map((c) => c.name),
    system: () => db.categories.find((c) => c.is_system),
    install() {
      fakeSupabase.rpc.mockImplementation(() => run('rpc', 'rpc', () => seed()))
      fakeSupabase.from.mockImplementation((table: string) => new Query(table))
    },
  }

  function maybeFail(key: FailKey): FakeError | undefined {
    const queue = failures.get(key)
    return queue?.shift()
  }

  async function run<T>(key: FailKey, log: string, action: () => { data?: T; error?: FakeError; count?: number }) {
    db.calls.push(log)
    const hold = holds.get(key)
    if (hold) {
      holds.delete(key)
      await hold
    }
    const error = maybeFail(key)
    if (error) return { data: null, error, count: null }
    const result = action()
    return { data: null, error: null, count: null, ...result }
  }

  function seed() {
    if (db.categories.length === 0) {
      for (const name of DEFAULT_NAMES) db.add(name)
      db.add('Other', { is_system: true })
    }
    return {}
  }

  function insertRow(name: string) {
    if (fold(name).length < 1 || name.trim().length > 40) return { error: pgError('23514', 'check constraint') }
    if (db.categories.some((c) => fold(c.name) === fold(name))) return { error: duplicateError }
    return { data: db.add(name) }
  }

  function updateRow(id: string, name: string) {
    const row = db.categories.find((c) => c.id === id)
    if (!row) return { error: pgError('PGRST116', 'JSON object requested, multiple (or no) rows returned') }
    if (row.is_system) return { error: protectedError }
    if (db.categories.some((c) => c.id !== id && fold(c.name) === fold(name))) return { error: duplicateError }
    row.name = name
    return { data: { ...row } }
  }

  function deleteRow(id: string) {
    const row = db.categories.find((c) => c.id === id)
    if (!row) return {}
    if (row.is_system) return { error: protectedError }
    const other = db.system()
    for (const p of db.prompts) if (p.category_id === id) p.category_id = other?.id ?? null
    db.categories = db.categories.filter((c) => c.id !== id)
    return {}
  }

  /** Just enough of the PostgREST builder: chainable, awaitable, `.single()` unwraps one row. */
  class Query implements PromiseLike<unknown> {
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    private payload: { name?: string } = {}
    private eqs: Record<string, string> = {}

    constructor(private table: string) {}

    select() {
      return this
    }
    insert(payload: { name: string }) {
      this.op = 'insert'
      this.payload = payload
      return this
    }
    update(payload: { name: string }) {
      this.op = 'update'
      this.payload = payload
      return this
    }
    delete() {
      this.op = 'delete'
      return this
    }
    eq(column: string, value: string) {
      this.eqs[column] = value
      return this
    }
    /** insert/update already resolve to one row, not an array. */
    single() {
      return this
    }

    private exec() {
      const name = this.payload.name ?? ''
      if (this.table === 'prompts') {
        const id = this.eqs.category_id
        return run('count', `count:${id}`, () => ({ count: db.prompts.filter((p) => p.category_id === id).length }))
      }
      switch (this.op) {
        case 'insert':
          return run('insert', `insert:${name}`, () => insertRow(name))
        case 'update':
          return run('update', `update:${this.eqs.id}:${name}`, () => updateRow(this.eqs.id, name))
        case 'delete':
          return run('delete', `delete:${this.eqs.id}`, () => deleteRow(this.eqs.id))
        default:
          return run('list', 'list', () => ({ data: db.categories.map((c) => ({ ...c })) }))
      }
    }

    then<R1 = unknown, R2 = never>(
      onfulfilled?: ((value: unknown) => R1 | PromiseLike<R1>) | null,
      onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
    ) {
      return this.exec().then(onfulfilled, onrejected)
    }
  }

  return db
}

export type FakeCategoriesDb = ReturnType<typeof createFakeCategoriesDb>
