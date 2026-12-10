import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItemDraft } from '@shared/library'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { importItems, list, removeItems, saveItems } from './api'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

// Patched at the `supabase.from` boundary (the `fakeSupabase` double); never the network. What the DB does with the
// payload (the identity constraint, RLS, `on conflict do nothing` with a defaulted user_id) is covered by the live
// test (supabase/tests/rls.live.test.ts) and cannot run here: no scratch Postgres on this machine.

type Result = { data: unknown; error: unknown }
const pgError = { code: '23505', message: 'duplicate key value', details: '', hint: '' }

const COLUMNS = 'id, type, plugin, name, description, argument_hint, transport'

/** A thenable PostgREST-like builder that records every call made on it. */
function builder(result: Result, calls: string[]) {
  const b: Record<string, unknown> = {}
  for (const method of ['select', 'delete', 'eq', 'in', 'neq', 'insert', 'update', 'upsert', 'single']) {
    b[method] = (...args: unknown[]) => {
      calls.push(`${method}(${args.map((a) => JSON.stringify(a)).join(', ')})`)
      return b
    }
  }
  b.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
  return b
}

let calls: string[]
function patchFrom(result: Result) {
  calls = []
  fakeSupabase.from.mockImplementation((table: string) => {
    calls.push(`from(${JSON.stringify(table)})`)
    return builder(result, calls)
  })
}

const stored = { id: 'a', type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL', argument_hint: '<query>', transport: null }
const draft = (over: Partial<LibraryItemDraft> = {}): LibraryItemDraft => ({
  type: 'skill',
  plugin: '',
  name: 'sql-review',
  description: 'Review SQL',
  argument_hint: '<query>',
  transport: null,
  ...over,
})

beforeEach(() => fakeSupabase.reset())

describe('list', () => {
  it('reads the slim columns without any user filter (RLS scopes the rows) and skips legacy plugin rows', async () => {
    patchFrom({ data: [stored], error: null })
    await expect(list()).resolves.toEqual([stored])
    expect(calls).toEqual(['from("library_items")', `select("${COLUMNS}")`, 'neq("type", "plugin")'])
    expect(calls.join(' ')).not.toMatch(/user_id|(^| )eq\(|missing|marketplace|details|last_seen/)
  })

  it('treats null data as an empty Library and throws the PostgREST error as is', async () => {
    patchFrom({ data: null, error: null })
    await expect(list()).resolves.toEqual([])
    patchFrom({ data: null, error: pgError })
    await expect(list()).rejects.toBe(pgError)
  })
})

describe('importItems (LMAN-AC9)', () => {
  const two = [draft({ name: 'pdf' }), draft({ type: 'mcp', name: 'github', transport: 'http' })]

  it('writes every row in one upsert on the identity columns, do nothing on conflict, and returns the inserted rows', async () => {
    const inserted = [{ ...stored, name: 'pdf' }]
    patchFrom({ data: inserted, error: null })
    await expect(importItems(two)).resolves.toEqual(inserted)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toBe('from("library_items")')
    const rows = two.map((d) => ({ type: d.type, plugin: d.plugin, name: d.name, description: d.description, argument_hint: d.argument_hint ?? null, transport: d.transport, marketplace: '' }))
    expect(calls[1]).toBe(`upsert(${JSON.stringify(rows)}, ${JSON.stringify({ onConflict: 'user_id,marketplace,plugin,type,name', ignoreDuplicates: true })})`)
    expect(calls[2]).toBe(`select("${COLUMNS}")`)
  })

  it('an empty import sends nothing', async () => {
    patchFrom({ data: [], error: null })
    await expect(importItems([])).resolves.toEqual([])
    expect(calls).toEqual([])
  })

  it('null data means no row was new', async () => {
    patchFrom({ data: null, error: null })
    await expect(importItems(two)).resolves.toEqual([])
  })

  it('throws the PostgREST error as is; nothing is partly saved because it is one statement', async () => {
    patchFrom({ data: null, error: { code: '23514', message: 'check', details: '', hint: '' } })
    await expect(importItems(two)).rejects.toMatchObject({ code: '23514' })
  })
})

describe('saveItems (LMAN-AC30, E1: merge upsert)', () => {
  const two = [draft({ name: 'pdf' }), draft({ type: 'mcp', name: 'github', transport: 'http' })]

  it('writes every row in ONE upsert on the identity columns, WITHOUT ignoreDuplicates, marketplace empty, no user_id', async () => {
    const saved = [{ ...stored, name: 'pdf' }]
    patchFrom({ data: saved, error: null })
    await expect(saveItems(two)).resolves.toEqual(saved)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toBe('from("library_items")')
    const rows = two.map((d) => ({ type: d.type, plugin: d.plugin, name: d.name, description: d.description, argument_hint: d.argument_hint ?? null, transport: d.transport, marketplace: '' }))
    expect(calls[1]).toBe(`upsert(${JSON.stringify(rows)}, ${JSON.stringify({ onConflict: 'user_id,marketplace,plugin,type,name' })})`)
    expect(calls[1]).not.toContain('ignoreDuplicates')
    expect(calls[1]).not.toContain('user_id":')
    expect(calls[2]).toBe(`select("${COLUMNS}")`)
  })

  it('writes argument_hint, null when the draft has none (AC7)', async () => {
    patchFrom({ data: [], error: null })
    await saveItems([draft({ argument_hint: '<a> [b]' }), { ...draft({ name: 'x' }), argument_hint: undefined }])
    const sent = JSON.parse(/^upsert\((\[.*\]), \{/.exec(calls[1] ?? '')?.[1] ?? '[]') as { argument_hint: string | null }[]
    expect(sent.map((r) => r.argument_hint)).toEqual(['<a> [b]', null])
  })

  it('sends only the table columns of a draft', async () => {
    patchFrom({ data: [], error: null })
    await saveItems([{ ...draft(), extra: 'x' } as LibraryItemDraft])
    expect(calls[1]).not.toContain('extra')
  })

  it('an empty save sends nothing', async () => {
    patchFrom({ data: [], error: null })
    await expect(saveItems([])).resolves.toEqual([])
    expect(calls).toEqual([])
  })

  it('null data resolves with no rows', async () => {
    patchFrom({ data: null, error: null })
    await expect(saveItems(two)).resolves.toEqual([])
  })

  it('throws the PostgREST error as is (23514 = a check failed)', async () => {
    patchFrom({ data: null, error: { code: '23514', message: 'check', details: '', hint: '' } })
    await expect(saveItems(two)).rejects.toMatchObject({ code: '23514' })
  })
})

describe('removeItems (LMAN-AC6)', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`)

  /** One result per request, in order; `in(...)` calls are recorded in `calls`. */
  function patchSequence(results: Result[]) {
    calls = []
    let i = 0
    fakeSupabase.from.mockImplementation((table: string) => {
      calls.push(`from(${JSON.stringify(table)})`)
      return builder(results[i++] ?? { data: [], error: null }, calls)
    })
  }

  it('deletes by id with one .in request and reports every id deleted', async () => {
    patchSequence([{ data: [{ id: 'a' }, { id: 'b' }], error: null }])
    await expect(removeItems(['a', 'b'])).resolves.toEqual({ deleted: ['a', 'b'], failed: [] })
    expect(calls).toEqual(['from("library_items")', 'delete()', 'in("id", ["a","b"])', 'select("id")'])
  })

  it('an id not returned and gone already counts as deleted, after one lookup (F13)', async () => {
    patchSequence([
      { data: [{ id: 'a' }], error: null },
      { data: [], error: null },
    ])
    await expect(removeItems(['a', 'ghost'])).resolves.toEqual({ deleted: ['a', 'ghost'], failed: [] })
    expect(calls.slice(4)).toEqual(['from("library_items")', 'select("id")', 'in("id", ["ghost"])'])
  })

  it('an id not returned and still there (RLS kept it) is failed (F13)', async () => {
    patchSequence([
      { data: [{ id: 'a' }], error: null },
      { data: [{ id: 'kept' }], error: null },
    ])
    await expect(removeItems(['a', 'kept'])).resolves.toEqual({ deleted: ['a'], failed: ['kept'] })
  })

  it('a failing lookup fails the unreturned ids', async () => {
    patchSequence([
      { data: [{ id: 'a' }], error: null },
      { data: null, error: pgError },
    ])
    await expect(removeItems(['a', 'b'])).resolves.toEqual({ deleted: ['a'], failed: ['b'] })
  })

  it('takes ids only: no plugin ordering, every id goes in the same chunked requests', async () => {
    patchSequence([{ data: [{ id: 'p' }, { id: 'c1' }], error: null }])
    await expect(removeItems(['p', 'c1'])).resolves.toEqual({ deleted: ['p', 'c1'], failed: [] })
    expect(calls.filter((c) => c.startsWith('in('))).toEqual(['in("id", ["p","c1"])'])
  })

  it('splits into chunks of at most 100 ids', async () => {
    patchSequence([
      { data: ids(100).map((id) => ({ id })), error: null },
      { data: ids(250).slice(100, 200).map((id) => ({ id })), error: null },
      { data: ids(250).slice(200).map((id) => ({ id })), error: null },
    ])
    const result = await removeItems(ids(250))
    expect(result.deleted).toEqual(ids(250))
    const sizes = calls.filter((c) => c.startsWith('in(')).map((c) => JSON.parse(c.slice(c.indexOf('[')).replace(/\)$/, '')).length)
    expect(sizes).toEqual([100, 100, 50])
  })

  it('a failed chunk is reported failed and the other chunks still run', async () => {
    patchSequence([
      { data: null, error: pgError },
      { data: ids(150).slice(100).map((id) => ({ id })), error: null },
    ])
    const result = await removeItems(ids(150))
    expect(result.failed).toEqual(ids(150).slice(0, 100))
    expect(result.deleted).toEqual(ids(150).slice(100))
  })

  it('no ids sends nothing', async () => {
    patchSequence([])
    await expect(removeItems([])).resolves.toEqual({ deleted: [], failed: [] })
    expect(calls).toEqual([])
  })
})
