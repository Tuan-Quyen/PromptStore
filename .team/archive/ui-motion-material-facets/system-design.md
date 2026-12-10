# ui-motion-material-facets — system design

Status: draft

> **Budget:** ≤ 200 lines. Scope here = the data and code side of prompt **tags** (story UIMF). Theme, material and motion (T1–T3) need no design beyond `.team/frontend-design/ui-motion-material-facets.md`. Decision: ADR-0021.

## Approach
- One new column `prompts.tags text[] not null default '{}'` (migration 0007), checked in Postgres by one immutable function, mirrored by Zod. No tags table, no new RLS (owner policies on `prompts` already cover every column).
- Tags are **organising**, like `is_favorite` / `category_id`: `tags` joins the ignored list of `prompts_set_updated_at`, so a tags-only update keeps `updated_at` (list order unchanged).
- Tag chips filter **client-side** over the rows the list already loaded (same model as the designer's derived facets: no request per toggle). Selected tags combine with **AND** (a prompt must carry every selected tag), and AND with category, `view=favorites`, `q` and the other facets.
- Category stays flat (user 2026-12-10 "Tags thay cây"): the category tree, `scopeIds`, `group=` and cascade rename are dropped from this story.
- Tags are not in `search_text` and not searched by `q`; chips are the way to filter by tag.

## Components and files
| Area | Files | Change |
|---|---|---|
| data | `supabase/migrations/0007_prompt_tags.sql` (new), `supabase/rollback/0007_prompt_tags.down.sql` (new), `supabase/tests/prompt_tags.sql` (new, local DB only) | column, check function + constraint, trigger body (§ Contracts) |
| data tests | `supabase/tests/rls.live.test.ts` | 0007 schema probe + tags case (AC2) |
| frontend model | `src/features/prompts/tags.ts` (new, pure) + `tags.test.ts`, `schema.ts` | normalize, limits, counts, match; Zod `tags` field |
| frontend data | `src/features/prompts/{api,keys,hooks,editorModel}.ts` (+ `editorModel.test.ts`) | select/insert/update `tags`; `listTags`; tags query key; invalidation |
| frontend UI | new `src/features/prompts/TagInput.tsx` (+ test); editor Details file; `src/features/generator/SaveToStoreDialog.tsx` | enter/edit tags |
| frontend list | `src/features/prompts/helpers.ts`, `FacetBar.tsx`, `PromptListPage.tsx`, `PromptListPage.test.tsx`, `PromptCard.tsx` | `tag` URL params, chip group with counts, card tags |
| not touched | `bridge/`, `shared/` (GSPLIT), `categories/` tree work, `SelectionBar.tsx` | — |

## Contracts

### DB column (migration 0007)
- `prompts.tags text[] not null default '{}'`, constraint `prompts_tags_check check (public.prompt_tags_valid(tags))`.
- `public.prompt_tags_valid(t text[]) returns boolean`, `language sql immutable`, `set search_path = ''` (pattern of `library_refs_valid`, 0002). True iff:
  - `array_ndims(t) is null or array_ndims(t) = 1`, and `cardinality(t) <= 10`;
  - no null element; every element: `char_length between 1 and 32`, `= lower(el)`, `= normalize(el, NFC)`, matches `^[^,[:space:][:cntrl:]]+( [^,[:space:][:cntrl:]]+)*$` (no comma, no leading/trailing or double space, no control char);
  - no duplicates (`count(distinct el) = cardinality(t)`).
- Violation → Postgres 23514 on `prompts_tags_check` (PostgREST 400). The client validates first; the DB is the backstop. No index (filtering is client-side; add a GIN index only with a server-side tag filter).
- `prompts_set_updated_at`: ignored = 0006's list + `'tags'`. Rest of the body identical to 0006.
- RLS: unchanged. A tag belongs to its prompt, so tags are per owner by construction; there is no shared vocabulary row to leak.

### Normalization (client = `tags.ts`, DB checks the result)
- `normalizeTag(raw): string | null` = `raw.normalize('NFC')` → `toLowerCase()` → every whitespace run to one space → trim; `null` when empty, longer than `TAG_MAX_LENGTH` (32) or containing a comma or control char.
- `addTag(tags, raw)`: normalized, duplicates ignored (first kept, user order kept, no sorting), refused past `TAGS_MAX` (10).
- Input splits on comma and Enter (so "debug, test" adds two). Vietnamese tags allowed ("gỡ lỗi").
- Zod (`schema.ts`): `tags: z.array(z.string()).max(TAGS_MAX, TAGS_TOO_MANY)` plus a refine that each item equals `normalizeTag(item)`; constants live in `tags.ts`, never copied.

### Client API (`src/features/prompts/`)
- `api.ts`: `LIST_COLUMNS` adds `tags` (and `source_session_id`, the designer's From Generator facet); `PromptListItem.tags: string[]`; `PromptInput.tags?: string[]` (omitted = DB default `{}`).
- `api.ts:listTags(): Promise<{ tag: string; count: number }[]>` = `select('tags')` over all the owner's prompts, flattened and counted client-side, sorted count desc then `localeCompare(…, 'vi')`. Used for suggestions in TagInput, independent of the current list view.
- `keys.ts`: `promptKeys.tags = [...PROMPTS_KEY_PREFIX, 'tags']` — outside `lists`, because `useToggleFavorite` reads `key[2]` of every `lists` key as filters.
- `hooks.ts`: `useTagSuggestions()`; `useCreatePrompt`, `useUpdatePrompt`, `useDeletePrompt(s)` also invalidate `promptKeys.tags`.
- `editorModel.ts`: `toFormValues` (`row.tags ?? []`), `toCreateInput`, `toUpdatePatch` send `tags`. `PromptFormValues.tags: string[]`.
- `SaveToStoreDialog`: create sends `tags`; the GLINK update sends `tags` too, the field starting from the linked prompt's tags (`useSessionPrompt` row). The generator never suggests tags (contract.out).

### List filter (URL and counts)
- URL: repeated `tag=<value>` params (`URLSearchParams.getAll('tag')`), each passed through `normalizeTag`, invalid dropped, duplicates dropped; written with `replace`. Sidebar links (`/prompts?category=…`) drop them, as they drop `q`.
- `helpers.ts`: tag parsing lives with the designer's `parseFacets` / `withFacets`; `applyFacets(rows, facets)` keeps a row iff it has every selected tag.
- Chip list = tags of the rows in the current server view (category / favorites / `q`). Count of chip `t` = rows that pass every other active facet and all selected tags and carry `t` ("how many remain if you add it"; for a selected chip = current result size). Selected chips always show, even at 0 (so a stale URL tag can be cleared); unselected chips at 0 are hidden.
- A tag chip toggle clears the card selection (same rule as search). "Clear filters" clears tags with the other facets.
- No server-side tag filter: the list query and its cache key (`PromptFilters`) do not change for tags.

## Data and migrations
| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand | `supabase/migrations/0007_prompt_tags.sql`: create function `prompt_tags_valid` (sql, immutable, empty search_path); add column `tags text[] not null default '{}'` + `prompts_tags_check`; `prompts_set_updated_at` ignores `tags` | functions: pg_proc only. Column: ACCESS EXCLUSIVE on prompts until commit; constant default = catalog-only, the CHECK scans 28 rows once (hosted 2026-12-10): ms; blocks prompt reads/writes for those ms. `lock_timeout 5s` | `supabase/rollback/0007_prompt_tags.down.sql`: 0006 trigger body, drop column (takes the check), drop function; ACCESS EXCLUSIVE, ms; every tag lost |
- Hosted: 0007 APPLIED 2026-12-10 (user OK "Áp lên DB hosted (Recommended)"), migration `20261210170005 0007_prompt_tags`; verified read-only: column `text[] not null default '{}'`, check validated, function immutable with empty search_path, trigger ignores `tags`, 28/28 rows `{}`.
- Preflight (read-only, hosted, before apply): `lower('ĐỖ Ê') = 'đỗ ê'` true, `normalize(U&'go\031B\0303', NFC) = 'gỡ'` true; UTF8, en_US.UTF-8. Same results in Node.
- Release order: apply 0007 BEFORE the build that selects `tags` (else 42703 on every list/get). Builds before it never name the column. Applying to the hosted DB needs the user's separate OK (contract.out), through the connector's `apply_migration`, never `supabase db push` (ARCHITECTURE § Data).
- No backfill (existing rows read `{}`; auto-tagging is out).
- Tests: `supabase/tests/prompt_tags.sql` (local DB only; function rules, RLS, updated_at); live: `rls.live.test.ts` 'schema: migration 0007 applied' + the AC2 case (each limit 23514, null 23502, Vietnamese accepted, 'ĐỖ' refused = collation check).
- up → down → up: not run (no local Postgres: no psql/supabase CLI, Docker daemon off).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Postgres `lower()` / `normalize()` disagree with JS `toLowerCase` / `normalize('NFC')` for some characters (depends on DB collation) — `unverified` for the hosted DB | a tag the client accepts is refused (23514), save fails with the generic error | dba checks `lower('ĐỖ')` and `normalize` on the hosted DB read-only before apply; live test inserts a Vietnamese tag |
| Many distinct tags → chip row too long | cluttered bar | chips only for tags in the current view; designer may cap with "More" |
| Tags typed inconsistently ("test" vs "tests") | split facets | suggestions from `listTags` in TagInput; tag rename/merge is a follow-up |
| Build ships before 0007 is applied | every list/get fails 42703 | release order above; live test 'schema: migration 0007 applied' |
| Ticket file overlap: old T5 owns `api/keys/hooks`; old T4 owns `SaveToStoreDialog` and the editor select | parallel edits collide | pm re-tickets per the plan below (T4, T6 dropped) |

## Rejected alternatives
- `tags` + `prompt_tags` tables — two more RLS tables and same-owner FKs, and a prompt save becomes several non-atomic PostgREST calls (or an RPC); buys global rename and colours nobody asked for.
- `jsonb` array (like `refs`) — `text[]` is typed, maps to `string[]` in supabase-js and is simpler to check.
- Tags in `search_text` — generated-column change rewrites the table and `array_to_string` is not immutable (needs a wrapper); chips already filter by tag.
- OR between selected tags — AND matches every other facet and narrows step by step; OR mostly duplicates "clear and pick another".
- Bulk "Add tag" in SelectionBar — needs an RPC (`array_append` per row) or N read-modify-write updates; not in the contract ACs; follow-up.
- Server-side tag filter (`.contains('tags', …)` + GIN) — the list already loads every row of the view; revisit with pagination.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 (dba) | Migration 0007, rollback, local SQL test; live test: 0007 probe, tags stored per owner (B cannot read or update A's tags), each limit refused 23514 (11 tags, 33 chars, uppercase, edge/double space, comma, duplicate, null element), Vietnamese tag accepted, tags-only update keeps `updated_at`, title update bumps it | `supabase/migrations/0007_prompt_tags.sql`, `supabase/rollback/0007_prompt_tags.down.sql`, `supabase/tests/prompt_tags.sql`, `supabase/tests/rls.live.test.ts` | – | UIMF-AC2 |
| 2 (dev) | Tag model, tests first: `normalizeTag`, `addTag`, `matchesTags`, `tagCounts`, constants; Zod field | `src/features/prompts/tags.ts`, `tags.test.ts`, `schema.ts` | – (parallel with 1) | UIMF-AC1 (unit) |
| 3 (dev) | Data layer: columns, `PromptInput.tags`, `listTags`, `promptKeys.tags`, invalidation, form model | `src/features/prompts/{api,keys,hooks,editorModel,editorModel.test}.ts` | 2 | UIMF-AC1, AC2 (client side) |
| 4 (dev) | `TagInput` (chips, comma/Enter add, Backspace remove, suggestions, limit message) and editor Details wiring | `src/features/prompts/TagInput.tsx`, `TagInput.test.tsx`, the editor Details file | 3; designer spec | UIMF-AC1 |
| 5 (dev) | Save to store: tags field on create and GLINK update | `src/features/generator/SaveToStoreDialog.tsx`, its test | 4 | UIMF-AC1 |
| 6 (dev) | List: `tag` params in `parseFacets`/`withFacets`/`applyFacets`, tag chip group with counts in `FacetBar`, card tags, tests AC1 and AC3 first (= old T5 minus `api/keys/hooks`, minus category tree scope) | `src/features/prompts/helpers.ts`, `FacetBar.tsx`, `PromptListPage.tsx`, `PromptListPage.test.tsx`, `PromptCard.tsx`, `PromptDetailDialog.tsx`, `useToggleFavorite.ts` | 3, T2 (card) | UIMF-AC1, AC3 |
- Parallel: 1 ∥ 2 (∥ T1–T3). 4 and 6 touch different files and can run in parallel after 3; 5 after 4.
- Dropped: T4 (category tree, dialogs, tree selects) and T6 (cascade rename). The flat category select in the editor and Save dialog stays as is.
- Gates: dba (0007), security (new input stored and rendered — React text only, never HTML), qa E2E (AC5 plus tag entry and chips).

## Decision log
- 2026-12-10 · tags = `prompts.tags text[]` with a DB check function, no tags table · simplest atomic save, RLS unchanged; ADR-0021
- 2026-12-10 · normalize NFC + lowercase + single spaces, 1–32 chars, ≤ 10 per prompt, no comma, deduped, user order kept · stable chips; Vietnamese allowed
- 2026-12-10 · tags are organising: tags-only update keeps `updated_at` · same rule as `category_id`; contract AC2
- 2026-12-10 · chips filter client-side, selected tags AND, counts = rows left if added · matches the derived-facet model; no new request
- 2026-12-10 · tags not in `search_text`; bulk tagging, tag rename/merge, generator tag suggestions are follow-ups · contract scope; GSPLIT owns bridge/shared
