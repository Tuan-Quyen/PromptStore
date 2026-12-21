import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { loadDictionary } from './api'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

// In-memory stand-in for the four dictionary tables, patched at the `supabase.from` boundary. It models what PostgREST
// does to the loader: a row cap per response (the project's max-rows) and `count: 'exact'` on the full table.

type Row = Record<string, unknown>
type Tables = { domains: Row[]; keywords: Row[] }

function install(t: Tables, { cap = 1000, shortAfter }: { cap?: number; shortAfter?: number } = {}) {
  const ranges: [number, number][] = []
  fakeSupabase.from.mockImplementation((table: string) => {
    const state: { range?: [number, number]; count?: boolean } = {}
    const b = {
      select: (_cols: string, opts?: { count?: string }) => {
        state.count = opts?.count === 'exact'
        return b
      },
      order: () => b,
      range: (from: number, to: number) => {
        state.range = [from, to]
        ranges.push([from, to])
        return b
      },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
        let result: unknown
        if (table === 'dictionary_domains') result = { data: t.domains, error: null }
        else if (table === 'dictionary_keywords') {
          const [from, to] = state.range ?? [0, Number.MAX_SAFE_INTEGER]
          const limit = shortAfter !== undefined ? Math.max(0, Math.min(cap, shortAfter - from)) : cap
          const data = t.keywords.slice(from, Math.min(to + 1, from + limit))
          result = { data, error: null, count: state.count ? t.keywords.length : null }
        } else result = { data: null, error: { code: '42P01', message: 'relation does not exist' } }
        return Promise.resolve(result).then(ok, bad)
      },
    }
    return b
  })
  return { ranges }
}

const domain = (slug: string, name: string, position: number, sections: string[], core: string[] = []): Row => ({
  slug,
  name,
  group_name: 'Technical',
  position,
  dictionary_sections: sections.map((s, i) => ({ name: s, position: i })),
  dictionary_core_links: core.map((s, i) => ({ section_name: s, position: i })),
})
const kw = (domain_slug: string, section_name: string, position: number, keyword: string): Row => ({
  domain_slug,
  section_name,
  position,
  keyword,
  meaning: 'Nghĩa của ' + keyword,
  note: 'Ghi chú ' + keyword,
})

const small = (): Tables => ({
  domains: [
    domain('core-technical', 'Core technical', 0, ['Threading']),
    domain('back-end', 'Back-end', 1, ['API', 'Storage'], ['Threading']),
  ],
  keywords: [
    kw('back-end', 'API', 1, 'REST'),
    kw('back-end', 'API', 0, 'GraphQL'),
    kw('back-end', 'Storage', 0, 'Cache'),
    kw('core-technical', 'Threading', 0, 'Thread'),
  ],
})

beforeEach(() => fakeSupabase.reset())

describe('loadDictionary (DICT-AC2)', () => {
  it('assembles domains, sections, core links and keywords by position', async () => {
    install(small())
    const dict = await loadDictionary()
    expect(dict.domains.map((d) => d.slug)).toEqual(['core-technical', 'back-end'])
    const backEnd = dict.domains[1]
    expect(backEnd.core).toEqual(['Threading'])
    expect(backEnd.sections.map((s) => s.name)).toEqual(['API', 'Storage'])
    expect(backEnd.sections[0].keywords.map((k) => k.keyword)).toEqual(['GraphQL', 'REST'])
    expect(backEnd.sections[0].keywords[0]).toEqual({ keyword: 'GraphQL', meaning: 'Nghĩa của GraphQL', note: 'Ghi chú GraphQL' })
  })

  it('loads every keyword past the 1,000-row cap, one page after another', async () => {
    const t = small()
    t.domains.push(domain('big', 'Big', 2, ['Many']))
    for (let i = 0; i < 2300; i++) t.keywords.push(kw('big', 'Many', i, 'Term' + String(i).padStart(4, '0')))
    const { ranges } = install(t)
    const dict = await loadDictionary()
    const big = dict.domains.find((d) => d.slug === 'big')!
    expect(big.sections[0].keywords).toHaveLength(2300)
    expect(dict.domains.reduce((n, d) => n + d.sections.reduce((m, s) => m + s.keywords.length, 0), 0)).toBe(2304)
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('still reads everything when the project cap is lower than a page', async () => {
    const t = small()
    t.domains.push(domain('big', 'Big', 2, ['Many']))
    for (let i = 0; i < 1000; i++) t.keywords.push(kw('big', 'Many', i, 'Term' + String(i).padStart(4, '0')))
    install(t, { cap: 400 })
    const dict = await loadDictionary()
    expect(dict.domains.find((d) => d.slug === 'big')!.sections[0].keywords).toHaveLength(1000)
  })

  it('fails on a short read: the table says more rows than came back', async () => {
    const t = small()
    t.domains.push(domain('big', 'Big', 2, ['Many']))
    for (let i = 0; i < 1500; i++) t.keywords.push(kw('big', 'Many', i, 'Term' + String(i).padStart(4, '0')))
    install(t, { shortAfter: 1000 })
    await expect(loadDictionary()).rejects.toThrow(/short read/i)
  })

  it('fails when a keyword names a section that does not exist, never showing a partial dictionary', async () => {
    const t = small()
    t.keywords.push(kw('back-end', 'Ghost', 0, 'Orphan'))
    install(t)
    await expect(loadDictionary()).rejects.toThrow(/Orphan|Ghost/)
  })

  it('throws the Supabase error as is, so a missing table or a network failure reaches the error state', async () => {
    fakeSupabase.from.mockImplementation(() => {
      const b = { select: () => b, order: () => b, range: () => b, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } }).then(ok) }
      return b
    })
    await expect(loadDictionary()).rejects.toMatchObject({ code: '42P01' })
  })

  it('an empty database (migrated, not seeded) is an empty dictionary, not an error', async () => {
    install({ domains: [], keywords: [] })
    await expect(loadDictionary()).resolves.toEqual({ domains: [] })
  })
})
