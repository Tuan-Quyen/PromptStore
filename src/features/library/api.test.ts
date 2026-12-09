import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { keepScopes, list, removeItems, syncLibrary } from './api'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

// Patched at the `supabase.from` / `supabase.rpc` boundary (the `fakeSupabase` double); never the network. What the
// DB does with the payload (upsert, mark missing, RLS) is covered by the live test (supabase/tests/rls.live.test.ts)
// and cannot run here: no scratch Postgres on this machine.

type Result = { data: unknown; error: unknown }
const pgError = { code: '42501', message: 'not_authenticated', details: '', hint: '' }

/** A thenable PostgREST-like builder that records every call made on it. */
function builder(result: Result, calls: string[]) {
  const b: Record<string, unknown> = {}
  for (const method of ['select', 'delete', 'eq', 'in']) {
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

const pluginDetails = { origin: '/h/.claude/plugins', source: 'installed', version: '1.0.0', lastUpdated: null, scopes: [] }
const scan = (over: Partial<ScanResponse> = {}): ScanResponse => ({
  items: [
    { type: 'plugin', plugin: 'tt', marketplace: 'mk', name: 'tt', description: 'Team', transport: null, details: pluginDetails as never },
    { type: 'command', plugin: 'tt', marketplace: 'mk', name: 'feature', description: null, transport: null, details: { origin: '/h/.claude/plugins' } },
    { type: 'mcp', plugin: '', marketplace: '', name: 'github', description: null, transport: 'http', details: { origin: '/h/.claude.json', source: 'user', projects: [] } },
  ],
  skipped: [],
  truncated: false,
  ...over,
})

beforeEach(() => fakeSupabase.reset())

describe('list (LIB-AC27)', () => {
  it('reads library_items without any user filter: RLS scopes the rows', async () => {
    const rows = [{ id: 'a', type: 'skill', plugin: '', marketplace: '', name: 'x', description: null, transport: null, details: {}, missing: false, last_seen_at: 't' }]
    patchFrom({ data: rows, error: null })
    await expect(list()).resolves.toEqual(rows)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toBe('from("library_items")')
    expect(calls[1]).toMatch(/^select\("id, type, plugin, marketplace, name, description, transport, details, missing, last_seen_at"\)$/)
    expect(calls.join(' ')).not.toMatch(/user_id|eq\(/)
  })

  it('treats null data as an empty Library and throws the PostgREST error as is', async () => {
    patchFrom({ data: null, error: null })
    await expect(list()).resolves.toEqual([])
    patchFrom({ data: null, error: pgError })
    await expect(list()).rejects.toBe(pgError)
  })
})

describe('keepScopes (LIB-E22)', () => {
  it('sends each skipped scope once and drops `none`, which protects nothing', () => {
    const plugin = { kind: 'plugin', marketplace: 'mk', plugin: 'p' } as const
    const skipped = [
      { name: 'p', reason: 'unreadable', scope: plugin },
      { name: 'p/x', reason: 'invalid', scope: { ...plugin } },
      { name: '~/.claude.json', reason: 'too_large', scope: { kind: 'claude_json' } },
      { name: 'bad name', reason: 'invalid', scope: { kind: 'none' } },
    ] as ScanResponse['skipped']
    expect(keepScopes(skipped)).toEqual([plugin, { kind: 'claude_json' }])
    expect(keepScopes([])).toEqual([])
  })

  it('maps synced_plugins to installed_plugins: sync_library has no synced kind and every synced row has a marketplace (LSYN-AC4)', () => {
    const synced = { kind: 'synced_plugins' } as const
    const skipped = [
      { name: 'synced/manifest.json', reason: 'invalid', scope: synced },
      { name: 'installed_plugins.json', reason: 'invalid', scope: { kind: 'installed_plugins' } },
    ] as ScanResponse['skipped']
    expect(keepScopes(skipped)).toEqual([{ kind: 'installed_plugins' }])
    expect(keepScopes([{ name: 'synced', reason: 'symlink', scope: synced }])).toEqual([{ kind: 'installed_plugins' }])
  })
})

describe('syncLibrary (LIB-AC5, LIB-AC6, LIB-E22)', () => {
  it('calls RPC sync_library once with the items, mark_missing = true and an empty keep for a clean scan', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 3, marked_missing: 1 }, error: null })
    await expect(syncLibrary(scan())).resolves.toEqual({ upserted: 3, markedMissing: 1 })
    expect(fakeSupabase.rpc).toHaveBeenCalledTimes(1)
    const [name, args] = fakeSupabase.rpc.mock.calls[0]
    expect(name).toBe('sync_library')
    expect(args.mark_missing).toBe(true)
    expect(args.keep).toEqual([])
    expect(args.items).toHaveLength(3)
    expect(args.items[0]).toEqual({
      type: 'plugin',
      marketplace: 'mk',
      plugin: 'tt',
      name: 'tt',
      description: 'Team',
      transport: null,
      details: pluginDetails,
    })
  })

  it('sends only the stored columns: no user_id, no extra keys, nothing like a secret (AC3, AC27)', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 1, marked_missing: 0 }, error: null })
    const dirty = scan()
    ;(dirty.items[2] as Record<string, unknown>).url = 'https://x?key=abc'
    ;(dirty.items[2] as Record<string, unknown>).user_id = 'someone-else'
    await syncLibrary(dirty)
    const sent = fakeSupabase.rpc.mock.calls[0][1]
    for (const item of sent.items) {
      expect(Object.keys(item).sort()).toEqual(['description', 'details', 'marketplace', 'name', 'plugin', 'transport', 'type'])
    }
    expect(Object.keys(sent).sort()).toEqual(['items', 'keep', 'mark_missing'])
    expect(JSON.stringify(sent)).not.toMatch(/abc|user_id|someone-else/)
  })

  it('a truncated scan sends mark_missing = false, so nothing is marked missing (E22)', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 3, marked_missing: 0 }, error: null })
    await syncLibrary(scan({ truncated: true }))
    expect(fakeSupabase.rpc.mock.calls[0][1].mark_missing).toBe(false)
  })

  it('passes the scopes of skipped sources as keep (E22)', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 3, marked_missing: 0 }, error: null })
    await syncLibrary(
      scan({
        skipped: [
          { name: 'broken', reason: 'unreadable', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'broken' } },
          { name: '/extra', reason: 'not_found', scope: { kind: 'extra_dirs' } },
        ],
      }),
    )
    expect(fakeSupabase.rpc.mock.calls[0][1].keep).toEqual([
      { kind: 'plugin', marketplace: 'mk', plugin: 'broken' },
      { kind: 'extra_dirs' },
    ])
  })

  it('an empty scan still calls the RPC (an absent source is read as empty and marks its rows, AC6)', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 0, marked_missing: 5 }, error: null })
    await expect(syncLibrary(scan({ items: [] }))).resolves.toEqual({ upserted: 0, markedMissing: 5 })
    expect(fakeSupabase.rpc.mock.calls[0][1]).toMatchObject({ items: [], mark_missing: true })
  })

  it('throws the PostgREST error as is, and rejects a result that is not { upserted, marked_missing }', async () => {
    fakeSupabase.rpc.mockResolvedValue({ data: null, error: pgError })
    await expect(syncLibrary(scan())).rejects.toBe(pgError)
    fakeSupabase.rpc.mockResolvedValue({ data: { upserted: 'many' }, error: null })
    await expect(syncLibrary(scan())).rejects.toThrow('Unexpected sync response')
    fakeSupabase.rpc.mockResolvedValue({ data: null, error: null })
    await expect(syncLibrary(scan())).rejects.toThrow('Unexpected sync response')
  })
})

describe('removeItems (UISET-AC2)', () => {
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

  describe('a plugin and its children (F12)', () => {
    const plugins = { p: ['c1', 'c2'] }
    const sent = () => calls.filter((c) => c.startsWith('in('))

    it('deletes the children first, then the plugin row alone', async () => {
      patchSequence([
        { data: [{ id: 'c1' }, { id: 'c2' }, { id: 's' }], error: null },
        { data: [{ id: 'p' }], error: null },
      ])
      await expect(removeItems(['p', 'c1', 'c2', 's'], plugins)).resolves.toEqual({ deleted: ['c1', 'c2', 's', 'p'], failed: [] })
      expect(sent()).toEqual(['in("id", ["c1","c2","s"])', 'in("id", ["p"])'])
    })

    it('keeps the plugin, and reports it failed, when a child was not deleted', async () => {
      patchSequence([
        { data: [{ id: 'c1' }], error: null },
        { data: [{ id: 'c2' }], error: null },
      ])
      const result = await removeItems(['p', 'c1', 'c2'], plugins)
      expect(result).toEqual({ deleted: ['c1'], failed: ['c2', 'p'] })
      expect(sent()).toEqual(['in("id", ["c1","c2"])', 'in("id", ["c2"])'])
    })

    it('keeps the plugin when the children request errors', async () => {
      patchSequence([{ data: null, error: pgError }])
      await expect(removeItems(['p', 'c1', 'c2'], plugins)).resolves.toEqual({ deleted: [], failed: ['c1', 'c2', 'p'] })
      expect(sent()).toEqual(['in("id", ["c1","c2"])'])
    })

    it('a plugin without children is deleted straight away', async () => {
      patchSequence([{ data: [{ id: 'p' }], error: null }])
      await expect(removeItems(['p'], { p: [] })).resolves.toEqual({ deleted: ['p'], failed: [] })
    })

    it('a plugin whose children were not all asked for stays', async () => {
      patchSequence([{ data: [{ id: 'c1' }], error: null }])
      const result = await removeItems(['p', 'c1'], plugins)
      expect(result).toEqual({ deleted: ['c1'], failed: ['p'] })
      expect(sent()).toEqual(['in("id", ["c1"])'])
    })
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
