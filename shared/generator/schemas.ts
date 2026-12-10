import { z } from 'zod'
import { checkFiles, filesToRecord } from './files'
import { LibraryCatalog } from '../library'
import { SafePath } from './safePath'
import { TAG_MAX_LENGTH, normalizeTag } from '../tags'

export const MAX_FILE_CONTENT = 100_000
export const MAX_FILES = 50
export const MAX_INTENT = 4000
export const MAX_MESSAGE = 4000
export const MAX_HISTORY = 100
/** The user's category names sent with a turn; the name limit mirrors CATEGORY_NAME_MAX in src/features/categories/schema.ts. */
export const MAX_CATEGORIES = 100
export const MAX_CATEGORY_NAME = 40
/** PTAG: the user's existing tag names sent with a turn, and the tags a result may suggest. */
export const MAX_TURN_TAGS = 50
export const MAX_RESULT_TAGS = 3

/** A suggestion never fails a turn: tags are normalized, invalid and duplicate ones dropped, the first MAX_RESULT_TAGS kept; not a list reads as absent. Idempotent. */
function toResultTags(v: unknown): unknown {
  if (!Array.isArray(v)) return undefined
  const tags: string[] = []
  for (const raw of v) {
    const tag = typeof raw === 'string' ? normalizeTag(raw) : null
    if (tag !== null && !tags.includes(tag)) tags.push(tag)
  }
  return tags.slice(0, MAX_RESULT_TAGS)
}

/** The steps a turn request can run. */
export const Step = z.enum(['generate', 'refine'])
export type Step = z.infer<typeof Step>

/** Steps a stored message can carry: sessions saved before GNOCL hold `clarify` messages, which are only ever read. */
export const StoredStep = z.enum(['clarify', 'generate', 'refine'])
export type StoredStep = z.infer<typeof StoredStep>

export const GeneratedFile = z.object({
  path: SafePath,
  content: z.string().max(MAX_FILE_CONTENT),
})
export type GeneratedFile = z.infer<typeof GeneratedFile>

export const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Generic shape: any file count. A generator result is a `PromptResult`. */
export const GenerationResult = z.object({
  name: z.string().min(1).max(64).regex(KEBAB_CASE, 'name must be kebab-case'),
  summary: z.string().min(1).max(2000),
  files: z.array(GeneratedFile).min(1).max(MAX_FILES),
  /** One of the turn's category names, or null when none fits; absent in results stored before GCAT. */
  category: z.string().max(MAX_CATEGORY_NAME).nullable().optional(),
  /** Up to 3 suggested tags in normal form (PTAG); absent in results stored before PTAG. */
  tags: z.preprocess(toResultTags, z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_RESULT_TAGS).optional()),
})
export type GenerationResult = z.infer<typeof GenerationResult>

/** Shape of a generator result (used for `--json-schema`): exactly 1 file. Refines: `PromptResult`. */
export const PromptResultShape = GenerationResult.extend({
  files: z.array(GeneratedFile).min(1).max(1),
})

/** PromptResultShape plus everything `checkFiles` enforces (a single file, so no duplicate paths are possible). */
export const PromptResult = PromptResultShape.superRefine((result, ctx) => {
  const check = checkFiles(filesToRecord(result.files))
  if (!check.ok) ctx.addIssue({ code: 'custom', message: check.reason, path: ['files'] })
})
export type PromptResult = z.infer<typeof PromptResult>

/** A model may answer "" where it means nothing (GSPLIT): an empty text reads as null and an empty list entry is dropped, so the turn is not rejected. */
const emptyAsNull = (v: unknown) => (v === '' ? null : v)
const dropEmpty = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x !== '') : v)
/** A nullable text that tolerates "". */
const optionalText = (max: number) => z.preprocess(emptyAsNull, z.string().min(1).max(max).nullable())

/** One Library item chosen by P1: the exact reference text (with arguments), a narrowing line, the item's description. */
export const LibraryPick = z.object({
  reference: z.string().min(1).max(MAX_INTENT),
  narrowing: optionalText(MAX_INTENT),
  item_description: optionalText(MAX_INTENT),
})
export type LibraryPick = z.infer<typeof LibraryPick>

/**
 * GSPLIT P1 (chon-library-item) answer, bridge-internal: keys required, nullable not optional. `items` lists the chosen
 * Library items (one per stage of a multi-stage idea, else at most the one covering the job); [] = none. Bounds are
 * generous so a sane answer is never rejected; "" reads as null and a pick without a reference is dropped.
 */
export const LibraryChoice = z.object({
  items: z.preprocess((v) => (Array.isArray(v) ? v.filter((x) => !(x && typeof x === 'object' && (x as { reference?: unknown }).reference === '')) : v), z.array(LibraryPick).max(20)),
  missing_items: z.preprocess(dropEmpty, z.array(z.string().min(1).max(MAX_INTENT)).max(20)),
  note: optionalText(MAX_INTENT),
})
export type LibraryChoice = z.infer<typeof LibraryChoice>

/** GSPLIT P2 (viet-prompt-spec) answer, bridge-internal: the prompt text and the assumptions made ("" entries are dropped). */
export const PromptSpec = z.object({
  prompt_body: z.string().min(1).max(MAX_FILE_CONTENT),
  assumptions: z.preprocess(dropEmpty, z.array(z.string().min(1).max(MAX_MESSAGE)).max(20)),
})
export type PromptSpec = z.infer<typeof PromptSpec>

export const Message = z.object({
  role: z.enum(['user', 'assistant']),
  step: StoredStep,
  payload: z.json(),
  at: z.string().min(1),
})
export type Message = z.infer<typeof Message>

export const TurnRequest = z.object({
  sessionId: z.uuid(),
  claudeSessionId: z.uuid().nullable(),
  step: Step,
  libraryItems: LibraryCatalog.default([]),
  /** True when the browser left the Library out because the resumed Claude session already holds it; false when an empty list means the Library is empty. */
  libraryResumed: z.boolean().optional(),
  categories: z.array(z.string().min(1).max(MAX_CATEGORY_NAME)).max(MAX_CATEGORIES).optional(),
  /** The user's existing tag names, most used first (PTAG). */
  tags: z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_TURN_TAGS).optional(),
  intent: z.string().min(1).max(MAX_INTENT),
  files: z.array(GeneratedFile).min(1).max(MAX_FILES).optional(),
  message: z.string().min(1).max(MAX_MESSAGE).optional(),
  history: z.array(Message).max(MAX_HISTORY).optional(),
})
export type TurnRequest = z.infer<typeof TurnRequest>

export const CancelRequest = z.object({ sessionId: z.uuid() })
export type CancelRequest = z.infer<typeof CancelRequest>

/** Error codes the bridge puts in `error.code` (ARCHITECTURE § Bridge API). */
export const BRIDGE_ERROR_CODES = [
  'forbidden_host',
  'forbidden_origin',
  'unauthorized',
  'unsupported_media_type',
  'invalid_request',
  'session_busy',
  'schema_violation',
  'session_expired',
  'claude_failed',
  'claude_unavailable',
  'timeout',
  'canceled',
] as const
export type BridgeErrorCode = (typeof BRIDGE_ERROR_CODES)[number]

/** `code` stays a plain string so a client tolerates a code added later. */
export const BridgeErrorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})
export type BridgeErrorBody = z.infer<typeof BridgeErrorBody>
