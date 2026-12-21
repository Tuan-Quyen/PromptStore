import { z } from 'zod'

/** Dictionary (DICT, ADR-0023): reference data in Supabase, never bundled. This module holds the shape of the seed file (under supabase/seed) and pure functions that take the loaded dictionary. It carries no data. */

export const DICTIONARY_GROUPS = ['Technical', 'Product and management', 'Data and AI', 'Creative and content', 'Business'] as const
export const CORE_SLUG = 'core-technical'
export const KEYWORD_MAX = 64
export const TEXT_MAX = 500

const ascii = (max: number) => z.string().min(1).max(max).regex(/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/, 'printable ASCII, trimmed')
const text = z.string().refine((s) => s.trim() === s && s.length >= 1 && s.length <= TEXT_MAX, `1 to ${TEXT_MAX} characters, trimmed`)
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)

const Keyword = z.strictObject({ keyword: ascii(KEYWORD_MAX), meaning: text, note: text })
const Section = z.strictObject({ name: ascii(KEYWORD_MAX), keywords: z.array(Keyword).min(1) })
/** `core`: names of Core technical sections this domain shares. Array order is display order everywhere. */
const Domain = z.strictObject({
  slug,
  name: ascii(KEYWORD_MAX),
  group: z.enum(DICTIONARY_GROUPS),
  core: z.array(z.string()),
  sections: z.array(Section).min(1),
})

export type DictionaryKeyword = z.infer<typeof Keyword>
export type DictionarySection = z.infer<typeof Section>
export type DictionaryDomain = z.infer<typeof Domain>
/** The loaded dictionary, as the browser assembles it from the tables. */
export type Dictionary = { domains: DictionaryDomain[] }

export const DictionarySeed = z
  .strictObject({
    counts: z.strictObject({ domains: z.number().int(), sections: z.number().int(), coreLinks: z.number().int(), keywords: z.number().int() }),
    domains: z.array(Domain).min(1),
  })
  .superRefine((seed, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
    const counts = {
      domains: seed.domains.length,
      sections: seed.domains.reduce((n, d) => n + d.sections.length, 0),
      coreLinks: seed.domains.reduce((n, d) => n + d.core.length, 0),
      keywords: seed.domains.reduce((n, d) => n + d.sections.reduce((m, s) => m + s.keywords.length, 0), 0),
    }
    for (const key of ['domains', 'sections', 'coreLinks', 'keywords'] as const) {
      if (seed.counts[key] !== counts[key]) fail(`counts.${key} is ${seed.counts[key]}, the document has ${counts[key]}`)
    }
    if (new Set(seed.domains.map((d) => d.slug)).size !== seed.domains.length) fail('duplicate domain slug')
    if (new Set(seed.domains.map((d) => d.name)).size !== seed.domains.length) fail('duplicate domain name')
    const coreDomain = seed.domains.find((d) => d.slug === CORE_SLUG)
    const coreSections = new Set(coreDomain?.sections.map((s) => s.name))
    for (const d of seed.domains) {
      if (d.slug === CORE_SLUG && d.core.length > 0) fail('Core technical cannot link to itself')
      for (const c of d.core) if (!coreSections.has(c)) fail(`${d.name}: core link "${c}" is not a Core technical section`)
      if (new Set(d.core).size !== d.core.length) fail(`${d.name}: duplicate core link`)
      if (new Set(d.sections.map((s) => s.name)).size !== d.sections.length) fail(`${d.name}: duplicate section name`)
      const seen = new Set<string>()
      for (const s of d.sections) for (const k of s.keywords) {
        const key = k.keyword.toLowerCase()
        if (seen.has(key)) fail(`${d.name}: keyword "${k.keyword}" repeats`)
        seen.add(key)
      }
    }
  })
export type DictionarySeed = z.infer<typeof DictionarySeed>

export function toDictionary(seed: DictionarySeed): Dictionary {
  return { domains: seed.domains }
}

/** A keyword the Generator chose, with the domain it belongs to (the same term can live in two domains with different meanings). Shape only here: the keyword step checks membership against the names it was sent, the bridge has no dictionary (ADR-0023). */
export const KeywordPick = z.strictObject({ domain: ascii(KEYWORD_MAX), keyword: ascii(KEYWORD_MAX) })
export type KeywordPick = z.infer<typeof KeywordPick>

/** Identity of a pick: domain + keyword, ignoring case. */
export const pickKey = (p: KeywordPick) => `${p.domain.toLowerCase()}|${p.keyword.toLowerCase()}`

export type KeywordHit = { domain: string; section: string; keyword: string; meaning: string; note: string }

/** Keyword search (not meanings): substring, ignoring case; names that start with the query come first, then dictionary order. */
export function searchKeywords(dict: Dictionary, query: string): KeywordHit[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  const starts: KeywordHit[] = []
  const inside: KeywordHit[] = []
  for (const d of dict.domains) for (const s of d.sections) for (const k of s.keywords) {
    const lower = k.keyword.toLowerCase()
    if (!lower.includes(q)) continue
    ;(lower.startsWith(q) ? starts : inside).push({ domain: d.slug, section: s.name, ...k })
  }
  return [...starts, ...inside]
}
