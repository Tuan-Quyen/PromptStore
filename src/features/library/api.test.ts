import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { keepScopes, list, removeItem, syncLibrary } from './api'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

// Patched at the `supabase.from` / `supabase.rpc` boundary (the `fakeSupabase` double); never the network. What the
// DB does with the payload (upsert, mark missing, RLS) is covered by the live test (supabase/tests/rls.live.test.ts)
// and cannot run here: no scratch Postgres on this machine.

type Result = { data: unknown; error: unknown }
const pgError = { code: '42501', message: 'not_authenticated', details: '', hint: '' }

/** A thenable PostgREST-like builder that records every call made on it. */
function builder(result: Result, calls: string[]) {
  const b: Record<string, unknown> = {}
  for (const method of ['select', 'delete', 'eq']) {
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

describe('removeItem (LIB-AC28)', () => {
  it('deletes a plugin with its children in one statement on marketplace + plugin', async () => {
    patchFrom({ data: [{ id: '1' }, { id: '2' }, { id: '3' }], error: null })
    await expect(removeItem({ id: '1', type: 'plugin', plugin: 'tt', marketplace: 'mk' })).resolves.toBe(3)
    expect(calls).toEqual(['from("library_items")', 'delete()', 'eq("marketplace", "mk")', 'eq("plugin", "tt")', 'select("id")'])
  })

  it('deletes any other item by id', async () => {
    patchFrom({ data: [{ id: '9' }], error: null })
    await expect(removeItem({ id: '9', type: 'skill', plugin: '', marketplace: '' })).resolves.toBe(1)
    expect(calls).toEqual(['from("library_items")', 'delete()', 'eq("id", "9")', 'select("id")'])
  })

  it('a command is removed by id alone, never by its plugin family', async () => {
    patchFrom({ data: [{ id: '4' }], error: null })
    await removeItem({ id: '4', type: 'command', plugin: 'tt', marketplace: 'mk' })
    expect(calls.join(' ')).toContain('eq("id", "4")')
    expect(calls.join(' ')).not.toContain('plugin')
  })

  it('resolves 0 when the row is already gone, and throws the PostgREST error as is', async () => {
    patchFrom({ data: [], error: null })
    await expect(removeItem({ id: '9', type: 'mcp', plugin: '', marketplace: '' })).resolves.toBe(0)
    patchFrom({ data: null, error: pgError })
    await expect(removeItem({ id: '9', type: 'mcp', plugin: '', marketplace: '' })).rejects.toBe(pgError)
  })
})
