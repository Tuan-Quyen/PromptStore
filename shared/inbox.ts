import { z } from 'zod'

/*
 * Prompt inbox: drafts that a local tool (a Claude Code session via `npm run prompt:send`) hands to the bridge.
 * The bridge holds no Supabase credentials, so drafts wait in the inbox until the admin saves them from the app
 * (RLS applies there). Limits mirror the `prompts` table checks in 0001_init.sql.
 */

export const INBOX_MAX_DRAFTS_PER_REQUEST = 50
export const INBOX_MAX_PENDING = 500
export const INBOX_MAX_INTENT = 4000

const trimmedMin1 = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => s.trim().length > 0, 'must not be blank')

export const InboxDraftInput = z.object({
  title: trimmedMin1(200),
  description: z.string().max(500).default(''),
  content: trimmedMin1(100_000),
  /** Category name; the app matches it case-insensitively, unknown → no category. */
  category: z.string().max(40).optional(),
  isTemplate: z.boolean().default(false),
})
export type InboxDraftInput = z.infer<typeof InboxDraftInput>

export const InboxDraft = InboxDraftInput.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  source: z.enum(['import', 'generated']),
  /** The request a generated draft came from. */
  intent: z.string().max(INBOX_MAX_INTENT).optional(),
})
export type InboxDraft = z.infer<typeof InboxDraft>

/** POST /api/inbox: ready drafts (import) or an intent the bridge's Claude turns into one draft. */
export const InboxSendRequest = z.union([
  z.object({ drafts: z.array(InboxDraftInput).min(1).max(INBOX_MAX_DRAFTS_PER_REQUEST) }).strict(),
  z
    .object({
      intent: trimmedMin1(INBOX_MAX_INTENT),
      category: z.string().max(40).optional(),
    })
    .strict(),
])
export type InboxSendRequest = z.infer<typeof InboxSendRequest>

/** What the bridge's Claude must return for an intent (validated again with Zod). */
export const InboxGenerated = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(500),
  category: z.string().max(40),
  isTemplate: z.boolean(),
  content: z.string().min(1).max(100_000),
})
export type InboxGenerated = z.infer<typeof InboxGenerated>

function toPlain(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'throw' }) as Record<string, unknown>
  delete json.$schema
  return json
}

export const inboxGeneratedJsonSchema = toPlain(InboxGenerated)
