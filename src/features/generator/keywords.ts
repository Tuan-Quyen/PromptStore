import type { Dictionary } from '@shared/dictionary'
import type { KeywordsRequest } from '@shared/generator'

/** The dictionary's names by domain, once each: all the keyword step is sent. Never sections, meanings or notes (ADR-0023). */
export function dictionaryNames(dict: Dictionary): KeywordsRequest['dictionary'] {
  return dict.domains.map((d) => {
    const seen = new Set<string>()
    const keywords: string[] = []
    for (const s of d.sections) for (const k of s.keywords) {
      const lower = k.keyword.toLowerCase()
      if (seen.has(lower)) continue
      seen.add(lower)
      keywords.push(k.keyword)
    }
    return { domain: d.name, keywords }
  })
}
