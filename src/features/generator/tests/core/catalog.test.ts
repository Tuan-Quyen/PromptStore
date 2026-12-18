import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { loadCatalog, loadTagNames, toCatalog, toCategoryNames, toTagNames } from '../../catalog'
import { scanLibrary } from '@/lib/bridge'
import { scanOfRows } from '@/features/library/fakeScan'
import { promptKeys } from '@/features/prompts/keys'
import type { LibraryRow } from '@/features/library'

// The Library is the bridge scan, not a table: only `scanLibrary` is patched, Supabase must never be asked.
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const supabaseFrom = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { from: supabaseFrom, rpc: supabaseFrom } }))

const c = (name: string, is_system = false) => ({ id: name, name, is_system })

describe('toCategoryNames (GCAT)', () => {
  it('keeps user names, drops the system Other, dedupes case-insensitively and caps at 100', () => {
    expect(toCategoryNames([c('Writing'), c('Other', true), c('writing'), c('Coding')])).toEqual(['Writing', 'Coding'])
    expect(toCategoryNames(undefined)).toEqual([])
    expect(toCategoryNames(Array.from({ length: 150 }, (_, i) => c(`c${i}`)))).toHaveLength(100)
  })
})

const row = (over: Partial<LibraryRow>) =>
  ({ type: 'command', plugin: 'p', name: 'n', description: 'd', ...over }) as LibraryRow

describe('toCatalog argument_hint (GLEAN)', () => {
  it('passes a row argument_hint through to the catalog item', () => {
    expect(toCatalog([row({ argument_hint: '[file]' })])).toEqual([
      { type: 'command', plugin: 'p', name: 'n', description: 'd', argument_hint: '[file]' },
    ])
  })

  it('leaves argument_hint out for rows with none (absent, null or empty)', () => {
    const out = toCatalog([row({ name: 'a' }), row({ name: 'b', argument_hint: null }), row({ name: 'c', argument_hint: '' })])
    expect(out).toHaveLength(3)
    for (const item of out) expect(item.argument_hint ?? null).toBeNull()
  })
})

describe('the generator catalog comes from the scan (LLOCAL-AC5)', () => {
  const scan = scanOfRows([
    { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs' },
    { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Run a feature', argument_hint: '[idea]' },
    { type: 'skill', plugin: 'technical-team', name: 'review', description: 'Review code' },
    { type: 'mcp', plugin: '', name: 'github' },
  ])

  it('the generator catalog comes from the scan, not library_items', async () => {
    vi.mocked(scanLibrary).mockResolvedValue(scan)
    const catalog = await loadCatalog(new QueryClient())
    expect(catalog).toEqual([
      { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Run a feature', argument_hint: '[idea]' },
      { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs' },
      { type: 'skill', plugin: 'technical-team', name: 'review', description: 'Review code' },
    ])
    expect(scanLibrary).toHaveBeenCalledTimes(1)
    expect(supabaseFrom).not.toHaveBeenCalled()
  })

  it('is [] when the scan fails, so the turn still runs', async () => {
    vi.mocked(scanLibrary).mockRejectedValue(new Error('offline'))
    expect(await loadCatalog(new QueryClient({ defaultOptions: { queries: { retry: false } } }))).toEqual([])
  })

  it('turned-off plugin items and MCP names are not in the catalog', async () => {
    vi.mocked(scanLibrary).mockResolvedValue(
      scanOfRows([
        { type: 'command', plugin: 'off', name: 'cmd', disabled: true },
        { type: 'skill', plugin: 'off', name: 'sk', disabled: true },
        { type: 'mcp', plugin: 'off', name: 'srv', disabled: true },
        { type: 'mcp', plugin: '', name: 'github' },
        { type: 'skill', plugin: '', name: 'kept' },
      ]),
    )
    expect((await loadCatalog(new QueryClient())).map((i) => i.name)).toEqual(['kept'])
  })
})

describe('toCatalog legacy rows (LNOMCP)', () => {
  it('drops a legacy mcp row (and a plugin row), keeping command and skill rows', () => {
    const out = toCatalog([row({ type: 'mcp' as never, name: 'old' }), row({ type: 'plugin' as never, name: 'pl' }), row({ name: 'keep' })])
    expect(out.map((i) => i.name)).toEqual(['keep'])
  })
})

describe('toTagNames (PTAG)', () => {
  it('keeps names in the given order, skips the ones not in normal form, dedupes and caps at 50', () => {
    expect(toTagNames([{ tag: 'debug' }, { tag: 'Bad Case' }, { tag: 'a,b' }, { tag: 'debug' }, { tag: 'code review' }])).toEqual(['debug', 'code review'])
    expect(toTagNames(undefined)).toEqual([])
    expect(toTagNames(Array.from({ length: 80 }, (_, i) => ({ tag: `t${i}` })))).toHaveLength(50)
  })
})

describe('loadTagNames (PTAG)', () => {
  it('reads the cached tag list and returns its names', async () => {
    const client = new QueryClient()
    client.setQueryData(promptKeys.tags, [{ tag: 'debug', count: 3 }, { tag: 'api', count: 1 }])
    expect(await loadTagNames(client)).toEqual(['debug', 'api'])
  })

  it('is [] when the list cannot be loaded, so the turn still runs', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const fetchQuery = vi.spyOn(client, 'fetchQuery').mockRejectedValue(new Error('offline'))
    expect(await loadTagNames(client)).toEqual([])
    expect(fetchQuery).toHaveBeenCalled()
  })
})
