import { CORE_SLUG, DICTIONARY_GROUPS, searchKeywords, type Dictionary, type DictionaryDomain, type DictionaryKeyword } from '@shared/dictionary'

export type DomainGroup = { name: string; domains: DictionaryDomain[] }
export type ResultGroup = { domain: DictionaryDomain; keywords: (DictionaryKeyword & { section: string })[] }

export const keywordCount = (d: DictionaryDomain) => d.sections.reduce((n, s) => n + s.keywords.length, 0)

/** Domains by group in the board's order; inside a group, the dictionary's own order (Core technical first). */
export function groupDomains(dict: Dictionary): DomainGroup[] {
  return DICTIONARY_GROUPS.map((name) => ({ name: name as string, domains: dict.domains.filter((d) => d.group === name) })).filter((g) => g.domains.length > 0)
}

/** The domain named by `?domain=`; anything unknown (or none) is Core technical, then the first domain. */
export function pickDomain(dict: Dictionary, slug: string | null): DictionaryDomain {
  return dict.domains.find((d) => d.slug === slug) ?? dict.domains.find((d) => d.slug === CORE_SLUG) ?? dict.domains[0]
}

/** Search hits grouped by domain in dictionary order; a keyword in two domains shows under each with its own meaning. */
export function groupResults(dict: Dictionary, query: string): { groups: ResultGroup[]; total: number } {
  const hits = searchKeywords(dict, query)
  const groups: ResultGroup[] = []
  for (const d of dict.domains) {
    const keywords = hits.filter((h) => h.domain === d.slug).map(({ keyword, meaning, note, section }) => ({ keyword, meaning, note, section }))
    if (keywords.length > 0) groups.push({ domain: d, keywords })
  }
  return { groups, total: hits.length }
}

/** "1 shared core and 31 domains, 1,299 keywords." (counts come from the loaded data). */
export function describeCounts(dict: Dictionary): string {
  const core = dict.domains.some((d) => d.slug === CORE_SLUG)
  const keywords = dict.domains.reduce((n, d) => n + keywordCount(d), 0)
  const others = dict.domains.length - (core ? 1 : 0)
  return `${core ? '1 shared core and ' : ''}${others} domain${others === 1 ? '' : 's'}, ${keywords.toLocaleString('en-US')} keywords.`
}
