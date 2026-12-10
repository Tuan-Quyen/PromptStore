# prompts-tag-assist — system design

Status: draft

> Story PTAG. Owner: team-architect. UI flows and copy: `.team/frontend-design/prompts-tag-assist.md` (designer). No DB schema or RPC change; no ADR (nothing hard to reverse: one optional result field, client-only bulk writes).

## Approach
- **Generator tags** mirror GCAT exactly: the turn sends the user's existing tag names (`TurnRequest.tags`), the result carries `tags?: string[]`, the step that already picks `category` (P3 dong-goi-ket-qua; and refine, which returns a whole result) also picks tags. The schema normalizes and caps tags instead of rejecting, so a bad tag never fails a turn (422) and old stored results still parse.
- **One normalizer**: `normalizeTag` and the tag limits move from `src/features/prompts/tags.ts` to `shared/tags.ts` so the result schema, the dialog and the editor use the same rule; `tags.ts` re-exports them (no caller changes).
- **Bulk add/remove** is client-side: one fresh `select id, tags` of the selected ids, then one `update({ tags })` per prompt whose tags change. Tags are an organising column (ADR-0021: `prompts_set_updated_at` ignores `tags`, `0007_prompt_tags.sql:79-82`), so `updated_at` and list order stay. Trade-off chosen: not atomic and N requests (fine for one admin, ~27 prompts) in exchange for no migration/RPC.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/tags.ts` (new), `src/features/prompts/tags.ts` | move `TAGS_MAX`, `TAG_MAX_LENGTH`, `normalizeTag` (+ private `check`, `CONTROL`) to shared; `tags.ts` imports and re-exports them, keeps the messages, `addTag(s)`, `tagCounts`, `matchesTags` |
| shared | `shared/generator/schemas.ts` | `MAX_TURN_TAGS`, `MAX_RESULT_TAGS`, `TurnRequest.tags`, `GenerationResult.tags` (see Contracts); `jsonSchema.ts` unchanged (regenerates from the shape) |
| bridge | `bridge/src/prompts/shared.ts`, `generate.ts`, `refine.ts`, `bridge/src/routes/generator.ts` | `tagsBlock`, `TAGS_NOTICE`, a `"tags"` line in `packageRules` and `resultRules`; P3 and refine get the block; `runGenerate` passes `req.tags` to `buildPackagePrompt` |
| generator UI | `src/features/generator/catalog.ts`, `useGeneratorSession.ts`, `ResultView.tsx`, `SaveToStoreDialog.tsx` | `toTagNames` / `loadTagNames`; turn sends `tags`; `ResultView` passes `tags={result.tags}`; dialog prefills Tags on a new save |
| prompts data | `src/features/prompts/bulkTags.ts` (new), `api.ts`, `hooks.ts` | pure `applyTagEdit`; `api.ts:editTagsMany`; `hooks.ts:useEditTagsMany` (cache patch + `promptKeys.tags` invalidation) |
| prompts UI | `src/features/prompts/BulkTagsDialog.tsx` (new), `PromptListPage.tsx`, `src/components/SelectionBar.tsx` | "Tags" action on the selection bar opens the dialog; layout and copy per designer |

## Contracts
- **`shared/tags.ts`**: `normalizeTag(raw: string): string | null`, `TAGS_MAX`, `TAG_MAX_LENGTH` — behaviour identical to today's `src/features/prompts/tags.ts:normalizeTag` (NFC, lowercase, single spaces, trimmed; null if empty, > 32 code points, comma, `\p{Cc}`/`\p{Cf}`). Existing `tags.test.ts` must pass unchanged.
- **`TurnRequest.tags`** (optional): `z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_TURN_TAGS)`; `MAX_TURN_TAGS = 50`. Absent or `[]` = no tag block, no suggestion. Over the bounds → 400 `invalid_request` (as `categories`).
- **`GenerationResult.tags`** (optional, so results stored before PTAG parse): `z.preprocess(toResultTags, z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_RESULT_TAGS)).optional()`, `MAX_RESULT_TAGS = 3`.
  - `toResultTags(v)`: not an array → `undefined`; else each string through `normalizeTag`, non-strings and `null`s dropped, duplicates dropped (first kept), first 3 kept. Idempotent, so re-parsing a stored message (`machine.ts:parseMessages` → `PromptResult`) gives the same list. Never a schema violation.
  - JSON Schema (`generationJsonSchema`) shows `tags` as an optional string array (preprocess precedent: `LibraryChoice`); the bridge re-validates with Zod.
- **Bridge prompt** (P3 `buildPackagePrompt`, refine `buildRefinePrompt`):
  - `tagsBlock(tags)` → data block `existing_tags` (JSON array) or null when empty.
  - `TAGS_NOTICE` (only with the block): set "tags" to 0–3 tags for the prompt's topic; use a tag from existing_tags, character for character, whenever one fits; add a new tag only for a main aspect none covers; [] when nothing fits.
  - Rule line in `packageRules` / `resultRules` (always, also with no block): each tag lowercase, 1–3 words, ≤ 32 characters, no comma; new tags are short English technical terms (like existing ones: `debug`, `frontend`, `code review`), an explicit exception to `OUTPUT_LANGUAGE_RULE`'s Vietnamese prose. No block → prompt may still suggest new tags (a user with no tags gets suggestions too).
  - P1 and P2 unchanged; tags never enter a resumed session's block digest (P3 is a fresh session, ADR-0020; refine sends the block every turn like `categories`).
- **Client tag list**: `catalog.ts:toTagNames(rows)` = `rows.map(r => r.tag)` already sorted by count (`tags.ts:tagCounts`), names failing `normalizeTag` or `!== normalized` skipped, first `MAX_TURN_TAGS`. `loadTagNames(client)` = `client.fetchQuery({ queryKey: promptKeys.tags, queryFn: listTags, staleTime: 30_000 })` → `toTagNames`; `[]` on failure (turn still runs). `useGeneratorSession.ts:182` adds `tags` next to `categories` (both turns: generate and refine).
- **`SaveToStoreDialog`** new prop `tags?: readonly string[] | null` (the result's suggestion).
  - Start value: `editedTags ?? linked?.tags ?? suggested`, where `suggested` = the prop re-normalized (`normalizeTag`, dedupe, ≤ 3; defence for a caller that bypassed the schema).
  - New save (no linked prompt): Tags field shows the suggestions, removable/editable like any tag; saved as `input.tags`. Linked prompt: its own tags win; suggestions are not merged (the user curated them). Comment at `SaveToStoreDialog.tsx:119` ("the generator never suggests tags") is replaced.
- **`bulkTags.ts:applyTagEdit(rowTags, edit)`**, `edit = { add: string[]; remove: string[] }` (both already normalized by the dialog through `tags.ts:addTags`):
  - result tags = `rowTags` minus `remove`, then each `add` not present appended in the given order (user order kept, never sorted).
  - returns `{ tags, changed: boolean, overLimit: boolean }`; `overLimit` when the result has > `TAGS_MAX` → that prompt is **not changed at all** (all-or-nothing per prompt, easy to explain; the dialog reports the count).
- **`api.ts:editTagsMany(ids, edit)`** → `Promise<{ updated: {id, tags}[]; unchanged: string[]; overLimit: string[]; failed: string[] }>`; never throws for a per-prompt failure.
  1. Fresh read: `select('id, tags').in('id', chunk)` per 100 ids (`chunkedDelete.ts:DELETE_CHUNK`); a chunk read error → its ids `failed`; an id not returned (gone / RLS) → `failed`.
  2. Per prompt, sequential: `applyTagEdit`; `!changed` → `unchanged` (no request); `overLimit` → `overLimit`; else `update({ tags }).eq('id', id).select('id, tags').maybeSingle()` — only `tags` in the patch (no `updated_at` bump). Error (incl. 23514 `prompt_tags_valid`) or no row → `failed`.
- **`hooks.ts:useEditTagsMany()`**: `mutationFn: ({ ids, edit }) => editTagsMany(ids, edit)`; `onSuccess`: for each cached `promptKeys.lists` entry, replace `tags` of the `updated` rows in place (order untouched; no list refetch, like `useDeletePrompts`), then invalidate `promptKeys.tags`. `promptKeys.detail` needs nothing (`usePrompt` has `gcTime: 0`).
- **UI contract to designer**: selection stays after apply (designer decides); rows that leave the current tag facet after a remove simply disappear from the view, selection of hidden ids is pruned to visible ones; result toast reports updated / unchanged / over-limit / failed counts.

## Data and migrations
none — `prompts.tags` and its check exist (0007); the trigger already ignores `tags`.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Not atomic: a failure mid-way leaves some prompts tagged | partial result | per-prompt outcome reported; re-running the same edit is idempotent (`unchanged`) |
| Another tab edits a prompt's tags between the fresh read and the write | that edit lost (last write wins) | read is immediately before each write batch; one admin user; same as PROM-E8 elsewhere |
| N sequential requests for a large selection | slow (≈ 100 ms each, unverified) | today ~27 prompts; a concurrency pool or RPC later if it hurts |
| Model ignores the optional `tags` key or invents many | no or noisy suggestions | prompt rule + schema caps at 3; user edits before save; category precedent (optional key) works — `unverified` for tags until the qa live check |
| Model writes Vietnamese tags despite the rule | mixed vocabulary | rule names the exception explicitly; user can edit; flag in qa live check |

## Rejected alternatives
- One Postgres RPC `edit_prompt_tags(ids, add, remove)` — atomic and one request, but a migration (story out: schema changes) and a new security surface for ~27 rows.
- One PostgREST `update().in('id', ids)` — each row needs its own array; PATCH cannot express `array_append`/`array_remove`.
- Reuse the list cache's tags instead of a fresh read — a stale tab would overwrite newer tags.
- Suggest tags in P2 (spec writer) — P2 stays focused on the body (ADR-0020); P3 already owns classification (category).
- Reject a result with > 3 or invalid tags (strict schema) — would 422 a whole turn for a cosmetic field.
- Merge suggestions into a linked prompt's tags — would silently change curated tags on update.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| PTAG-T1 | Shared normalizer + result/turn tag contract | `shared/tags.ts` (new), `src/features/prompts/tags.ts`, `shared/generator/schemas.ts`, `shared/generator/schemas.test.ts` | – | `shared/generator/schemas.test.ts::a generation result may carry up to 3 normalized tags` |
| PTAG-T2 | Bridge: tag block + rules in P3 and refine | `bridge/src/prompts/shared.ts`, `generate.ts`, `refine.ts`, `generate.test.ts`, `refine.test.ts`, `bridge/src/routes/generator.ts`, `generator.test.ts` | T1 | supports AC3, AC5 (unit: block present only with tags; P3 gets `req.tags`) |
| PTAG-T3 | Generator client: send tags, prefill Save dialog | `src/features/generator/catalog.ts`, `tests/core/catalog.test.ts`, `useGeneratorSession.ts`, `ResultView.tsx`, `SaveToStoreDialog.tsx`, `SaveToStoreDialog.test.tsx`, `tests/result/SaveToStoreDialog.test.tsx` | T1 | `src/features/generator/SaveToStoreDialog.test.tsx::suggested tags prefill the Tags field on a new save and stay editable` |
| PTAG-T4 | Bulk tag data layer | `src/features/prompts/bulkTags.ts` (new) + `bulkTags.test.ts`, `api.ts`, `api.test.ts`, `hooks.ts`, `fakePromptsDb.ts` (if the page test needs tag updates) | – (reads `tags.ts` exports, which T1 keeps) | unit for AC1, AC2 |
| PTAG-T5 | Bulk tag UI | `src/features/prompts/BulkTagsDialog.tsx` (new) + test, `PromptListPage.tsx`, `PromptListPage.test.tsx`, `src/components/SelectionBar.tsx`, `SelectionBar.test.tsx` | T4, designer spec | `PromptListPage.test.tsx::bulk add tags applies to every selected prompt and keeps the list order`, `::bulk remove tags removes only the chosen tags from the selected prompts` |
| PTAG-T6 | Live check (qa gate, no code): bulk-tag 2 prompts, generate + save with suggested tags, macOS Reduce motion on → no animation | – | T2, T3, T5 | AC5 |

- Parallel groups: {T1, T4} → {T2, T3, T5} → T6. Files are disjoint across tickets (T1 alone touches `tags.ts`; T4 alone `api.ts`/`hooks.ts`; T5 alone `PromptListPage.tsx`/`SelectionBar.tsx`).
- Reduced-motion: no code planned; a defect found in T6 becomes a fix ticket (owner by file: `src/styles/motion.css` → developer).

## Decision log
- 2026-12-11 · Tags suggested in P3 and refine, mirroring GCAT; turn sends ≤ 50 existing tags by count · P3 already classifies; P2 stays body-only (ADR-0020)
- 2026-12-11 · `GenerationResult.tags` normalizes, dedupes and caps at 3 instead of rejecting; optional · a cosmetic field must not fail a turn; old results parse
- 2026-12-11 · `normalizeTag` moves to `shared/tags.ts` · schema and UI must share one rule
- 2026-12-11 · New suggested tags are short lowercase English; existing tags reused verbatim · existing vocabulary is English (debug, frontend, test); explicit exception to GVIET prose rule
- 2026-12-11 · Bulk tags = fresh select + per-prompt `update({tags})`, all-or-nothing per prompt at the 10-tag limit · no migration/RPC (story out); organising column keeps `updated_at`
