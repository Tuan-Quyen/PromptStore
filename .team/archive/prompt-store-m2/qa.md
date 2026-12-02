Verdict: PASS · r3 · retest (typecheck, lint green; npm test 3 of 3 full runs 69 files / 1118 tests green; QA suites 19/19 green; F1-F5 verified) · not-run: live DB ACs, AC49 focus ring, AC50 no-h-scroll, AC13/AC16-DB/AC19-DB/AC22-DB

# prompt-store-m2 â€” QA

> Owner: **team-qa**. Pre-check of milestone PROM-M2 (PROM-T7..T10), tier T2. Static review of ACs and designs, then the plan and RTM. Execution run on T7-T10 (built). Evidence: developer unit/component tests (named below) plus QA integration over the real route table.
> Findings live in `.team/items/prompt-store.json`; referenced here by title until IDs are assigned.

## Scope and plan
- Tier: T2 â€” deleting and rewriting stored data (category delete moves prompts, prompt delete), DB-enforced invariants (ADR-0005), first-login seeding.
- Planning: fully plannable; every RTM row is runnable once the code exists.
- ACs: AC9-12, 14-22a, 38a (editor view), 48-50, 53 (M2 part); E5-E9, E10, E11, E20 Â· scope out: AC13/AC16-DB/AC19-DB/AC22-DB/AC22a-DB (live DB, user-run), builder, generator, export (M3-M5).
- Platforms: jsdom 1024 logical only; live viewport 1024 and 1920 wide only if the app can start (see Environment).
- Environment, data, tools: Vitest unit project (jsdom) + RTL + user-event + `createMemoryRouter` + `Providers` from `src/app`; fakes only (`src/features/auth/fakeSupabase.ts` plus a QA table fake, below). `.env` never read; no cloud call.
- QA fake (written at execution): `src/features/prompts/qaFakeDb.ts`, a chainable `from(table)` over in-memory rows: `eq`, `ilike`, `or` (splits on top-level commas), `order`, count/head select, writes, `single/maybeSingle`, deferred resolution, injected `{code,message}` errors.
- Fake DB invariants: unique lower(btrim(name)); system row refuses delete/rename (`P0001 system_category_protected`); category delete moves prompts to the system row; `rpc('ensure_default_categories')` inserts the 6 only when empty.
- Patched data: the fake models DB triggers in JS; it proves the app's behaviour against the documented DB contract, never the DB itself (`supabase/tests/rls.live.test.ts` and R2 stay the user's).
- Live UI: no Supabase here; an optional check needs a local mock PostgREST/GoTrue at the network boundary (patched data, labelled) and fake `VITE_*` in the shell.
- If the app cannot start, the AC49 focus ring and AC50 no-h-scroll checks go to `notRun`.
- Entry: clean code review of T7-T10 Â· `npm run typecheck`, `lint`, `test` green Â· M1 suites unchanged (`router.test.tsx` must not break when `Layout` starts calling `rpc`/`from`: `fakeSupabase.rpc` returns `undefined` today).
- Exit: every AC above checked or listed `notRun` Â· no open blocking finding Â· suite green Â· no skipped or weakened test.

## Static review (spec issues)
- F-seed: verified fixed. D16 + system-design Â§ Seeding + ARCHITECTURE:48 agree: `ensureDefaults` gates `list()` and "Add category"; failure â†’ "Couldn't set up categories" + [Retry], no empty state with [Add category]. "Other" always exists in an app-made set.
- F-files: verified fixed for save. D17 + Â§ Editor save + ARCHITECTURE Save result agree: edit existing files only, `content = mainContent(kind, files)` from `src/features/prompts/mainContent.ts` (not `shared/`), set index format fixed, `null` â†’ `content` omitted.
- F-copy: verified fixed. DESIGN D18 + State matrix (S-Editor files) + system-design Â§ Editor save (line 86) agree: kind `prompt` copies the Content field as shown; multi-file kinds copy saved `content`, Copy disabled with "Save changes first" while dirty; card Copy copies stored `content`.
- Drift (non-blocking, owner architect): ADR-0005 lines 14/16 still say `security invoker` / `BEFORE UPDATE OR DELETE`; system-design Â§ Data is already correct (I5).
- Drift (non-blocking, owner pm): PROM-T13 Files lists only `shared/generator`, but system-design row 8 has T13 move `mainContent` and edit `src/features/prompts/{mainContent,PromptEditorPage}`; items note says pm will add it.
- Search (non-blocking): `search_text = lower(title || ' ' || content)` lets a query span the title/content boundary although AC17 says "title or content". DB-level, not testable with fakes.
- Still unspecified (non-blocking, tests avoid them): `?category=<id>` while seed failed (categories never load: spinner or error?); editor Category select when categories are unavailable; kind `prompt` badge; AC7 from an API 401 (only `AuthProvider` events are specified).
- Also unspecified: set row with an empty non-main file body (D17 message covers the main file only); kind `prompt` row with 2+ files (`mainContent` null: content edit breaks the invariant); query cache after sign-out/in (`staleTime: Infinity` seed).
- Settled by D19-D21 (now tested): new prompt category, favorites beats category, `q` trim and write timing, rename to own name, A-Z rule, delete-prompt failure copy, count failure.
- Unicode (non-blocking): UI limits count UTF-16 units, DB `char_length` counts code points; boundary tests use ASCII only.

## Risks, ranked (depth)
1. Data loss on category delete or Other protection (AC22, AC22a, E20): deepest; DB contract fake + UI + error mapping + live R2/rls (user).
2. Optimistic star (AC15, AC16, E6): out-of-order responses leave server and UI different; a stale editor save overwrites `is_favorite`.
3. First-login seeding (AC19): wrong order (list before RPC), double call under `StrictMode`, call before admin gate (AC4: no data request).
4. Name integrity (AC20, AC21, E10, M1 dba F5): untrimmed names reach the DB.
5. Search literal handling (E9) with PostgREST `or` comma/quote splitting.
6. Editor validation and error paths (AC10, E5, E7, E8), multi-file view (AC38a).
7. Accessibility and states (AC48-50): per-screen loading/empty/error, labels, dialogs.

## Execution
- Entry (retest after fix round 1): `npm run typecheck`, `npm run lint` clean. `npm test` run 3 times in a row: 69 files / 1118 tests green each time (F2 flake gone; r2 failed 5 of 9).
- QA files: `src/features/categories/lifecycle.qa.test.tsx` (10 pass), `src/features/prompts/flow.qa.test.tsx` (8 pass; F1, F3, F4, F5 now green), harness `src/features/prompts/qaHarness.tsx`. Patched data at the `supabase.from/rpc` boundary (developer table fakes + count shim); the fake proves app behaviour against the DB contract only.
- DB contract read against `0001_init.sql` (read only): names, RPC, trigger messages (`system_category_protected`, P0001), unique `lower(btrim(name))` (23505), kind list incl. `set`, `user_id default auth.uid()`, list/row columns, `updated_at` trigger ignoring `is_favorite`/`category_id`: all match what the app and fakes assume. UI limits and JS `trim()` are stricter than DB `btrim`/`char_length`: safe direction.
- F4 docs check: PostgREST docs state `*` is an alias of `%` in like/ilike; fix maps typed `*` to `_`. Not run live.

## Findings
- F1 verified: `flow.qa.test.tsx::F1 ... direct visit to /prompts/new, save, Back: lands on the list` green.
- F2 verified: `router.test.tsx` "List -> New prompt -> save -> list" green in 3 of 3 full `npm test` runs.
- F3 verified: `flow.qa.test.tsx::F3 ... Save after the delete does not send the deleted category id` green.
- F4 verified, residual non-blocking: `toIlike` sends a typed `*` as `_` (PostgREST has no literal `*`). E9 names `%`, `_`, `,` and quotes, not `*`, so AC17/E9 hold; `a*b` can also match `a-b` (one character, never "anything"; pinned in `searchPattern.test.ts`). Filed as an ISSUES row.
- F5 verified: `flow.qa.test.tsx::F5 ... the form stays on screen while the saved row loads` green.

## RTM
Status: pass = developer or QA test green; notRun = needs live DB/UI.

| Condition | Source | Test (file::name) | Status |
|---|---|---|---|
| Seed once after admin gate, list after; not for refused account | AC19, AC4 | categories/lifecycle.qa::AC19+AC4 (3 tests); CategorySidebar.test::seeds once, StrictMode; router.test::calls the seed RPC once | pass |
| Seed idempotent in DB, concurrent logins | AC19 | live DB | notRun |
| Seed failure Retry, no list, "+" disabled | AC19, D16 | CategorySidebar.test::seed failure | pass |
| Create trimmed, picker, duplicate | AC20, E10, F5(M1) | lifecycle.qa::create "  Design  "; CategorySidebar.test::create | pass |
| Rename trimmed, chips and picker follow, duplicate | AC21, E10 | lifecycle.qa::rename x2; CategorySidebar.test::rename | pass |
| Delete count text, move to Other, none lost | AC22 | lifecycle.qa::delete with 3 prompts; CategorySidebar.test::delete | pass (DB move: notRun live) |
| Active filter deleted resets to All | E20 | lifecycle.qa::active filter with a search | pass |
| Other no menu, delete/rename refused, message | AC22a | lifecycle.qa::Other; CategorySidebar.test::Other is protected | pass (DB trigger: notRun live) |
| Error mapping | AC20, AC22a, AC7 | lib/errors.test.ts | pass |
| Sidebar states, single aria-current | AC48 | CategorySidebar.test::states, links; router.test::Categories group | pass |
| List order, star payload only is_favorite | AC16 | PromptListPage.test::list order, favorite toggle; flow.qa::saving a starred prompt | pass (updated_at DB: notRun) |
| Optimistic star, revert, race | AC15, E6 | PromptListPage.test::favorite toggle (10) | pass |
| Search debounce, empty state, literals | AC17, E9 | PromptListPage.test::search; flow.qa::LIKE metacharacters | pass (PostgREST: notRun live; `*` sent as `_`, F4 residual) |
| Filters in URL, unknown category, no flash | AC18, D1 | PromptListPage.test::filters in the URL | pass |
| No category, empty states, loading, error | E11, AC48 | PromptListPage.test::list, states | pass |
| Card copy | AC14 | PromptListPage.test::copy | pass |
| Create, validation, update payload | AC9, AC10, AC11, E5 | PromptEditorPage.test::create, edit | pass (timestamps: notRun live) |
| Save errors, two tabs | E7, E8 | PromptEditorPage.test::edit | pass |
| Delete prompt, template copy | AC12 | PromptEditorPage.test::delete; PromptListPage.test::delete | pass (AC13 FK: notRun live) |
| Not found, load error | AC48 | PromptEditorPage.test::load states | pass |
| Dirty guard, Ctrl+S, Back | FL3, D3 | PromptEditorPage.test::unsaved-changes; flow.qa::unsaved edits + sidebar link | pass (F1 verified) |
| Multi-file view, save, copy | AC38a, D17, D18 | PromptEditorPage.test::multi-file kinds | pass |
| New prompt category default | D20 | flow.qa::control New prompt in a category; PromptListPage.test::filters | pass |
| Tests + typecheck + lint | AC53 | `npm test` | pass (3 of 3 runs, 1118 tests) |
| Keyboard order, labels, dialogs | AC49 | developer a11y tests | pass jsdom; focus ring notRun |
| No horizontal scroll 1024-1920, two panes | AC50 | none in jsdom | notRun |
