# dictionary-generator — system design

Status: revised 2026-12-20: keywords are a private checklist for P2 (T16); the Generator chooses keywords and links itself (replaces Q1a). Storage, Q2a, Q3a, Q4a unchanged

> Story DICT: `.team/stories/DICT.json`. Boards and defs: `.team/research/dictionary-generator/`. Frontend: `.team/frontend-design/dictionary-generator.md`.
> ADR: `.team/adr/ADR-0023-generator-links-and-keywords-no-catalog.md` (amends ADR-0020, supersedes proposed ADR-0017).

## Approach
- **The dictionary lives in Supabase** (user 2026-12-19: "dictionary phải lưu ở supabase chứ."): four read-only reference tables shared by every signed-in user. No app build carries a copy, not even as a fallback.
- The source in the repo is `supabase/seed/dictionary.json`. A script sends it to a service-role-only function that replaces the whole dictionary in one transaction.
- The browser reads it with supabase-js: one cached query shared by `/dictionary` and the Generator.
- **The Generator stops sending the Library catalog**: P1 (ADR-0020) is removed, generate = P2 → P3. The bridge prepends one call line per link.
- **The user types one idea and presses Generate; nothing to pick.** A new Claude step (K) runs first and chooses domains and keywords from the dictionary's names.
- Code then matches installed items against the idea and the chosen keywords. The existing generate turn follows with both.
- K never blocks: no dictionary, a failure or a timeout means generate runs without keywords.
- The bridge has no dictionary and no Supabase credentials (ADR-0004): the browser sends it the names with each K request.
- Chosen keywords and links live in the generate user message payload (`generator_sessions.messages`): no migration. Generator stays bridge-only (ADR-0009).
- Trade-off (storage): content changes without a release; the dictionary needs sign-in, network, a migration and a seed run.
- Trade-off (K): one more Claude call per new idea (3 instead of 2) so a user who knows no technical terms still gets a specific prompt.

## Components and files
| Area | Files | Change |
|---|---|---|
| seed source | `supabase/seed/dictionary.json` | new: the whole dictionary; read only by the seed script and tests |
| shared | `shared/dictionary.ts` (+test) | `DictionarySeed`, `Dictionary`, `KeywordPick`, `searchKeywords`; `findKeywords` is removed (only the picker used it) |
| data | `supabase/migrations/0008_dictionary.sql`, `supabase/rollback/0008_dictionary.down.sql`, `supabase/tests/{dictionary.sql,rls.live.test.ts}` | tables, RLS, grants, `replace_dictionary` |
| scripts | `scripts/{seedDictionary,dictionarySeed}.ts` (+`dictionarySeed.test.ts`), `package.json`, `scripts/verifyDist.ts` (+test) | `npm run dictionary:seed`; dist gate on dictionary data |
| dictionary | `src/features/dictionary/**` | `api.ts`, `keys.ts`, `hooks.ts`, page and parts |
| app | `src/app/{router.tsx,navigation.ts}` (+tests), icon via `scripts/genIcons.ts` | `/dictionary` and nav item in both builds |
| shared generator | `shared/generator/{schemas,jsonSchema}.ts`, `shared/library.ts` (+tests) | built: `keywords`, `links`, `callLine`; new: `KeywordsRequest`, `KeywordsResponse`, `KeywordChoice` |
| bridge | `bridge/src/prompts/{keywords,shared,index}.ts`, `bridge/src/routes/generator.ts` (+tests) | new step K and its route; two notices reworded; `/turn` unchanged |
| generator | `src/features/generator/**`, `src/lib/bridge.ts` | K, then link matching, inside the first turn; keywords sent and stored, never shown; pickers removed |

## Contracts
### Seed document (`shared/dictionary.ts:DictionarySeed`, strict Zod)
- `{ counts: { domains, sections, coreLinks, keywords }, domains: Domain[] }`; `Domain = { slug, name, group, core: string[], sections: { name, keywords: { keyword, meaning, note }[] }[] }`. Array order is display order.
- Measured on the board: 32 domains, 167 sections, 121 core links, 1,299 keywords; every link names a real Core section; names, sections and keywords are ASCII; no keyword repeats inside a domain.
- Groups in order: Technical, Product and management, Data and AI, Creative and content, Business. Core technical is the first domain of Technical, with `core: []`.
- Slug = lowercase name, other characters to `-` (32 unique, e.g. `qa-and-testing`); it is the frontend's `?domain=` value.
- One-time conversion: structure and English names from the board's `D`; texts from `defs/out1-6.json` (`m` → meaning, `i` → note). The 11 Vietnamese `defs` domain names map to the board's English names (100% keyword overlap).
- Where `defs` and the board differ (notes of Realm, Combine, Adobe XD, Zeplin), `defs` wins.

### Read path (browser)
- `src/features/dictionary/api.ts:loadDictionary(): Promise<Dictionary>`:
  1. Structure: `dictionary_domains` with embedded `dictionary_sections` and `dictionary_core_links` (32 parents, 320 rows in all: under any 1,000-row cap).
  2. Keywords: flat select from `dictionary_keywords`, `{ count: 'exact' }`, ordered by `domain_slug, keyword` (the primary key), `.range(offset, offset + 999)`.
     Next offset = rows received so far, until it equals `count`: 2 requests today, and still right if the project's cap is lower.
  3. Assemble by `position`. A page with 0 rows before `count`, or a keyword without its section, throws: a partial dictionary is never shown.
- `hooks.ts:dictionaryQuery`: key `['dictionary']`, `staleTime` and `gcTime` Infinity, no refetch on focus or reconnect, default retry. Memory only; a reload picks up a new seed. Mounted under `RequireAdmin`, so nothing is read before sign-in.
- Same code on local and hosted. The hosted CSP already allows the pinned Supabase host; no bridge call.

| State | Page | Generator |
|---|---|---|
| Loading | skeleton | K waits for it, at most 10 s |
| Error (network, missing table, short read, bad shape) | ErrorState + Retry (`refetch`) | generate runs without keywords |
| Empty (0 domains: migrated, not seeded) | EmptyState "The dictionary is empty" | generate runs without keywords |
| Session expired | existing sign-in redirect | same |

### Step K: `POST /api/generator/keywords` (bridge, same guards as `/turn`)
- Request `KeywordsRequest { sessionId, intent, dictionary: { domain, keywords: string[] }[] }`. Names only, built from the cached dictionary query; never sections, meanings or notes.
  - Bounds: ≤ 64 domains, ≤ 400 names each, ≤ 3,000 names in all; each name passes the `KeywordPick` rule (1–64 printable ASCII). Today: 32 domains, 1,299 names, 16,499 characters as JSON (measured).
- Response 200 `KeywordsResponse { keywords: KeywordPick[] }`, 0–12. `[]` is a valid answer. No Claude session id is returned.
- Errors: the same codes as `/turn`. It registers under `sessionId` in the run registry, so `/cancel`, 409 and client disconnect work as today.
- Prompt (`bridge/src/prompts/keywords.ts:buildKeywordsPrompt`): blocks `intent` and `dictionary`. Rules:
  - The idea may be in any language and name no technical term. Work out what is being built, choose 1–3 domains, then the keywords this idea needs to come out right.
  - At most 12, fewer for a small idea; none when nothing fits. Prefer needs and practices. Never pick a technology, product or vendor the idea does not name, nor sign-in, offline, notifications or languages it does not need.
- Claude answers `KeywordChoice { keywords: { domain, keyword }[] }` (generous bounds). Code keeps only pairs that were sent (case-insensitive, returned in the sent spelling), one per term, first 12. Wrong entries are dropped, never a 422.
- **Injection limits**: both blocks go through `untrustedData`; Claude has no tools. Whatever the idea says, K can only return names that were sent.
- **Timeout**: the smaller of the bridge setting and `KEYWORDS_TIMEOUT_MS` = 45 s. P2 and P3 keep their own limit each.
- **Cost**: one fresh call on the same model (`args.ts:CLAUDE_MODEL`), short output. Real latency and tokens are `unverified`; qa records them in the real run.

### First turn in the browser (`useGeneratorSession.ts:execute`)
1. Write the user message, payload `{}`, as today. A reload from here on can Retry.
2. If the turn is `generate` and has no `keywords` key: load the dictionary, then call K; start the Library scan at the same time. Dictionary and scan get 10 s each. Any K error except a user cancel → no keywords.
3. `links = matchLinks(scan, idea, keywords)`; scan failed or late → `[]`.
4. Dispatch `PICKS_CHOSEN`: it updates the pending request and user message and moves the progress from choosing to writing, also when K failed. It must not start the turn again, so the hook keys a run on an attempt counter, not on the turn object.
5. Write the user message again (it replaces the first) with `{ keywords?, links }`, then call `/turn`.
- `links` is always written, even as `[]`; `keywords` only when K answered, even as `[]`. So `links` without `keywords` = K failed; neither key = an old session. The page shows none of this. **Retry**: key present → resent as stored, no new K call; key absent → K is tried again.
- **Cancel** stops K or `/turn`. Generating again from the idea chooses afresh.
- **Refine** runs no K and sends no keywords or links: the file already holds them.
- Progress text: one label while choosing, another while writing (copy: designer).
- The chain asks the user no questions (`generate.ts:buildSpecPrompt` forbids them), so there is no clarify wording to change. If one is ever added: plain words, in the language of the idea.

### Links (`links.ts:matchLinks(scan, idea, keywords)`, code only)
- Candidates: skills, plugins, MCP servers that are turned on; ≤ 5; `- _ : .` read as spaces; case-insensitive. Nothing about unmatched items leaves the browser.
- A name equal to a chosen keyword matches (Supabase, Playwright, Remotion and Vercel are dictionary terms).
- A name found whole in the idea matches if it has two or more words, or belongs to a plugin or MCP server.
  - A one-word skill (`plan`, `run`, `fix`) never matches on the idea alone: links are now added without asking, and those are everyday words.
- `callLine` forms, `LinkRef`, Save to store and `referenceText` are unchanged. `unverified`: that Claude Code acts on the plugin-skill and plugin forms.

### Result page
- No keyword list, meaning or remove button, and no notice when K failed (user 2026-12-20): keywords are chosen, sent and stored only. The user changes the prompt by editing the text or refining.
- "Installed tools used" lists a link only while its exact call line is in the text; Remove deletes that line, no Claude call.

### `POST /api/generator/turn` (as built, unchanged)
- `keywords?: KeywordPick[]` ≤ 12 and `links?: LinkRef[]` ≤ 5; shape checked only. K already checked membership, and `intent` carries free text from the same browser anyway.
- P2 reads the keywords as a private checklist (`shared.ts:KEYWORDS_NOTICE`): it uses one only when it leads to a visible outcome, drops the rest, and never writes one bullet per keyword. Expert tasks keep technical terms.
- Build ideas (`generate.ts:SPEC_RULES`): no sign-up, offline, notifications or named technology unless asked; interface in the idea's language; no `{{variables}}`.
- The prompt is in English; P3 packages; the bridge prepends the call lines and re-validates. Refine keeps the opening call lines and the file's language.
- No Claude call gets a Library list, description, meaning or note. K gets keyword names; P2 gets only the chosen ones and the matched call lines.

## Data and migrations
Final SQL: `supabase/migrations/0008_dictionary.sql` (DICT-T7). Applied to the hosted project with the seed on 2026-12-20; live tests pass 26/26.

| Table | Columns and keys |
|---|---|
| `dictionary_domains` | `slug` PK (`^[a-z0-9]+(-[a-z0-9]+)*$`), `name` unique, `group_name` check in the 5 groups, `position` smallint unique |
| `dictionary_sections` | PK (`domain_slug`, `name`), FK → domains cascade, `position`, unique (`domain_slug`, `position`) |
| `dictionary_core_links` | PK (`domain_slug`, `section_name`), `core_slug` fixed to `core-technical`, FK (`core_slug`, `section_name`) → sections cascade, FK `domain_slug` → domains cascade, `domain_slug <> core_slug`, `position`, unique (`domain_slug`, `position`) |
| `dictionary_keywords` | PK (`domain_slug`, `keyword`), `section_name`, FK (`domain_slug`, `section_name`) → sections cascade, `position`, `meaning`, `note` |
- Checks: every column not null; names and keywords 1–64 printable ASCII, trimmed; `meaning` and `note` 1–500 characters, no whitespace at either end, by JavaScript's trim and length like the reader (longest today 142). `position` ≥ 1; `replace_dictionary` numbers from 1 in document order.
- Indexes: unique (`domain_slug`, `lower(keyword)`); unique (`domain_slug`, `section_name`, `position`), which also serves the FK; index (`core_slug`, `section_name`) on core links. No search index: search runs in the browser.
- **Who reads**: any signed-in user (`select to authenticated using (true)`). `anon` reads nothing. Reference data has no owner, so there is no `user_id`, unlike the app's other tables.
  The admin role stays an app-side gate, as for the other tables.
- **Who writes**: no app user. RLS on, select policy only; `revoke all` from `public, anon, authenticated, service_role`, then `grant select` to `authenticated` (Supabase may grant more by default). Only `service_role` and the database owner write.
- `replace_dictionary(doc jsonb) returns jsonb`: `security invoker`, empty `search_path`; execute revoked from `public, anon, authenticated` and granted to `service_role`, which also gets select, insert and delete on the tables.
  - Deletes all domains (cascade), inserts `doc`, compares table counts with `doc.counts`, raises `dictionary_count_mismatch` if they differ or the doc is empty, returns the counts. One transaction: any error leaves the old dictionary in place.
  - Raises `dictionary_empty_section` if a section has no keywords or a domain no sections: the reader refuses both. Dashboard edits are not covered (runbook).
  - The delete has an always-true `where`: Supabase's API role loads pg-safeupdate, which rejects a delete without one.
  - Idempotent by full replace: a second run gives the same rows, and dropped terms do not linger. Nothing references these rows (picks are stored as text).

| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand | `0008_dictionary.sql`: 4 new tables, policies, grants, function | new objects only; nothing existing is locked; 6 ms on PGlite 17.5 | `0008_dictionary.down.sql` drops the function and tables; reseed restores the data |
| 2 | data | `npm run dictionary:seed -- --apply` | row locks on the dictionary only (1,619 rows); readers see the old rows until commit; under 100 ms on PGlite | fix or revert the JSON, seed again |

### Seed script
- `scripts/seedDictionary.ts` (entry) and `scripts/dictionarySeed.ts` (pure, tested), same split as `createAdmin.ts` / `adminBootstrap.ts`. Env: `VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`; prints names, host and counts, never the key.
- Without `--apply` it validates the file and prints the target host and counts, writing nothing. With `--apply` it calls the RPC, checks the returned counts, and exits 1 on any mismatch or error.
- Why a script and not a SQL data migration: the document is about 300 KB of Vietnamese text, hard to pass intact through the connector, and JSON can be checked by the unit tests.

### Who applies it
- The dba writes 0008 and tests it on a local or throwaway database only: up → down → up, SQL tests, seed twice. Earlier stories had no psql or Docker here and used PGlite with an auth stub; if neither runs, the ticket is `blocked`, not passed.
- 0008 and the seed were applied on the hosted project on 2026-12-20. Any later hosted migration or reseed needs the user's separate, explicit OK. Use the connector's `apply_migration` or the SQL editor, never `supabase db push` (ADR-0009).
- Order on any project: 0008 → seed → `npm run test:live` → release the build. Before that, only the dictionary shows its error or empty state; the rest of the app works.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Build released before 0008 or the seed | Dictionary error or empty state | Order above; every other screen is independent |
| The 1,000-row cap cuts keywords silently | Missing terms | Paged to the exact count; a short read is an error (AC8) |
| Seed run against the wrong project | Dictionary replaced there | Dry run by default, host printed, one transaction |
| `service_role` key used for the seed | Key bypasses RLS | Existing `admin:create` key, `.env` only; security gate; `verify:dist` already rejects it in the bundle |
| A bundled copy slips in | Breaks the user decision | AC1 scans runtime sources for the seed path; `verify:dist` looks for a known meaning |
| K picks poor or irrelevant terms | Odd requirements in the prompt | Cap 12, most ideas 3–7; P2 drops what does not help; the prompt can be edited or refined; qa runs the Vietnamese idea for real |
| K is slow | Longer wait | 45 s limit, progress text, Cancel; then generate continues without keywords |
| A wrong installed item is linked without asking | Unwanted call line | Whole-name rules above; the line is visible at the top and editable |

## Rejected alternatives
- Bundled static module (first plan) — overridden by the user.
- Bundled copy as an offline fallback — two sources that drift; ruled out by the same decision.
- Bridge reads the names from Supabase — needs the user's JWT or a key on the bridge (ADR-0004).
- K inside `/turn` — a failed P2 would lose the choice, links need it in code before P2, and the response would grow; a separate call leaves `/turn` as built.
- P2 chooses keywords itself — one call fewer, but the chosen list could not be checked before the prompt is written, nor used to match links.
- Two calls, domains then keywords — less text each, but slower; the full name list is small enough.
- Whole-word matching or pickers — "làm app bán bánh online" matches nothing, and an amateur cannot pick terms (user decision).
- One `jsonb` row — one request, but no per-keyword constraints.
- Fully nested select including keywords — whether the row cap applies to embedded rows is not documented (PostgREST configuration page).
- Upsert seed — leaves removed terms behind and collides on reordered positions.

## Implementation plan
T1–T11 hold the dictionary, seed and first Generator version. The user's decisions change only the Generator, in T12–T14 and T16 (prompt rules only). T10 edits the same Generator files, so it closes first. T9 (hosted) was applied on 2026-12-20.

| Ticket | What | Files | Depends on | ACs |
|---|---|---|---|---|
| T12 | Step K on the bridge: contract, prompt, route, checks; notices reworded | F12 | – | K1, K2, AC5, AC6 |
| T13 | Automatic first turn, link rules; pickers removed | F13 | T12, T10 | AC3, AC4, K3, K4 |
| T14 | Keyword list and its remove flow removed from the result page | F14 | T13 | K5 |
- F12: `shared/generator/{schemas,jsonSchema}.ts` + tests, `bridge/src/prompts/{keywords,keywords.test,shared,index,generate.test}.ts`, `bridge/src/routes/{generator,generator.test}.ts`, `bridge/src/integration-generator.test.ts`.
- F13: `src/features/generator/**`, `src/lib/{bridge,bridge.test}.ts`, `shared/{dictionary,dictionary.test}.ts`, `scripts/{verifyDist,verifyDist.test}.ts` (add `/api/generator/keywords` to the bridge-only strings).
- F14: `src/features/generator/{KeywordsUsed,ResultView,SessionPage}.tsx`, `src/features/generator/{keywords.ts,tests/**}`, `src/features/dictionary/index.ts`.
- F12 and F13 are disjoint; T13 imports T12's schemas, so it runs second, then T14.
- Removed in T13: `KeywordPicker`, `LinkPicker`, `SentPreview.tsx` (replaced by `InstalledToolsUsed`), picks in the router state (`StartState` keeps only `autostart`), the "not kept" notice, `findKeywords` and their tests.
- After the build (architect): `.team/ARCHITECTURE.md`; ADR-0020 amended, ADR-0017 superseded.

### Acceptance tests (proposal for contract.accept)
AC1, AC2, AC5–AC9 keep their paths and titles. AC3 is replaced; AC4 keeps its title, with items matched in code instead of picked.
- AC3 `src/features/generator/tests/core/keywords.test.ts::"làm app bán bánh online" generates with chosen keywords and no user pick`
- AC4 `src/features/generator/tests/core/installedRefs.test.ts::installed skills, plugins and MCP go to Claude as title plus one call line only, never a list or description`
- K1 `bridge/src/routes/generator.test.ts::a Vietnamese idea with no dictionary term gets keywords only from the names sent, at most 12`
- K2 `bridge/src/prompts/keywords.test.ts::the keyword prompt carries the idea and keyword names as untrusted data and no meaning`
- K3 `src/features/generator/tests/flow/generatorFlow.test.tsx::generates without keywords when the dictionary is missing or the keyword step fails`
- K4 `src/features/generator/tests/clarify/IdeaPage.test.tsx::an idea alone is enough: no keyword or link picker`
- K5 `src/features/generator/tests/result/ResultView.test.tsx::the result page shows no keyword list`
- T5's link test is retitled: `src/features/generator/tests/core/links.test.ts::matchLinks uses the idea and chosen keywords, ignores one-word skills in the idea and turned-off items`.
- Also in `keywords.test.ts`: Retry resends stored keywords without a second K call; choosing does not start the turn twice; refine runs no K.
- These tests use a fake Claude: they prove the flow, not the quality of the choice. **qa runs "làm app bán bánh online" once with the real CLI** and records the keywords, the time of each call and the prompt.

## Decision log
- 2026-12-19 · Dictionary in Supabase, read-only for app users, no bundled copy · user "dictionary phải lưu ở supabase chứ."
- 2026-12-19 · Seed = repo JSON through a service-role, all-or-nothing replace · idempotent, counts checked in the transaction
- 2026-12-19 · The Generator chooses keywords and links itself; nothing to pick; replaces Q1a · user "the generator don't need user choose the keywords from dictionary…"
- 2026-12-19 · Keyword choice = its own Claude call before the turn, names sent by the browser, answer checked against them · bridge holds no Supabase credentials (ADR-0004)
- 2026-12-19 · Q1a (since replaced), Q2a, Q3a, Q4a · user "Duyệt cả 4 (a)"
- 2026-12-19 · Generator sends no Library catalog; P1 removed; call lines prepended by the bridge · user decision 2026-12-18
- 2026-12-19 · Caps 12 keywords, 5 links; both stored in the user message payload · no migration
- 2026-12-20 · Chosen keywords are not shown on the result page; list, meanings and remove flow removed (T14) · user "don't need show keyword used list UI in generator prompt."
- 2026-12-20 · Keywords are a private checklist for P2; nothing unasked in build ideas (T16) · blind build comparison: the app prompt won 4/5 but was harder to use
