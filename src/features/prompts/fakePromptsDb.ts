import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakeCategoriesDb, networkError, type FakeError } from '@/features/categories/fakeCategoriesDb'
import type { LibraryRow } from '@/features/library/model'
import type { PromptListItem } from './api'

// In-memory stand-in for `public.prompts`, patched at the `supabase.from('prompts')` boundary (the `fakeSupabase`
// double). Other tables and the RPC go to the categories double, so the list page and the sidebar share one setup.
// It models what the list relies on: `search_text` = lower(title || ' ' || content) matched by ILIKE with the
// default `\` escape, order starred first then `updated_at` desc, `update ... select` returning the touched rows.
// A row without `variables` gets `{}`, as the migration default does (PTE-E12).
// `library_items` (the Library list the editor and cards read for missing references) is a plain row list.

export { networkError }

export type PromptFailKey = 'list' | 'favorite' | 'delete' | 'get' | 'create' | 'save' | 'tags' | 'library'

export type PromptRow = PromptListItem & { created_at: string }

let nextId = 1
let nextLibraryId = 1

/** A `library_items` row; a plugin-less skill by default. */
export function makeLibraryRow(overrides: Partial<LibraryRow> = {}): LibraryRow {
  return {
    id: `lib${nextLibraryId++}`,
    type: 'skill',
    plugin: '',
    name: 'sql-review',
    description: null,
    ...overrides,
  }
}

export function makePrompt(overrides: Partial<PromptRow> = {}): PromptRow {
  const id = overrides.id ?? `p${nextId++}`
  return {
    id,
    title: `Prompt ${id}`,
    description: '',
    content: `Content of ${id}`,
    refs: [],
    variables: {},
    is_template: false,
    is_favorite: false,
    category_id: null,
    tags: [],
    source_session_id: null,
    updated_at: '2026-12-01T10:00:00+00:00',
    created_at: '2026-12-01T10:00:00+00:00',
    ...overrides,
  }
}

/** LIKE pattern to RegExp: `%` any run, `_` one char, `\x` the literal x; case-insensitive (ILIKE). */
export function likeToRegExp(pattern: string): RegExp {
  let source = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '\\') source += (pattern[++i] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    else if (c === '%') source += '[\\s\\S]*'
    else if (c === '_') source += '[\\s\\S]'
    else source += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`, 'i')
}

export function createFakePromptsDb() {
  const categories = createFakeCategoriesDb()
  const failures = new Map<PromptFailKey, FakeError[]>()
  const holds = new Map<PromptFailKey, Array<Promise<void>>>()

  const db = {
    categories,
    rows: [] as PromptRow[],
    /** `library_items` rows; empty = no items. */
    library: [] as LibraryRow[],
    /** What the UI asked for, e.g. `list`, `favorite:p1:true`, `delete:p1`, in call order. */
    calls: [] as string[],
    /** The ILIKE patterns sent, in order. */
    patterns: [] as string[],
    /** What the editor sent, in order: the payload of each `create` and `save` request. */
    sent: [] as Array<{ op: 'create' | 'save'; payload: Record<string, unknown> }>,

    add(overrides: Partial<PromptRow> = {}): PromptRow {
      const row = makePrompt(overrides)
      db.rows.push(row)
      return row
    },
    addLibrary(overrides: Partial<LibraryRow> = {}): LibraryRow {
      const row = makeLibraryRow(overrides)
      db.library.push(row)
      return row
    },
    /** Ids RLS keeps from delete: the row stays (a select still sees it) and a delete reports 0 rows affected, with no error. */
    protectedIds: new Set<string>(),
    /** Ids a tags-only update finds no row for (gone or hidden between the read and the write): 0 rows, no error. */
    dropOnWrite: new Set<string>(),
    row: (id: string) => db.rows.find((r) => r.id === id),
    fail(key: PromptFailKey, error: FakeError = networkError, times = 1) {
      failures.set(key, Array.from({ length: times }, () => error))
    },
    /** Parks the next call of `key` until the returned function runs; call it again to park one more call. */
    hold(key: PromptFailKey): () => void {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      holds.set(key, [...(holds.get(key) ?? []), gate])
      return release
    },
    install() {
      categories.install()
      const categoriesFrom = fakeSupabase.from.getMockImplementation()
      fakeSupabase.from.mockImplementation((table: string) =>
        table === 'prompts' ? new PromptQuery() : table === 'library_items' ? new LibraryQuery() : categoriesFrom?.(table),
      )
    },
  }

  async function run(key: PromptFailKey, log: string, action: () => { data?: unknown; error?: FakeError }) {
    db.calls.push(log)
    const gate = holds.get(key)?.shift()
    if (gate) await gate
    const error = failures.get(key)?.shift()
    if (error) return { data: null, error }
    return { data: null, error: null, ...action() }
  }

  /** `from('library_items').select(...)`: every row, awaitable. */
  class LibraryQuery implements PromiseLike<unknown> {
    private onlyTypes: string[] | null = null
    select() {
      return this
    }
    /** The api lists commands and skills only: legacy `plugin` and `mcp` rows are skipped. */
    in(column: string, values: string[]) {
      if (column === 'type') this.onlyTypes = values
      return this
    }
    then<R1 = unknown, R2 = never>(
      onfulfilled?: ((value: unknown) => R1 | PromiseLike<R1>) | null,
      onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
    ) {
      return run('library', 'library', () => ({ data: db.library.filter((r) => this.onlyTypes === null || this.onlyTypes.includes(r.type)).map((r) => ({ ...r })) })).then(onfulfilled, onrejected)
    }
  }

  /** Just enough of the PostgREST builder for the prompts api: chainable and awaitable. */
  class PromptQuery implements PromiseLike<unknown> {
    private op: 'select' | 'update' | 'delete' | 'insert' = 'select'
    private payload: Partial<PromptRow> = {}
    private columns = ''
    private one = false
    private eqs: Array<[string, unknown]> = []
    private ins: Array<[string, unknown[]]> = []
    private selected = false
    private like: RegExp | null = null

    select(columns = '') {
      this.columns = columns
      this.selected = true
      return this
    }
    insert(payload: Partial<PromptRow>) {
      this.op = 'insert'
      this.payload = payload
      return this
    }
    single() {
      this.one = true
      return this
    }
    maybeSingle() {
      this.one = true
      return this
    }
    update(payload: Partial<PromptRow>) {
      this.op = 'update'
      this.payload = payload
      return this
    }
    delete() {
      this.op = 'delete'
      return this
    }
    eq(column: string, value: unknown) {
      this.eqs.push([column, value])
      return this
    }
    in(column: string, values: unknown[]) {
      this.ins.push([column, values])
      return this
    }
    ilike(column: string, pattern: string) {
      if (column !== 'search_text') throw new Error(`fake: ilike on ${column}`)
      db.patterns.push(pattern)
      this.like = likeToRegExp(pattern)
      return this
    }
    order() {
      return this
    }

    private matches() {
      return db.rows.filter(
        (r) =>
          this.eqs.every(([column, value]) => (r as Record<string, unknown>)[column] === value) &&
          this.ins.every(([column, values]) => values.includes((r as Record<string, unknown>)[column])),
      )
    }

    private exec() {
      const id = this.eqs.find(([c]) => c === 'id')?.[1] ?? this.ins.find(([c]) => c === 'id')?.[1]?.join(',')
      if (this.op === 'insert') {
        db.sent.push({ op: 'create', payload: { ...this.payload } })
        return run('create', 'create', () => {
          const now = new Date().toISOString()
          // A real UUID, as the DB generates: the editor refuses to request anything else.
          const row = makePrompt({ id: crypto.randomUUID(), ...this.payload, created_at: now, updated_at: now })
          db.rows.push(row)
          return { data: { ...row } }
        })
      }
      const keys = Object.keys(this.payload)
      if (this.op === 'update' && keys.length === 1 && keys[0] === 'tags' && this.columns === 'id, tags') {
        // The bulk edit (`select('id, tags')`; the editor reads whole rows). `tags` is an organising column: the trigger leaves `updated_at` alone (0007, ADR-0021). Not logged in `sent` (editor saves only).
        return run('tags', `tags:${id}`, () => {
          const hit = this.matches().filter((r) => !db.dropOnWrite.has(r.id))
          for (const row of hit) Object.assign(row, this.payload)
          return { data: hit[0] ? { id: hit[0].id, tags: [...hit[0].tags] } : null }
        })
      }
      const organising = keys.every((k) => k === 'is_favorite')
      if (this.op === 'update' && !organising) {
        db.sent.push({ op: 'save', payload: { ...this.payload } })
        return run('save', `save:${id}`, () => {
          const hit = this.matches()
          // The DB trigger bumps updated_at for any change beyond is_favorite / category_id (migration 0001).
          for (const row of hit) Object.assign(row, this.payload, { updated_at: new Date().toISOString() })
          return { data: hit[0] ? { ...hit[0] } : null }
        })
      }
      if (this.op === 'update') {
        return run('favorite', `favorite:${id}:${this.payload.is_favorite}`, () => {
          const hit = this.matches()
          for (const row of hit) Object.assign(row, this.payload)
          return { data: hit.map((r) => ({ id: r.id })) }
        })
      }
      if (this.op === 'delete') {
        return run('delete', `delete:${id}`, () => {
          const gone = new Set(this.matches().filter((r) => !db.protectedIds.has(r.id)).map((r) => r.id))
          db.rows = db.rows.filter((r) => !gone.has(r.id))
          // `delete().in(...).select('id')` returns the rows it removed.
          return this.selected ? { data: [...gone].map((rid) => ({ id: rid })) } : {}
        })
      }
      if (this.one) {
        return run('get', `get:${id}`, () => ({ data: this.matches()[0] ? { ...this.matches()[0] } : null }))
      }
      return run('list', 'list', () => {
        const like = this.like
        const hit = this.matches()
          .filter((r) => !like || like.test(`${r.title} ${r.content}`.toLowerCase()))
          .sort((a, b) =>
            a.is_favorite !== b.is_favorite ? (a.is_favorite ? -1 : 1) : Date.parse(b.updated_at) - Date.parse(a.updated_at),
          )
        // The list does not ask for `created_at`; a select naming it gets it.
        return {
          data: hit.map((r) => {
            const item: Partial<PromptRow> = { ...r }
            if (!this.columns.includes('created_at')) delete item.created_at
            return item
          }),
        }
      })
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

export type FakePromptsDb = ReturnType<typeof createFakePromptsDb>
