import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItemDraft } from '@shared/library'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { importItems, list, listPage, orSearch, removeItems, saveItems } from './api'
import { likeToRegExp } from '@/features/prompts/fakePromptsDb'
import { toIlike } from '@/lib/searchPattern'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

// Patched at the `supabase.from` boundary (the `fakeSupabase` double); never the network. What the DB does with the
// payload (the identity constraint, RLS, `on conflict do nothing` with a defaulted user_id) is covered by the live
// test (supabase/tests/rls.live.test.ts) and cannot run here: no scratch Postgres on this machine.

type Result = { data: unknown; error: unknown }
const pgError = { code: '23505', message: 'duplicate key value', details: '', hint: '' }

const COLUMNS = 'id, type, plugin, name, description, argument_hint'

/** A thenable PostgREST-like builder that records every call made on it. */
function builder(result: Result, calls: string[]) {
  const b: Record<string, unknown> = {}
  for (const method of ['select', 'delete', 'eq', 'in', 'neq', 'insert', 'update', 'upsert', 'single', 'or', 'order', 'range']) {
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

const stored = { id: 'a', type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL', argument_hint: '<query>' }
const draft = (over: Partial<LibraryItemDraft> = {}): LibraryItemDraft => ({
  type: 'skill',
  plugin: '',
  name: 'sql-review',
  description: 'Review SQL',
  argument_hint: '<query>',
  ...over,
})

beforeEach(() => fakeSupabase.reset())

describe('list', () => {
  it('reads the slim columns without any user filter (RLS scopes the rows) and lists commands and skills only (legacy plugin and mcp rows are skipped)', async () => {
    patchFrom({ data: [stored], error: null })
    await expect(list()).resolves.toEqual([stored])
    expect(calls).toEqual(['from("library_items")', `select("${COLUMNS}")`, 'in("type", ["command","skill"])'])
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
  const two = [draft({ name: 'pdf' }), draft({ type: 'command', plugin: 'tt', name: 'github' })]

  it('writes every row in one upsert on the identity columns, do nothing on conflict, and returns the inserted rows', async () => {
    const inserted = [{ ...stored, name: 'pdf' }]
    patchFrom({ data: inserted, error: null })
    await expect(importItems(two)).resolves.toEqual(inserted)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toBe('from("library_items")')
    const rows = two.map((d) => ({ type: d.type, plugin: d.plugin, name: d.name, description: d.description, argument_hint: d.argument_hint ?? null, marketplace: '' }))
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
  const two = [draft({ name: 'pdf' }), draft({ type: 'command', plugin: 'tt', name: 'github' })]

  it('writes every row in ONE upsert on the identity columns, WITHOUT ignoreDuplicates, marketplace empty, no user_id', async () => {
    const saved = [{ ...stored, name: 'pdf' }]
    patchFrom({ data: saved, error: null })
    await expect(saveItems(two)).resolves.toEqual(saved)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toBe('from("library_items")')
    const rows = two.map((d) => ({ type: d.type, plugin: d.plugin, name: d.name, description: d.description, argument_hint: d.argument_hint ?? null, marketplace: '' }))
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

// --- listPage (PAGE-7) ---------------------------------------------------------------------------------

type PageResult = Result & { count?: number | null }

/** One result per `from()` call, in order: the page query first, then the head counts. */
function patchSequence(results: PageResult[]) {
  calls = []
  let i = 0
  fakeSupabase.from.mockImplementation((table: string) => {
    calls.push(`from(${JSON.stringify(table)})`)
    return builder(results[i++] ?? results[results.length - 1], calls)
  })
}

const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ ...stored, id: `r${i}`, name: `n${i}` }))
const ORDER = ['order("type", {"ascending":true})', 'order("name", {"ascending":true})', 'order("plugin", {"ascending":true})', 'order("id", {"ascending":true})']

describe('orSearch (PROM-E9 for an or() list)', () => {
  /** What PostgREST does with an or() body: split on commas outside double quotes, then un-backslash a quoted value. */
  function parse(body: string): { column: string; op: string; value: string }[] {
    const out: { column: string; op: string; value: string }[] = []
    let i = 0
    while (i <= body.length) {
      const m = /^([a-z_]+)\.([a-z]+)\./.exec(body.slice(i))
      if (!m) throw new Error(`bad filter at ${i}: ${body}`)
      i += m[0].length
      let value = ''
      if (body[i] === '"') {
        i++
        while (body[i] !== '"') {
          if (i >= body.length) throw new Error('unterminated quote')
          if (body[i] === '\\') i++
          value += body[i++]
        }
        i++
      } else {
        throw new Error(`value not quoted at ${i}: ${body}`)
      }
      out.push({ column: m[1], op: m[2], value })
      if (i === body.length) break
      if (body[i] !== ',') throw new Error(`expected comma at ${i}: ${body}`)
      i++
    }
    return out
  }

  it('matches name or description with one double-quoted ilike pattern', () => {
    expect(orSearch('seo')).toBe('name.ilike."%seo%",description.ilike."%seo%"')
  })

  it.each([
    ['a,b'],
    ['f(x)'],
    ['say "hi"'],
    ["it's"],
    ['a\\b'],
    ['100%'],
    ['snake_case'],
    ['a*b'],
    ['\\"'],
    ['x),name.eq.1,(y'],
    ['a.b:c'],
    ['  padded  '],
  ])('keeps %j one literal value: exactly two filters, the value decodes to the LIKE pattern', (input) => {
    const filters = parse(orSearch(input))
    expect(filters.map((f) => `${f.column}.${f.op}`)).toEqual(['name.ilike', 'description.ilike'])
    const pattern = toIlike(input.trim())
    expect(filters.map((f) => f.value)).toEqual([pattern, pattern])
  })

  it('escapes the quote and the backslash of the pattern for the quoted value', () => {
    expect(orSearch('a"b')).toBe('name.ilike."%a\\"b%",description.ilike."%a\\"b%"')
    expect(orSearch('a\\b')).toBe('name.ilike."%a\\\\\\\\b%",description.ilike."%a\\\\\\\\b%"')
    expect(orSearch('100%')).toBe('name.ilike."%100\\\\%%",description.ilike."%100\\\\%%"')
  })

  it('the decoded pattern matches the typed text literally and no wildcard leaks', () => {
    const [{ value }] = parse(orSearch('50%_off'))
    expect(likeToRegExp(value).test('big 50%_off sale')).toBe(true)
    expect(likeToRegExp(value).test('big 50abcoff sale')).toBe(false)
  })
})

describe('listPage (PAGE-7)', () => {
  it('requests one page of 20 with search, type and plugin filters and returns the total count', async () => {
    patchSequence([{ data: rowsOf(20), count: 45, error: null }, { data: null, count: 7, error: null }])
    const page = await listPage({ q: ' Foo,Bar ', type: 'all', plugins: ['tt', 'x'], page: 2 })
    expect(page).toEqual({ rows: rowsOf(20), total: 45, commands: 7, skills: 38, page: 2 })
    const filters = ['in("plugin", ["tt","x"])', 'or("name.ilike.\\"%Foo,Bar%\\",description.ilike.\\"%Foo,Bar%\\"")']
    expect(calls).toEqual([
      'from("library_items")',
      `select("${COLUMNS}", {"count":"exact"})`,
      'in("type", ["command","skill"])',
      ...filters,
      ...ORDER,
      'range(20, 39)',
      // the commands total: a head count with the same filters, only commands
      'from("library_items")',
      'select("id", {"count":"exact","head":true})',
      'in("type", ["command","skill"])',
      ...filters,
      'eq("type", "command")',
    ])
  })

  it('a single type filter needs no second query: the chosen type is the total, the other is 0', async () => {
    patchSequence([{ data: rowsOf(3), count: 3, error: null }])
    await expect(listPage({ q: '', type: 'skill', plugins: [], page: 1 })).resolves.toEqual({ rows: rowsOf(3), total: 3, commands: 0, skills: 3, page: 1 })
    expect(calls).toEqual(['from("library_items")', `select("${COLUMNS}", {"count":"exact"})`, 'in("type", ["skill"])', ...ORDER, 'range(0, 19)'])
    patchSequence([{ data: rowsOf(2), count: 2, error: null }])
    await expect(listPage({ q: '  ', type: 'command', plugins: [], page: 1 })).resolves.toMatchObject({ commands: 2, skills: 0 })
  })

  it('serves the last page when the page is past the end (PGRST103), with the page it served', async () => {
    patchSequence([
      { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable', details: '', hint: '' } },
      { data: null, count: 45, error: null }, // head count of the view
      { data: rowsOf(5), count: 45, error: null }, // the last page, page 3
      { data: null, count: 7, error: null }, // commands
    ])
    const page = await listPage({ q: '', type: 'all', plugins: [], page: 9 })
    expect(page).toMatchObject({ total: 45, page: 3, commands: 7, skills: 38 })
    expect(page.rows).toHaveLength(5)
    expect(calls).toContain('range(40, 59)')
  })

  it('serves the last page when the past-the-end page comes back empty with a count', async () => {
    patchSequence([
      { data: [], count: 21, error: null },
      { data: null, count: 21, error: null },
      { data: rowsOf(1), count: 21, error: null },
      { data: null, count: 21, error: null },
    ])
    await expect(listPage({ q: '', type: 'all', plugins: [], page: 5 })).resolves.toMatchObject({ total: 21, page: 2, commands: 21, skills: 0 })
  })

  it('an empty view is page 1 with nothing, whatever page was asked for', async () => {
    patchSequence([{ data: [], count: 0, error: null }, { data: null, count: 0, error: null }])
    await expect(listPage({ q: 'zzz', type: 'all', plugins: [], page: 4 })).resolves.toEqual({ rows: [], total: 0, commands: 0, skills: 0, page: 1 })
    patchSequence([{ data: null, error: { code: 'PGRST103', message: 'range', details: '', hint: '' } }, { data: null, count: 0, error: null }])
    await expect(listPage({ q: '', type: 'skill', plugins: [], page: 2 })).resolves.toEqual({ rows: [], total: 0, commands: 0, skills: 0, page: 1 })
  })

  it('an empty page 1 is just an empty list (no second look)', async () => {
    patchSequence([{ data: [], count: 0, error: null }])
    await expect(listPage({ q: '', type: 'skill', plugins: [], page: 1 })).resolves.toMatchObject({ rows: [], total: 0, page: 1 })
    expect(calls.filter((c) => c.startsWith('from('))).toHaveLength(1)
  })

  it('throws any other error as is', async () => {
    patchSequence([{ data: null, error: pgError }])
    await expect(listPage({ q: '', type: 'all', plugins: [], page: 1 })).rejects.toBe(pgError)
    patchSequence([{ data: rowsOf(1), count: 1, error: null }, { data: null, error: pgError }])
    await expect(listPage({ q: '', type: 'all', plugins: [], page: 1 })).rejects.toBe(pgError)
  })
})
