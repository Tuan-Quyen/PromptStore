# ADR 0021 — Prompt tags are a checked text[] column on prompts; tags only organise

Status: accepted (as built, 2026-12-11) · Date: 2026-12-10 · Story: UIMF

> Owner: **team-architect**. File: `.team/adr/ADR-0021-prompt-tags-text-array.md`. Detail: `.team/archive/ui-motion-material-facets/system-design.md` § Contracts. Built: `supabase/migrations/0007_prompt_tags.sql`, `src/features/prompts/tags.ts`.

## Context
- User 2026-12-10: "có thể thêm tags và có danh sách tags chip như phần library"; chose "Tags thay cây": category stays flat, sub-types (debug, frontend, test…) become free-form tags.
- One admin user, 27 prompts (hosted, 2026-12-10); the list loads every row of a view, so chip filters can run client-side.
- Every prompt write goes through PostgREST from the browser; a save must stay one atomic request.
- Limits are declared in Zod and mirrored by DB checks (ARCHITECTURE § Conventions).

## Decision
- `prompts.tags text[] not null default '{}'` checked by `public.prompt_tags_valid` (≤ 10 tags; each 1–32 chars, lowercase, NFC, single inner spaces, no comma; no duplicates). RLS unchanged.
- `tags` is an organising column: `prompts_set_updated_at` ignores it, like `is_favorite` and `category_id`.
- Not in `search_text`; no index until a server-side tag filter exists.

## Alternatives
| Option | Why not |
|---|---|
| `tags` + `prompt_tags` tables | 2 more RLS tables and same-owner FKs; saves become multi-request or need an RPC; global rename not asked for |
| `jsonb` array (like `refs`) | untyped elements; `text[]` maps to `string[]` and is simpler to check |
| Tags in `search_text` | table rewrite; `array_to_string` is not immutable; chips already filter |

## Consequences
- Good: one column, atomic save, no policy change, easy rollback (drop column).
- Bad: renaming or merging a tag means updating every prompt that has it (no vocabulary row); case/NFC rules must agree between JS and the DB collation (verified on hosted 2026-12-10 preflight: `lower('ĐỖ Ê')`, `normalize(…, NFC)` match Node).
- As built: 0007 applied to hosted 2026-12-10 (remote version 20261210170005); live tests 24/24 2026-12-11. Drift: the client (`tags.ts:normalizeTag`) also refuses invisible format chars (`\p{Cf}`), stricter than the DB regex; harmless (DB stays the backstop). No other drift.
