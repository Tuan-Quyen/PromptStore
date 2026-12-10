import { TAGS_MAX } from './tags'

/** Tags to add and remove on every selected prompt; both already normalized (`tags.ts:addTags`). */
export type TagEdit = { add: readonly string[]; remove: readonly string[] }

export type TagEditResult = { tags: string[]; changed: boolean; overLimit: boolean }

/**
 * One prompt's tags after an edit: `remove` out first, then each `add` it lacks appended in the given order (user
 * order kept, never sorted). A result past `TAGS_MAX` leaves the prompt as it was (`overLimit`, not `changed`):
 * all or nothing per prompt.
 */
export function applyTagEdit(rowTags: readonly string[], edit: TagEdit): TagEditResult {
  const tags = rowTags.filter((tag) => !edit.remove.includes(tag))
  for (const tag of edit.add) if (!tags.includes(tag)) tags.push(tag)
  if (tags.length > TAGS_MAX) return { tags: [...rowTags], changed: false, overLimit: true }
  const changed = tags.length !== rowTags.length || tags.some((tag, i) => tag !== rowTags[i])
  return { tags, changed, overLimit: false }
}
