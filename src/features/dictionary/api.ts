import { DictionarySeed, type Dictionary } from '@shared/dictionary'
import { supabase } from '@/lib/supabase'

/** Rows asked per request. The project may cap a response lower; the loop below follows what came back, not this number. */
const PAGE = 1000

type SectionRow = { name: string; position: number }
type CoreRow = { section_name: string; position: number }
type DomainRow = {
  slug: string
  name: string
  group_name: string
  position: number
  dictionary_sections: SectionRow[]
  dictionary_core_links: CoreRow[]
}
type KeywordRow = { domain_slug: string; section_name: string; position: number; keyword: string; meaning: string; note: string }

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position)
/** Names are printable ASCII, so a newline never occurs in one. */
const sectionKey = (domain: string, section: string) => `${domain}\n${section}`

/**
 * Reads the whole dictionary from Supabase (ADR-0023): the structure in one request (32 parents with their sections and
 * core links), then every keyword in pages of 1,000 by the primary key. The next page starts after the rows received, so a
 * lower project cap only means more requests. A page that comes back empty before `count` is reached, a keyword without its
 * section, or a document that fails the seed schema throws: a partial dictionary is never returned. Errors are thrown as
 * Supabase gave them. 0 domains is a valid answer (migrated, not seeded).
 */
export async function loadDictionary(): Promise<Dictionary> {
  const structure = await supabase
    .from('dictionary_domains')
    .select('slug, name, group_name, position, dictionary_sections(name, position), dictionary_core_links(section_name, position)')
    .order('position')
  if (structure.error) throw structure.error
  const domainRows = (structure.data ?? []) as unknown as DomainRow[]

  const keywords: KeywordRow[] = []
  let total = Infinity
  while (keywords.length < total) {
    const page = await supabase
      .from('dictionary_keywords')
      .select('domain_slug, section_name, position, keyword, meaning, note', { count: 'exact' })
      .order('domain_slug')
      .order('keyword')
      .range(keywords.length, keywords.length + PAGE - 1)
    if (page.error) throw page.error
    const rows = (page.data ?? []) as unknown as KeywordRow[]
    total = page.count ?? rows.length
    if (rows.length === 0 && keywords.length < total) {
      throw new Error(`Dictionary short read: got ${keywords.length} of ${total} keywords`)
    }
    keywords.push(...rows)
  }
  if (domainRows.length === 0) return { domains: [] }

  const bySection = new Map<string, KeywordRow[]>()
  for (const row of keywords) {
    const key = sectionKey(row.domain_slug, row.section_name)
    bySection.set(key, [...(bySection.get(key) ?? []), row])
  }
  const used = new Set<string>()
  const domains = byPosition(domainRows).map((d) => ({
    slug: d.slug,
    name: d.name,
    group: d.group_name,
    core: byPosition(d.dictionary_core_links).map((c) => c.section_name),
    sections: byPosition(d.dictionary_sections).map((s) => {
      const key = sectionKey(d.slug, s.name)
      used.add(key)
      return {
        name: s.name,
        keywords: byPosition(bySection.get(key) ?? []).map(({ keyword, meaning, note }) => ({ keyword, meaning, note })),
      }
    }),
  }))
  for (const [key, rows] of bySection) {
    if (!used.has(key)) throw new Error(`Dictionary keyword "${rows[0].keyword}" is in section "${rows[0].section_name}", which does not exist`)
  }

  const counts = {
    domains: domains.length,
    sections: domains.reduce((n, d) => n + d.sections.length, 0),
    coreLinks: domains.reduce((n, d) => n + d.core.length, 0),
    keywords: keywords.length,
  }
  // The seed schema is the one shape check: groups, ASCII names, no empty section, core links that name real Core sections.
  return { domains: DictionarySeed.parse({ counts, domains }).domains }
}
