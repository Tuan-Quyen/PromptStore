import { TAGS_MAX, TAG_MAX_LENGTH, checkTag, normalizeTag } from '@shared/tags'

/** Prompt tags (UIMF, ADR-0021): the limits and the normal form live in `shared/tags.ts` (also used by the generator result schema); re-exported here. */
export { TAGS_MAX, TAG_MAX_LENGTH, normalizeTag }

export const TAG_TOO_LONG = `Use ${TAG_MAX_LENGTH} characters or fewer for a tag.`
export const TAG_CONTROL_CHAR = "Tags can't contain that character."
export const TAGS_LIMIT = `A prompt can have up to ${TAGS_MAX} tags. Remove one to add another.`
export const TAG_DUPLICATE = (tag: string) => `"${tag}" is already added.`

export const TAGS_SAVE_REFUSED = "Couldn't save the tags. Check them and try again."

/** True when the database refused the row on a check (23514): for a prompt save, the tags check (`prompt_tags_valid`). */
export function isTagsRefused(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23514'
}

/** Pasted or typed text cut at commas; empty pieces dropped. Pieces are not normalized yet. */
export function splitTags(input: string): string[] {
  return input.split(',').filter((piece) => piece.trim() !== '')
}

export type AddTagResult = { tags: string[]; error?: string }

/** `tags` with `raw` added: normalized, user order kept, never sorted. A refused tag leaves the list as it was and says why; blank input is ignored. */
export function addTag(tags: readonly string[], raw: string): AddTagResult {
  const result = checkTag(raw)
  if ('problem' in result) {
    if (result.problem === 'empty') return { tags: [...tags] }
    return { tags: [...tags], error: result.problem === 'too-long' ? TAG_TOO_LONG : TAG_CONTROL_CHAR }
  }
  if (tags.includes(result.tag)) return { tags: [...tags], error: TAG_DUPLICATE(result.tag) }
  if (tags.length >= TAGS_MAX) return { tags: [...tags], error: TAGS_LIMIT }
  return { tags: [...tags, result.tag] }
}

/** `addTag` for every comma-separated piece of `input`; the pieces that fit are kept and the first error is reported. */
export function addTags(tags: readonly string[], input: string): AddTagResult {
  let current = [...tags]
  let error: string | undefined
  for (const piece of splitTags(input)) {
    const next = addTag(current, piece)
    current = next.tags
    error ??= next.error
  }
  return error ? { tags: current, error } : { tags: current }
}

/** True when the row carries every selected tag (AND); no selection matches all. */
export function matchesTags(rowTags: readonly string[], selected: readonly string[]): boolean {
  return selected.every((tag) => rowTags.includes(tag))
}

/** Rows per tag, most used first, then A-Z in Vietnamese order. */
export function tagCounts(rows: ReadonlyArray<{ tags: readonly string[] }>): { tag: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const row of rows) for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi'))
}
