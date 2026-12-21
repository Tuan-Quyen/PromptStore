import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DictionarySeed, KeywordPick, searchKeywords, toDictionary, type Dictionary } from './dictionary'

const root = path.resolve(import.meta.dirname, '..')
const seedPath = path.join(root, 'supabase/seed/dictionary.json')
const seed = DictionarySeed.parse(JSON.parse(readFileSync(seedPath, 'utf8')))
const dict = toDictionary(seed)

const ASCII = /^[\x20-\x7e]+$/
const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i
const keywords = seed.domains.flatMap((d) => d.sections.flatMap((s) => s.keywords))

describe('dictionary seed (DICT-AC1)', () => {
  it('32 domains, Core technical first in Technical, every keyword has a Vietnamese meaning and only meanings are Vietnamese', () => {
    expect(seed.domains).toHaveLength(32)
    expect(seed.domains[0]).toMatchObject({ name: 'Core technical', slug: 'core-technical', group: 'Technical', core: [] })
    expect(seed.counts).toEqual({ domains: 32, sections: 167, coreLinks: 121, keywords: 1299 })
    expect(keywords).toHaveLength(1299)
    for (const k of keywords) {
      expect(k.meaning.trim(), k.keyword).not.toBe('')
      expect(k.meaning, k.keyword).toMatch(VIETNAMESE)
      expect(k.note.trim(), k.keyword).not.toBe('')
      expect(k.note.length, k.keyword).toBeLessThanOrEqual(500)
      expect(k.meaning.length, k.keyword).toBeLessThanOrEqual(500)
    }
    for (const d of seed.domains) {
      expect(d.name, d.name).toMatch(ASCII)
      expect(d.group, d.name).toMatch(ASCII)
      for (const s of d.sections) {
        expect(s.name, s.name).toMatch(ASCII)
        for (const k of s.keywords) {
          expect(k.keyword, k.keyword).toMatch(ASCII)
          expect(k.keyword.length, k.keyword).toBeLessThanOrEqual(64)
        }
      }
    }
  })

  it('groups run Technical, Product and management, Data and AI, Creative and content, Business with Core technical first', () => {
    const order: string[] = []
    for (const d of seed.domains) if (order.at(-1) !== d.group) order.push(d.group)
    expect(order).toEqual(['Technical', 'Product and management', 'Data and AI', 'Creative and content', 'Business'])
  })

  it('slugs are unique, lowercase and hyphenated; names are unique and the 11 old Vietnamese names are English', () => {
    const slugs = seed.domains.map((d) => d.slug)
    expect(new Set(slugs).size).toBe(32)
    expect(new Set(seed.domains.map((d) => d.name)).size).toBe(32)
    for (const d of seed.domains) expect(d.slug).toBe(d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))
    expect(slugs).toContain('qa-and-testing')
    expect(slugs).toContain('finance-and-accounting')
  })

  it('no keyword repeats inside a domain, and every core link names a real Core technical section', () => {
    const coreSections = new Set(seed.domains[0]!.sections.map((s) => s.name))
    for (const d of seed.domains) {
      const seen = new Set<string>()
      for (const s of d.sections) for (const k of s.keywords) {
        const key = k.keyword.toLowerCase()
        expect(seen.has(key), d.name + ': ' + k.keyword).toBe(false)
        seen.add(key)
      }
      for (const c of d.core) expect(coreSections.has(c), d.name + ' -> ' + c).toBe(true)
    }
  })

  it('the board corrections win: Adobe XD, Zeplin, Realm and Combine come from defs', () => {
    const find = (n: string) => keywords.find((k) => k.keyword === n)
    for (const n of ['Adobe XD', 'Zeplin', 'Realm', 'Combine']) expect(find(n), n).toBeDefined()
  })

  it('no runtime source imports the seed file, so no copy ships in a build', () => {
    const hits: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist' || name === '__snapshots__') continue
        const p = path.join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && readFileSync(p, 'utf8').includes('seed/dictionary')) hits.push(p)
      }
    }
    for (const d of ['src', 'shared', 'bridge/src']) walk(path.join(root, d))
    // The seed script (T8, scripts/) is the only reader and is not a runtime source.
    expect(hits).toEqual([])
  })

  it('rejects a seed whose counts do not match, an unknown field or a non-ASCII keyword', () => {
    const good = JSON.parse(readFileSync(seedPath, 'utf8'))
    expect(DictionarySeed.safeParse({ ...good, counts: { ...good.counts, keywords: 1298 } }).success).toBe(false)
    expect(DictionarySeed.safeParse({ ...good, extra: 1 }).success).toBe(false)
    const bad = structuredClone(good)
    bad.domains[1].sections[0].keywords[0].keyword = 'Thư viện'
    expect(DictionarySeed.safeParse(bad).success).toBe(false)
    const unknownCore = structuredClone(good)
    unknownCore.domains[1].core = ['No such section']
    expect(DictionarySeed.safeParse(unknownCore).success).toBe(false)
    expect(DictionarySeed.safeParse({ counts: { domains: 0, sections: 0, coreLinks: 0, keywords: 0 }, domains: [] }).success).toBe(false)
  })
})

describe('searchKeywords', () => {
  it('matches a substring ignoring case, prefix matches first, with domain and meaning', () => {
    const hits = searchKeywords(dict, 'thread')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0]!.keyword.toLowerCase().startsWith('thread')).toBe(true)
    expect(hits.every((h) => h.keyword.toLowerCase().includes('thread'))).toBe(true)
    expect(hits[0]).toMatchObject({ domain: expect.any(String), section: expect.any(String), meaning: expect.any(String), note: expect.any(String) })
  })

  it('an empty or blank query finds nothing and a missing term finds nothing', () => {
    expect(searchKeywords(dict, '')).toEqual([])
    expect(searchKeywords(dict, '   ')).toEqual([])
    expect(searchKeywords(dict, 'zzzqqq')).toEqual([])
  })

  it('does not search meanings', () => {
    const d: Dictionary = { domains: [{ slug: 'a', name: 'A', group: 'Technical', core: [], sections: [{ name: 'S', keywords: [{ keyword: 'Alpha', meaning: 'chứa beta', note: 'x' }] }] }] }
    expect(searchKeywords(d, 'beta')).toEqual([])
  })
})

describe('KeywordPick (domain + keyword)', () => {
  const pick = { domain: 'Core technical', keyword: 'React' }
  it('accepts domain and keyword, each 1 to 64 printable ASCII characters with no space at either end', () => {
    expect(KeywordPick.safeParse(pick).success).toBe(true)
    expect(KeywordPick.safeParse({ domain: 'a'.repeat(64), keyword: 'C++' }).success).toBe(true)
    for (const bad of [
      { ...pick, keyword: '' },
      { ...pick, keyword: ' React' },
      { ...pick, keyword: 'React ' },
      { ...pick, keyword: 'a'.repeat(65) },
      { ...pick, keyword: 'a\nb' },
      { ...pick, keyword: 'Thư viện' },
      { ...pick, domain: '' },
      { ...pick, domain: ' Core' },
      { ...pick, domain: 'a'.repeat(65) },
      { ...pick, domain: 'Core' + String.fromCharCode(0x200b) },
      { keyword: 'React' },
      { domain: 'Core technical' },
      { ...pick, meaning: 'x' },
    ]) expect(KeywordPick.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    expect(KeywordPick.safeParse('React').success).toBe(false)
  })
})

describe('keywords that live in two domains', () => {
  it('the seed has keywords in more than one domain, so a pick names its domain', () => {
    const domainsOf = new Map<string, Set<string>>()
    for (const d of seed.domains) for (const s of d.sections) for (const k of s.keywords) {
      const key = k.keyword.toLowerCase()
      domainsOf.set(key, (domainsOf.get(key) ?? new Set()).add(d.slug))
    }
    expect([...domainsOf.values()].filter((v) => v.size > 1).length).toBeGreaterThan(100)
  })
})
