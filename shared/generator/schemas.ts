import { z } from 'zod'
import { checkFiles, filesToRecord, MAX_FILE_CONTENT } from './files'
import { LinkRefs } from '../library'
import { KeywordPick, pickKey } from '../dictionary'
import { SafePath } from './safePath'
import { TAG_MAX_LENGTH, normalizeTag } from '../tags'

export const MAX_FILES = 50
export const MAX_INTENT = 4000
export const MAX_MESSAGE = 4000
export const MAX_HISTORY = 100
/** The user's category names sent with a turn; the name limit mirrors CATEGORY_NAME_MAX in src/features/categories/schema.ts. */
export const MAX_CATEGORIES = 100
export const MAX_CATEGORY_NAME = 40
/** PTAG: the user's existing tag names sent with a turn, and the tags a result may suggest. */
/** DICT: keywords and linked items a turn may carry (ADR-0023). */
export const MAX_KEYWORDS = 12
export const MAX_LINKS = 5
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

/** A model may answer "" where it means nothing (GSPLIT): an empty list entry is dropped, so the turn is not rejected. */
const dropEmpty = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x !== '') : v)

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

/**
 * I18, request side only: stored rows are read with `Message`, so an old session always opens. Largest payload the app creates, every
 * character escaped to 6 (\u0001): one file 6 x MAX_FILE_CONTENT (600,000) + MAX_MESSAGE or MAX_INTENT (24,000) + summary (12,000) +
 * keywords, links, names, category and tags (< 10,000) = under 650,000. `at` is an ISO time (at most 27).
 */
export const MAX_HISTORY_PAYLOAD = 1_000_000
export const MAX_HISTORY_AT = 64
const HistoryMessage = Message.extend({
  payload: Message.shape.payload.refine((p) => JSON.stringify(p).length <= MAX_HISTORY_PAYLOAD, {
    message: `larger than ${MAX_HISTORY_PAYLOAD} characters as JSON`,
  }),
  at: Message.shape.at.max(MAX_HISTORY_AT, `longer than ${MAX_HISTORY_AT} characters`),
})

export const TurnRequest = z.object({
  sessionId: z.uuid(),
  claudeSessionId: z.uuid().nullable(),
  step: Step,
  /** Keywords chosen for this idea (shape only: step K already checked them against the names it was sent, ADR-0023). */
  keywords: z
    .array(KeywordPick)
    .max(MAX_KEYWORDS)
    .refine((k) => new Set(k.map(pickKey)).size === k.length, { message: 'duplicate keyword' })
    .optional(),
  /** Installed skills, plugins and MCP servers matched to this idea: identity only, no description. */
  links: LinkRefs.optional(),
  categories: z.array(z.string().min(1).max(MAX_CATEGORY_NAME)).max(MAX_CATEGORIES).optional(),
  /** The user's existing tag names, most used first (PTAG). */
  tags: z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_TURN_TAGS).optional(),
  intent: z.string().min(1).max(MAX_INTENT),
  files: z.array(GeneratedFile).min(1).max(MAX_FILES).optional(),
  message: z.string().min(1).max(MAX_MESSAGE).optional(),
  history: z.array(HistoryMessage).max(MAX_HISTORY).optional(),
})
export type TurnRequest = z.infer<typeof TurnRequest>

/** Step K bounds (ADR-0023): the dictionary names the browser sends. Today 32 domains, 1,299 names. */
export const MAX_KEYWORD_DOMAINS = 64
export const MAX_NAMES_PER_DOMAIN = 400
export const MAX_NAMES_TOTAL = 3000
/** Most entries Claude may answer for step K; generous, the route keeps only the valid first MAX_KEYWORDS. */
const MAX_CHOICE_ENTRIES = 30

/** Step K request: the idea and the dictionary's names by domain, never sections, meanings or notes. */
export const KeywordsRequest = z.strictObject({
  sessionId: z.uuid(),
  intent: z.string().min(1).max(MAX_INTENT),
  dictionary: z
    .array(
      z.strictObject({
        domain: KeywordPick.shape.domain,
        keywords: z.array(KeywordPick.shape.keyword).max(MAX_NAMES_PER_DOMAIN),
      }),
    )
    .max(MAX_KEYWORD_DOMAINS)
    .refine((d) => d.reduce((n, x) => n + x.keywords.length, 0) <= MAX_NAMES_TOTAL, { message: `more than ${MAX_NAMES_TOTAL} names` }),
})
export type KeywordsRequest = z.infer<typeof KeywordsRequest>

/** Step K answer to the browser: 0 to 12 checked picks. */
export const KeywordsResponse = z.object({ keywords: z.array(KeywordPick).max(MAX_KEYWORDS) })
export type KeywordsResponse = z.infer<typeof KeywordsResponse>

/** What Claude answers in step K (bridge-internal). Free strings: the route keeps only the pairs that were sent. */
export const KeywordChoice = z.object({
  keywords: z.array(z.object({ domain: z.string().max(200), keyword: z.string().max(200) })).max(MAX_CHOICE_ENTRIES),
})
export type KeywordChoice = z.infer<typeof KeywordChoice>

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
