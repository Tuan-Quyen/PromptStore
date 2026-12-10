import { z } from 'zod'
import { LIBRARY_MAX_REFS, type PromptRef } from '@shared/library'
import { normalizeTag, TAGS_LIMIT, TAGS_MAX } from './tags'
import { collapseLineBreaks, VARIABLE_META_MAX, type VariableMetaEntry } from './template/variableMeta'

export const TITLE_MAX = 200
export const DESCRIPTION_MAX = 500
export const CONTENT_MAX = 100_000

/** What the editor form holds. `categoryId` null = "No category" (PROM-E11). `refs` are the Library references (LIB-AC16). */
export type PromptFormValues = {
  title: string
  description: string
  categoryId: string | null
  isTemplate: boolean
  content: string
  refs: PromptRef[]
  /** Hint and Example per variable name, as entries (never an object keyed by name, see variableMeta.ts). */
  variables: VariableMetaEntry[]
  /** Normalized, unique, at most `TAGS_MAX`, in the order the user gave them (UIMF). */
  tags: string[]
}

export const TITLE_REQUIRED = 'Title is required'
export const TITLE_TOO_LONG = 'Use 200 characters or fewer'
export const DESCRIPTION_TOO_LONG = 'Use 500 characters or fewer'
export const CONTENT_REQUIRED = 'Content is required'
export const CONTENT_TOO_LONG = 'Use 100,000 characters or fewer'
export const REFS_TOO_MANY = `Use ${LIBRARY_MAX_REFS} references or fewer`
export const TAGS_INVALID = 'Check the tags: each must be unique, lowercase and 1 to 32 characters.'
export const VARIABLE_META_TOO_LONG = `Use ${VARIABLE_META_MAX} characters or fewer`

const metaText = z
  .string()
  // Line breaks count as the one space they become on save (PTE-E10).
  .refine((text) => collapseLineBreaks(text).length <= VARIABLE_META_MAX, VARIABLE_META_TOO_LONG)

const schema = z.object({
  // Trimmed: the DB checks `btrim(title)`, and the trimmed value is what is stored (as for category names).
  title: z.string().trim().min(1, TITLE_REQUIRED).max(TITLE_MAX, TITLE_TOO_LONG),
  description: z.string().max(DESCRIPTION_MAX, DESCRIPTION_TOO_LONG),
  categoryId: z.string().nullable(),
  isTemplate: z.boolean(),
  // Blank = refused, as the DB does with `btrim`; at most 100,000 characters, counted as typed (PROM-AC10, E5).
  content: z
    .string()
    .refine((text) => text.trim() !== '', CONTENT_REQUIRED)
    .refine((text) => text.length <= CONTENT_MAX, CONTENT_TOO_LONG),
  // Chips are never validated against the text (LIB-AC18); the count and shape limits are the DB's (LIB-AC16).
  refs: z
    .array(z.object({ type: z.enum(['command', 'skill', 'mcp']), plugin: z.string(), name: z.string() }))
    .max(LIBRARY_MAX_REFS, REFS_TOO_MANY),
  // At most 200 characters each (PTE-AC17); the error lands on `variables.<i>.hint|example`.
  variables: z.array(z.object({ name: z.string(), hint: metaText, example: metaText })),
  // The field normalizes as it adds; this is the guard so the DB check (23514) is never the first to refuse (UIMF-AC1).
  tags: z
    .array(z.string().refine((tag) => normalizeTag(tag) === tag, TAGS_INVALID))
    .max(TAGS_MAX, TAGS_LIMIT)
    .refine((tags) => new Set(tags).size === tags.length, TAGS_INVALID),
})

/** Editor rules (PROM-AC10, E5): one body for every prompt (LIB-AC25). */
export const promptFormSchema = schema
