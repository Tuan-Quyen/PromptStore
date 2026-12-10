import { z } from 'zod'
import { checkFiles, filesToRecord } from './files'
import { LibraryCatalog } from '../library'
import { SafePath } from './safePath'

export const MAX_FILE_CONTENT = 100_000
export const MAX_FILES = 50
export const MAX_INTENT = 4000
export const MAX_MESSAGE = 4000
export const MAX_FREE_TEXT = 2000
export const MAX_ANSWERS = 4
export const MAX_QUESTIONS = 4
export const MAX_HISTORY = 100
/** The user's category names sent with a turn; the name limit mirrors CATEGORY_NAME_MAX in src/features/categories/schema.ts. */
export const MAX_CATEGORIES = 100
export const MAX_CATEGORY_NAME = 40

export const Step = z.enum(['clarify', 'generate', 'refine'])
export type Step = z.infer<typeof Step>

const shortId = z.string().min(1).max(64)

export const Option = z.object({ id: shortId, label: z.string().min(1).max(200) })

export const Question = z
  .object({
    id: shortId,
    text: z.string().min(1).max(1000),
    options: z.array(Option).min(2).max(6),
    recommendedOptionId: shortId,
  })
  .refine((q) => q.options.some((o) => o.id === q.recommendedOptionId), {
    message: 'recommendedOptionId must be one of the option ids',
    path: ['recommendedOptionId'],
  })
  .refine((q) => new Set(q.options.map((o) => o.id)).size === q.options.length, {
    message: 'option ids must be unique',
    path: ['options'],
  })
export type Question = z.infer<typeof Question>

export const ClarifyResponse = z.object({
  summary: z.string().min(1).max(2000),
  assumptions: z.array(z.string().max(500)).max(10),
  questions: z.array(Question).max(MAX_QUESTIONS),
})
export type ClarifyResponse = z.infer<typeof ClarifyResponse>

/** Free-text answers are UI-only: they travel to the bridge in `freeText`. */
export const Answer = z.object({
  questionId: shortId,
  optionId: shortId.nullable(),
  freeText: z.string().max(MAX_FREE_TEXT).nullable(),
})
export type Answer = z.infer<typeof Answer>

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

export const Message = z.object({
  role: z.enum(['user', 'assistant']),
  step: Step,
  payload: z.json(),
  at: z.string().min(1),
})
export type Message = z.infer<typeof Message>

export const TurnRequest = z.object({
  sessionId: z.uuid(),
  claudeSessionId: z.uuid().nullable(),
  step: Step,
  libraryItems: LibraryCatalog.default([]),
  categories: z.array(z.string().min(1).max(MAX_CATEGORY_NAME)).max(MAX_CATEGORIES).optional(),
  intent: z.string().min(1).max(MAX_INTENT),
  answers: z.array(Answer).max(MAX_ANSWERS).optional(),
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
