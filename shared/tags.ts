/** Prompt tag rule shared by the browser and the generator result schema (UIMF, ADR-0021, PTAG): the limits and the normal form. The DB check `prompt_tags_valid` is the backstop. */

export const TAGS_MAX = 10
export const TAG_MAX_LENGTH = 32

// Control characters and invisible format characters (\p{Cf}: zero-width space, joiner, BOM, bidi marks).
// eslint-disable-next-line no-control-regex -- the point is to find control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u

/** TAGU: tags describe how the prompt is used. One task tag (what it does) plus up to two domain tags (where). Lowercase, hyphenated, each valid per `normalizeTag`. */
export const TAG_TASKS = [
  'build', 'debug', 'fix', 'test', 'review', 'refactor', 'optimize', 'explain', 'brainstorm',
  'design', 'docs', 'deploy', 'migrate', 'plan', 'research', 'write',
] as const
export const TAG_DOMAINS = [
  'front-end', 'back-end', 'database', 'api', 'devops', 'security', 'mobile', 'ui-ux', 'data', 'ai', 'infra', 'media',
] as const

export type TagProblem = 'empty' | 'too-long' | 'control'

/** Normal form (NFC, lowercase, one space between words, trimmed) or why the text is not a tag. A comma is a separator, handled by `splitTags` first. */
export function checkTag(raw: string): { tag: string } | { problem: TagProblem } {
  const tag = raw.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()
  if (tag === '') return { problem: 'empty' }
  // Code points, as the DB counts characters.
  if ([...tag].length > TAG_MAX_LENGTH) return { problem: 'too-long' }
  if (tag.includes(',') || CONTROL.test(tag)) return { problem: 'control' }
  return { tag }
}

/** The tag in its normal form, or `null` when it cannot be one (empty, over 32 characters, comma or control character). */
export function normalizeTag(raw: string): string | null {
  const result = checkTag(raw)
  return 'tag' in result ? result.tag : null
}
