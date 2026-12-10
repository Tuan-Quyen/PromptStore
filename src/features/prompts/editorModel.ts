import { refKey, type PromptRef } from '@shared/library'
import { classifyError, toUserMessage } from '@/lib/errors'
import { PromptNotFoundError, type PromptRow } from './api'
import { CONTENT_MAX, type PromptFormValues } from './schema'
import { readVariableMeta, toStoredVariables } from './template/variableMeta'

/** Form values of a stored prompt, or of an empty new one (`categoryId` = the default category, PROM-D20). */
export function toFormValues(row: PromptRow | null, defaultCategoryId: string | null = null): PromptFormValues {
  if (!row) {
    return { title: '', description: '', categoryId: defaultCategoryId, isTemplate: false, content: '', refs: [], variables: [], tags: [] }
  }
  return {
    title: row.title,
    description: row.description,
    categoryId: row.category_id,
    isTemplate: row.is_template,
    content: row.content,
    refs: row.refs ?? [],
    variables: readVariableMeta(row.variables),
    tags: row.tags ?? [],
  }
}

/** Columns of a new prompt: text, refs, tags and variable metadata are saved together (LIB-AC16, PTE-AC18); metadata for names not in the text is dropped here (PTE-E2). Kind is the DB default `prompt`. */
export function toCreateInput(values: PromptFormValues) {
  return {
    title: values.title,
    description: values.description,
    category_id: values.categoryId,
    is_template: values.isTemplate,
    content: values.content,
    refs: values.refs,
    variables: toStoredVariables(values.variables, values.content),
    tags: values.tags,
  }
}

/** Columns an edit sends: only title, description, category_id, is_template, content, refs, variables and tags; never `is_favorite`. */
export function toUpdatePatch(values: PromptFormValues) {
  return {
    title: values.title,
    description: values.description,
    category_id: values.categoryId,
    is_template: values.isTemplate,
    content: values.content,
    refs: values.refs,
    variables: toStoredVariables(values.variables, values.content),
    tags: values.tags,
  }
}

// --- Insert from Library (LIB-AC13-AC15, LIB-E9) --------------------------------------------------------

/**
 * `text` put over the selection `[start, end)` of `content` (the caret when they are equal); the caret lands after
 * it. `null` when the result would pass `CONTENT_MAX` (LIB-E9): nothing is inserted.
 */
export function insertAtSelection(
  content: string,
  start: number,
  end: number,
  text: string,
): { content: string; caret: number } | null {
  const from = Math.max(0, Math.min(start, end, content.length))
  const to = Math.min(content.length, Math.max(start, end))
  if (content.length - (to - from) + text.length > CONTENT_MAX) return null
  return { content: content.slice(0, from) + text + content.slice(to), caret: from + text.length }
}

/** `refs` with `ref` added; the same identity inserted twice stays one chip (design decision, LIB-AC16). */
export function addRef(refs: readonly PromptRef[], ref: PromptRef): PromptRef[] {
  const key = refKey(ref)
  return refs.some((r) => refKey(r) === key) ? [...refs] : [...refs, { type: ref.type, plugin: ref.plugin, name: ref.name }]
}

/** `refs` without `ref`. The text is never touched (LIB-AC18). */
export function removeRef(refs: readonly PromptRef[], ref: PromptRef): PromptRef[] {
  const key = refKey(ref)
  return refs.filter((r) => refKey(r) !== key)
}

export const SAVE_FAILED = "Couldn't save. Your changes are kept."
const NOT_FOUND_ON_SAVE = 'This prompt no longer exists. Your changes are kept.'

/**
 * Error toast text for a failed save (PROM-E7): the mapped message for a failure `errors.ts` knows (network,
 * session, permission), the editor's own copy for the rest; the input is kept in every case.
 */
export function saveErrorMessage(err: unknown): string {
  if (err instanceof PromptNotFoundError) return NOT_FOUND_ON_SAVE
  if (classifyError(err) === 'unknown') return SAVE_FAILED
  return `${toUserMessage(err)} Your changes are kept.`
}
