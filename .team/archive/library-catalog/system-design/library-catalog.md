# library-catalog — system design

Status: approved

> **Budget:** ≤ 200 lines per item. Contracts, not code walk-throughs — cite `file:symbol`, never copy constants.
> Inputs: `requirements/library-catalog.md` (LIB-AC1–AC32, E1–E23), `frontend-design/library-catalog.md`. ADRs: ADR-0006 (scan route), ADR-0007 (fresh schema, refs).

## Approach
- Bridge gets one read-only route, `GET /api/library/scan`: reads fixed files under `~/.claude` (+ `~/.claude.json`) and the server-configured `LIBRARY_EXTRA_PLUGIN_DIRS`, dedupes to the newest copy, returns metadata only; no client input, no Claude spawn, no write (ADR-0006, extends ADR-0003 / BR-9).
- Browser saves the scan to Supabase through one RPC `sync_library` (upsert + mark missing in one transaction, RLS applies); bridge stays credential-free (ADR-0004 pattern, as the inbox).
- Prompts keep one body; references = inserted text + `prompts.refs jsonb` list of `{type, plugin, name}`; missing = no present Library row with that identity, computed in the browser.
- Generator keeps its clarify/generate/refine state machine and `GenerationResult` shape, fixed to kind `prompt` (exactly 1 file); `outputType` is replaced by `libraryItems` (≤10) sent as untrusted data.
- Fresh start: one new migration `0002_library_catalog.sql` wipes prompts and sessions, tightens checks, adds the Library; the user applies it by hand at release after an explicit OK (ADR-0007).
- Trade-off chosen: refs as a jsonb column (one write with the prompt, no FK) over a join table; cost: no DB integrity on refs, which AC28 wants anyway (refs outlive removed items).

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/library.ts` (new) | Zod: `ScannedItem`, `ScanResponse`, `PromptRef`, `LibraryItemInput`; limits; `referenceText(ref)`; `refKey(ref)` |
| shared | `shared/generator/{kinds.ts,files.ts,schemas.ts,index.ts}` | `kinds.ts` deleted; `checkFiles`/`mainContent` lose `kind` (prompt rules only); `TurnRequest.outputType` → `libraryItems`; `generationResultFor` → `PromptResult` (files length 1) |
| bridge | `bridge/src/library/{scan.ts,frontmatter.ts}` (new) | Read-only scanner over fixed roots; own minimal frontmatter reader (`name`, `description`), no YAML dependency |
| bridge | `bridge/src/routes/library.ts` (new), `bridge/src/app.ts` | Route behind `guard.ts:guardChain`; single-flight (E11); `createApp` options `claudeHome` (test seam, default `os.homedir()`) and `extraPluginDirs` (default `[]`) |
| bridge | `bridge/src/env.ts`, `bridge/src/checkEnv.ts`, `bridge/src/index.ts`, `.env.example` | Optional `LIBRARY_EXTRA_PLUGIN_DIRS` (dirs split by `path.delimiter`); empty segments (`a;;b`, trailing separator) ignored silently; a non-empty non-absolute segment → exit 1 at start naming the variable (S13); a missing dir is only a scan skip |
| bridge | `bridge/src/prompts/{generate,clarify,refine}.ts`, `bridge/src/routes/generator.ts` | `KIND_RULES`/`kindLabel` removed; fixed prompt rules; `libraryBlock(items)` + `LIBRARY_NOTICE` in the untrusted Data section |
| frontend | `src/features/library/` (new): `api.ts`, `hooks.ts`, `model.ts`, `LibraryPage.tsx`, `LibraryList.tsx`, `LibraryDetail.tsx`, `RemoveItemDialog.tsx`, `LibraryPicker.tsx`, `RefChip.tsx`, `index.ts` | List/sync/remove; pure model (search, grouping, missing, `usedRefs`); picker single/multi; chip |
| frontend | `src/components/ui/command.tsx` (new), `package.json` | shadcn Command on `cmdk` (accepted, see Decision log); `fflate` removed |
| frontend | `src/lib/bridge.ts`, `src/lib/queryKeys.ts`, `src/app/{router.tsx,navigation.ts,Layout.tsx}` | `scanLibrary()`; `/library` route; group "Library" → "Prompts", Tools gets "Library"; `Layout.tsx` check follows the rename |
| frontend | `src/features/prompts/*`, `src/components/CopyButton.tsx` | No kind/files; Insert from Library at caret; ref chips (form state); card "N missing"; Copy toast names missing count |
| frontend | `src/features/builder/{model.ts,api.ts,SaveAsNewDialog.tsx,BuilderPage.tsx}` | Save-as-new copies `refs`; no kind/files |
| frontend | `src/features/generator/*` | Idea: items field (multi picker), no output type; session row stores item snapshot; result: single editor, Used/Not used; save stores used refs; history: no Type column |
| removed | `src/lib/export/`, `src/components/{ExportZipButton,FileTree,KindBadge}.tsx` (+tests), `src/features/prompts/{MultiFileEditor.tsx,mainContent.ts}` (+tests, `tests/export/`), `src/features/generator/tests/qa/export.qa.test.tsx` | AC25 |
| data | `supabase/migrations/0002_library_catalog.sql` (new), `supabase/tests/rls.live.test.ts` | See Data and migrations |

## Contracts
**`GET /api/library/scan`** (guard chain: 403 `forbidden_host`/`forbidden_origin`, 401 `unauthorized`; AC9). No body, no query read; any query string ignored.
- 200 `ScanResponse` = `{ items: ScannedItem[] (≤ LIBRARY_MAX_ITEMS 500), skipped: { name, reason, scope }[] (≤100), truncated: boolean }`; `reason` ∈ `unreadable | not_found | too_large | invalid | outside_root | symlink`.
  - `scope` (S1) = what the skip leaves unread, so Sync never flags those rows missing: `{ kind: "plugin", marketplace, plugin }` (one plugin folder or file in it) · `{ kind: "installed_plugins" }` (`installed_plugins.json` malformed/unreadable) · `{ kind: "extra_dirs" }` (any extra dir absent/unreadable) · `{ kind: "user_skills" }` (`skills` root or a `synced` subtree) · `{ kind: "claude_json" }` (`~/.claude.json` malformed/too large) · `{ kind: "none" }` (an invalid name: nothing to protect).
  - S10: an absent `installed_plugins.json`, `~/.claude.json` or `~/.claude/skills` is read as empty (a successful read, no skip), so its earlier items are marked missing; malformed/unreadable stays a skip with scope.
- `ScannedItem` = `{ type: "plugin"|"command"|"skill"|"mcp", plugin: string ("" = none), marketplace: string ("" = none), name, description: string|null (≤500, cut), transport: "http"|"sse"|"stdio"|null, details }`.
  - `details`: plugin → `{ source: "installed"|"extra_dir", version: string|null, lastUpdated: string|null, scopes: { scope: "user"|"project"|"local", projectPath: string|null }[] (≤20, `shared/library.ts`) }`.
  - mcp → `{ source: "user"|"project"|"plugin", projects: string[] (≤20, project paths where found, as stored) }`; skill (standalone) → `{ source: "user"|"synced" }`; command, plugin skill → `{}`.
  - Plugin row: `plugin = name` (its own name), so "plugin + its children" = one `(marketplace, plugin)` filter. Children carry the parent's `plugin` and `marketplace`.
  - `name`, `plugin`, `marketplace` match `shared/library.ts:LIBRARY_NAME` (ASCII letters/digits first, then `._:@-`, ≤128); anything else → skipped `invalid`. Keeps inserted text and quotes safe.
- 404 `claude_dir_not_found` when `~/.claude` is absent (AC8); 500 `internal_error` (fixed text). Bridge down → client `unreachable` (existing `src/lib/bridge.ts:toBridgeError`).
- Never in the response (AC3, AC4, E16): url, command, args, env, headers, `installPath`, plugin.json author/email, file bodies. Output is built field by field from a projection, never by spreading parsed JSON.

**What the scanner reads** (roots fixed in code, `home = os.homedir()`):
| Source | Read | Extracted |
|---|---|---|
| `~/.claude/plugins/installed_plugins.json` (≤ `LIBRARY_MAX_CONFIG_BYTES` 5 MB) | `plugins` map `name@marketplace` → array | Newest `lastUpdated` entry supplies data; all entries → `scopes` (E3) |
| each `installPath` (realpath must stay inside `~/.claude/plugins/`, else `outside_root`) | `.claude-plugin/plugin.json`, `commands/*.md` (top level), `skills/*/SKILL.md`, `.mcp.json` (each ≤ `LIBRARY_MAX_FILE_BYTES` 100 KB) | plugin name/version/description; command = file basename + frontmatter `description`; skill = frontmatter `name` (else folder) + `description`; mcp = server keys + transport |
| each dir in `LIBRARY_EXTRA_PLUGIN_DIRS` (server env only; e.g. the Claude desktop `…\rpm\<a>\<b>` folder) | direct children holding `.claude-plugin/plugin.json` (realpath inside that dir), same files as above | plugin with `marketplace` "" and `source` "extra_dir"; `lastUpdated` null. Missing dir → skipped `{ name: <path as configured>, reason: "not_found" }` → "Skipped 1 extra folder: <path> (not found)" (AC31); unset/empty → no message (E17) |
| `~/.claude/skills/*/SKILL.md`, and any `SKILL.md` under `~/.claude/skills/synced/` (recursive, max depth 4, links not followed) | frontmatter | standalone skills, `source` user / synced (AC2) |
| `~/.claude.json` top-level `mcpServers` and `projects.<path>.mcpServers` (≤ 5 MB; this machine ~279 KB) | server keys only | name + transport (AC3); project path as label; malformed/too large → skipped, rest continues (E1); duplicate keys: `JSON.parse` last wins (E2) |
- Work bound: at most `LIBRARY_MAX_FILES_READ` (2000) files read per scan, then stop with `truncated: true`.

**Dedupe (one row per identity, newest copy supplies the data)** — deterministic, applied before the 500 cap:
- Plugins: key = plugin name + marketplace among `installed` plugins (E6 keeps different marketplaces). An `extra_dir` plugin whose name equals exactly one `installed` plugin is that plugin; equal to none, or to two or more installed plugins of different marketplaces (S5: ambiguous, never guessed), it keeps its own key name + "".
  - Newest (E18, E19, S2, S11) = one total-order comparator, keys in order: valid `MAJOR.MINOR.PATCH` before non-semver; higher semver; later `lastUpdated` (null last); root order (`installed`, then extra dirs in env order); later folder mtime; path ascending (ordinal). Same winner whatever the fold order. Valid semver = strict digits `MAJOR.MINOR.PATCH`; pre-release, build or leading `v` = non-semver; unparsable `lastUpdated` = null (S16).
  - Winner supplies version, description, commands, skills, servers; `marketplace` stays the installed one when any copy is installed (stable identity); `scopes` = union.
- Standalone skills (S15): key = name; comparator = later `SKILL.md` mtime, then root order (`~/.claude/skills` before `synced`), then path ascending (ordinal).
- MCP from `~/.claude.json`: key = name; top-level (user) copy wins; else first project by normalized path; `projects` lists every project where it occurs. Paths compare with `\` → `/` and lower case, so drive-letter case or slash style is one project (E2, E21); the first spelling is displayed. Plugin servers keep their plugin in the identity, so they never collide with these.
- Every item carries `details.origin` = the root it was read from (`~/.claude/plugins`, `~/.claude/skills`, `~/.claude/skills/synced`, `~/.claude.json`, or the extra dir as configured), shown in the detail pane (AC30); a plugin's commands, skills and servers take the winning plugin copy's origin.
- `.mcp.json`: servers under `mcpServers`, else top-level object treated as the server map (`unverified` that the second form occurs).
- Transport: `type` if ∈ http/sse/stdio; else `command` present → stdio; else `url` present → http; else null. Only that enum leaves the function.
- Never followed: any entry whose `lstat` is a symbolic link or junction (E8). Read-only fs calls only (`readFile`, `readdir`, `lstat`, `realpath`, `stat`).
- Stops at 500 items → `truncated: true` (E7). Folders skipped per plugin with reason (AC7, E4). Paths shown as stored (E15).

**Supabase RPC `sync_library(items jsonb, mark_missing boolean, keep jsonb)`** (SECURITY INVOKER, RLS applies; dba updates § Data for `keep`).
- Upserts each item on `(user_id, type, marketplace, plugin, name)`: description, transport, details, `missing = false`, `last_seen_at = now()` (AC5).
- If `mark_missing`: rows of `auth.uid()` whose identity is not in the payload (anti-join) and that match no `keep` scope → `missing = true` (AC6). Client passes `mark_missing = not truncated` and `keep` = the scan's `skipped[].scope` list (≤100).
- `keep` scope → rows left untouched: `plugin` → `marketplace = m and plugin = p`; `installed_plugins` → `marketplace <> ''`; `extra_dirs` → `marketplace = '' and plugin <> ''`; `user_skills` → `type = 'skill' and plugin = ''`; `claude_json` → `type = 'mcp' and plugin = ''`; `none` → nothing.
- Returns `{ upserted, marked_missing }`. One transaction: a failure leaves the Library unchanged; Sync again completes it (E14).
- S1 decision: a skipped source never marks its rows missing (a read failure is not "absent from disk"); trade-off: while one extra dir is absent, a plugin truly removed from another extra dir is not flagged until the next clean Sync.

**Tables** (intent; dba writes SQL): `library_items` = `id`, `user_id`, `type` check, `plugin` / `marketplace` text not null default '', `name`, `description` null (≤500), `transport` null check, `details jsonb`, `missing bool`, `last_seen_at`, `created_at`, `updated_at`; unique `(user_id, type, marketplace, plugin, name)`; RLS as every table (AC27).
- `prompts`: `kind` check = `prompt` only; `files` dropped; `refs jsonb not null default '[]'` (array, ≤50 entries) (AC16, AC26).
- `generator_sessions`: `output_type` check = `prompt` only, default `prompt`; `library_items jsonb not null default '[]'` (≤10 `LibraryItemInput` snapshots) (AC21, AC26).

**Shared shapes** (`shared/library.ts`):
- `PromptRef` = `{ type: "command"|"skill"|"mcp", plugin: string, name }`; identity `refKey` = type + plugin + name (marketplace not stored, E6).
- `LibraryItemInput` = `PromptRef & { description: string|null }`.
- `referenceText(ref)`: command → `/<plugin>:<name>`; skill with plugin → `Use the "<name>" skill from the "<plugin>" plugin.`; skill → `Use the "<name>" skill.`; mcp → `Use the "<name>" MCP server.` (AC13–AC15).
- Ref status (browser, S3) = tri-state `refStatus(ref, library)`: `unknown` while the Library list loads or failed (E13) → no missing badge, no chip warning, plain "Copied" toast; `missing` only when the list loaded and holds no row of that identity with `missing = false` (AC17, AC28); else `present`. Plugins are not referenceable.

**Generator** (`shared/generator/schemas.ts`):
- `TurnRequest`: `outputType` removed; `libraryItems: LibraryItemInput[]` (0–10, default `[]`); other fields and bounds unchanged.
- `PromptResult` (replaces `generationResultFor(kind)`): `GenerationResult` with exactly 1 file, content not blank; JSON Schema `files` min 1 max 1.
- Bridge prompts: Data section adds block `library_items` = JSON of `{type, plugin, name, description, reference: referenceText}`; notice: name each item where it fits using exactly its `reference`, never restate its process, never reference items outside the block (AC22). Untrusted like all blocks (E12). Clarify ≤3 rounds unchanged (BR-7).
- Frontend: session row stores the selected snapshot; every turn sends it; `machine.ts` replays with `PromptResult`.
- Save (AC23, AC24): `usedRefs(content, items)` = selected items whose `referenceText` occurs in the current text with a boundary after it (S9, S14): the next char is (a) end of text, (b) a char not in `[A-Za-z0-9_.:@-]`, or (c) one of `.` `:` `@` itself followed by end of text or a char not in `[A-Za-z0-9_-]` (used: `Run /p:feature.`, `/p:feature: do X`; not used: `/p:feature-dev`, `/p:feature.v2`); saved as `refs`; others listed "not used". Unselected mentions are never refs.

**Editor / Builder**: refs are form state; insert adds a chip (deduped by `refKey`), chip removal never edits text (AC18); E9 check before insert. Builder save-as-new copies `refs` (AC20); Copy = stored/rendered text exactly (AC19).

## Data and migrations
- One file `supabase/migrations/0002_library_catalog.sql`, no explicit `begin/commit` (as 0001: SQL editor run and CLI migration are each one transaction; any error leaves nothing). 0001 never edited. Categories untouched. No data migration, no backup (user decisions 2026-12-02).
- Not expand/contract on purpose: single admin, local app, user-chosen fresh start. Release = stop app → apply 0002 → start new build. Old build fails on 0002 (`files`, kinds) and the new build fails without it.
- Real size `[giả định]`: one user, ≤ hundreds of prompts/sessions; `library_items` ≤ 500 rows per user (`shared/library.ts:LIBRARY_MAX_ITEMS`).

**`library_items`** (BR-2, AC5, AC6, AC27)
- `id uuid pk default gen_random_uuid()`; `user_id uuid not null default auth.uid()` → `auth.users(id) on delete cascade`.
- `type text not null check in ('plugin','command','skill','mcp')`; `name text not null check (name ~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$')` = `shared/library.ts:LIBRARY_NAME`; `plugin`, `marketplace text not null default ''` check `= '' or` the same regex.
- Shape checks: `type <> 'plugin' or plugin = name`; `type <> 'command' or plugin <> ''`.
- `description text null check (char_length(description) <= 500)`; `transport text null check in ('http','sse','stdio')`.
- `details jsonb not null default '{}'`: `jsonb_typeof = 'object'`, `octet_length(details::text) <= 16384`, backstop for AC3 `not (details ?| array['url','command','args','env','headers'])`. Inner shape (`origin`, `source`, `version`, `scopes`, `projects`) is Zod-checked only; SQL never reads it.
- `missing boolean not null default false`; `last_seen_at`, `created_at`, `updated_at timestamptz not null default now()`; trigger `library_items_set_updated_at` → existing `public.set_updated_at()`.
- Identity: `constraint library_items_identity_key unique (user_id, marketplace, plugin, type, name)`. Column order chosen so the same index serves the user list and the plugin-family delete `(user_id, marketplace, plugin)`; no other index.
- RLS enabled; 4 policies `to authenticated` with `(select auth.uid()) = user_id` (using + with check on update), copied from 0001; no anon policy. Explicit `grant select, insert, update, delete on public.library_items to authenticated` (I10 for this table).
- Remove (AC28, BR-10): client `delete … where marketplace = $m and plugin = $p` for a plugin (its row + children in one statement), `delete … where id = $id` otherwise; RLS scopes both. "Only missing items" is a UI rule, not a DB rule (a removed present item returns on next Sync, harmless).

**`prompts`** (AC16, AC26): `prompts_kind_check` replaced by `check (kind = 'prompt')` (default stays); `files` dropped; `refs jsonb not null default '[]'` with `check (public.library_refs_valid(refs, 50, false))`.
**`generator_sessions`** (AC21, AC26): `generator_sessions_output_type_check` → `check (output_type = 'prompt')`, `default 'prompt'`; `library_items jsonb not null default '[]'` with `check (public.library_refs_valid(library_items, 10, true))`.
- `public.library_refs_valid(r jsonb, max_len int, with_description bool)`, sql immutable, `search_path = ''`: array ≤ `max_len`; each an object with exactly `type` (command/skill/mcp), `plugin` ('' or LIBRARY_NAME), `name` (LIBRARY_NAME) [+ `description` ≤500 or null]; no duplicate identity.
- `prompts_set_updated_at` unchanged: a `refs` change bumps `updated_at` (content edit, spec-8 holds).

**RPC `public.sync_library(items jsonb, mark_missing boolean, keep jsonb) returns jsonb`** (AC5, AC6, E14) — plpgsql, `security invoker`, `set search_path = ''`; `revoke execute … from public, anon; grant … to authenticated`.
- Guards: no `auth.uid()` → `not_authenticated` 42501; not an array / non-object element / `mark_missing` null → `invalid_items`; > 500 → `too_many_items`; > 4 MB → `payload_too_large`; duplicate identity → `duplicate_item` (all 22023). Field errors → table checks 23514.
- `keep` (checked always) → `invalid_keep` 22023 unless an array ≤ 100 of objects: `{kind:'plugin', marketplace ('' or LIBRARY_NAME), plugin (LIBRARY_NAME)}` or exactly `{kind}` with kind ∈ installed_plugins/extra_dirs/user_skills/claude_json/none.
- Rows read with `jsonb_to_recordset(items) as x(type, marketplace, plugin, name, description, transport text, details jsonb)` (extra keys ignored; null `plugin`/`marketplace` → '', null `details` → '{}'); `user_id` is always `auth.uid()`, never input.
- Upsert sorted by identity (fixed lock order, no deadlock between two tabs) `on conflict on constraint library_items_identity_key do update` description, transport, details, `missing = false`, `last_seen_at = now()`; `created_at`/`id` kept.
- If `mark_missing`: `update … set missing = true where user_id = auth.uid() and not missing and` no payload element with the same identity (anti-join) `and not exists` a `keep` element matching the row per the § Contracts scope mapping (one `or` branch per kind; `none` matches nothing) (AC6, E22).
- Returns `{ upserted, marked_missing }` (newly marked). One call = one transaction; any error rolls back all (E14). 500 rows: one index probe each, row locks on own rows only, far under the 8 s timeout `[giả định]`.

| # | Release | Migration (0002, in this order) | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | contract (wipe) | `truncate table public.generator_sessions, public.prompts` (TRUNCATE ignores RLS, so it empties every user's rows; AC26) | ACCESS EXCLUSIVE on both until commit; < 1 s | none: rows are gone (ADR-0007) |
| 2 | expand | `create function public.library_refs_valid` | none on tables | `drop function` |
| 3 | contract | `prompts`: replace kind check, `drop column files`, `add column refs` + check | ACCESS EXCLUSIVE on `prompts`, empty table: ms | drop `refs`; add `files jsonb not null default '{}' check object`; restore 5-kind check |
| 4 | contract | `generator_sessions`: replace `output_type` check, set default, `add column library_items` + check | ACCESS EXCLUSIVE, empty: ms | drop `library_items`, drop default, restore 5-kind check |
| 5 | expand | `create table library_items` + trigger + RLS + policies + grant | new table; SHARE ROW EXCLUSIVE on `auth.users` for the FK add (ms, I8) | `drop table library_items` |
| 6 | expand | `create function sync_library` + revoke/grant | none | `drop function public.sync_library(jsonb, boolean, jsonb)` |
- Rollback = manual SQL of steps 6→2 (comment block in the 0002 header, as 0001): 0001 schema back, rows never. After a `db push`, also delete its `schema_migrations` row (I53).
- Verify before merge (dba/developer ticket): up → down → up on a local/scratch Postgres 15+ with `auth` stubs or `supabase start`; none existed at design time (no `supabase`/`psql` on PATH, Docker daemon off) → **not run**.

**Wipe gate (manual user step at release)**
1. Release proceeds only after a new, explicit user OK in chat to wipe the live data; the design approval ("Duyệt, làm tiếp") is not that OK. No agent applies 0002 (no MCP `apply_migration`/`execute_sql`, no `db push`).
2. User runs read-only in the SQL editor: counts of `prompts`, `generator_sessions`, `categories`, and `select * from supabase_migrations.schema_migrations` (shows how 0001 went in).
3. User applies 0002 the same way 0001 was applied: SQL editor (paste whole file, Run) if `schema_migrations` has no 0001 row, else `supabase db push` (`unverified` CLI; with no 0001 row, `db push` would re-run 0001 and fail).
4. Post-apply: both counts 0, categories unchanged; `has_table_privilege` authenticated on `library_items` (select/insert/update/delete) true; `has_function_privilege` anon on `sync_library(jsonb,boolean,jsonb)` false; `npm run test:live`.
- Live test: `rls.live.test.ts:294` `output_type: 'skill'` → `'prompt'`. Add: `library_items` B/anon isolation, AC5 re-sync, AC6 mark missing, `mark_missing = false`, plugin-family delete, AC26 rejects, bad `refs`, 11 `library_items`, anon RPC denied, bad `keep` (101 / unknown kind) → 22023.
- `mark_missing = true` marks every other row of that user missing → live test calls it only as LIVE_TEST_USER_B (never the admin) and deletes its rows in `afterAll`.
- Keep case (B only): sync plugin `p1` (+ child command) and a standalone skill; re-sync with neither, `keep = [{kind:'plugin', marketplace, plugin:'p1'}]` → p1 rows stay `missing = false`, skill becomes `missing = true`, `marked_missing = 1`.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| `technical-team` lives in the Claude desktop folder (`…\Claude-Data\…\rpm\<a>\<b>\plugin_*`), not in `installed_plugins.json`; the `<a>\<b>` ids may change with the account | Plugin disappears if the env path goes stale | User sets `LIBRARY_EXTRA_PLUGIN_DIRS` (user decision Q1); missing dir → skip reason "not_found" in the Sync Alert |
| Desktop-managed folders (`skills/synced`, `rpm`) are an internal layout of the desktop app | Layout change → items skipped | Fixed depths; skip with reason, never crash |
| Dedupe picks a copy the user did not expect | Old description shown | Rule is deterministic and unit-tested; detail shows source and version |
| Invocation forms for plugin skills/commands (`/plugin:cmd`) | Wrong reference text | `unverified` (ba [A]); one place `referenceText`, unit-tested |
| Junction detection via `lstat().isSymbolicLink()` on Windows | E8 leak outside root | `unverified`; plus realpath containment check for `installPath`; test with `fs.symlink(…, 'junction')` |
| Claude paraphrases a reference | Item shown "Not used", no ref stored | Exact-form instruction; user sees Used/Not used before saving |
| Live wipe is irreversible | Data loss | Separate explicit user OK; manual apply; release note |
| `cmdk` new dependency | Supply chain, bundle | Pin exact version; shadcn standard; only in picker |
| Typecheck red between dependent steps (shared Kind removal) | Noisy self-checks | Order steps; each step's own tests green; `npm run check` green at milestone end |

## Rejected alternatives
- Join table `prompt_refs` — two writes per save (no client transaction), more RLS surface; jsonb fits "text and refs saved together".
- Bridge writes to Supabase — breaks ADR-0004 (no credentials in the bridge).
- Client-side upsert + `not in (ids)` for missing — up to 500 ids in a PostgREST URL and two non-atomic calls; RPC is one atomic call.
- Bridge scan taking a path or root from the client — path traversal surface; roots fixed in code.
- `yaml` package for frontmatter — two keys needed; own reader is smaller and has no code-execution tags.
- New `PromptResult` shape `{name, summary, content}` — ripples through machine, refine, stored messages; 1-file `files` reuses all of it.
- Hand-rolled listbox for the picker — designer: riskier a11y; cmdk is the shadcn standard.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Fresh-start migration + RPC + live RLS test (dba); `rls.live.test.ts:294` `output_type: 'skill'` → `'prompt'`; RPC called only as LIVE_TEST_USER_B | `supabase/migrations/0002_library_catalog.sql`, `supabase/tests/rls.live.test.ts` | – | AC5, AC6, AC26, AC27, AC28, E22 (RPC `keep`) |
| 2 | Shared Library contracts | `shared/library.ts`, `shared/library.test.ts` | – | AC3, AC13–AC15, AC22 |
| 3 | Scanner (all roots incl. extra dirs, synced skills, project MCP) + dedupe + frontmatter reader | `bridge/src/library/scan.ts`, `bridge/src/library/dedupe.ts`, `bridge/src/library/frontmatter.ts`, `bridge/src/library/*.test.ts` | 2 | AC1–AC4, AC7, AC29–AC31, E1–E8, E15–E22 (skip `scope`) |
| 4 | Scan route + app wiring | `bridge/src/routes/library.ts`, `bridge/src/routes/library.test.ts`, `bridge/src/app.ts` | 3 | AC8, AC9, E11 |
| 4b | `LIBRARY_EXTRA_PLUGIN_DIRS` env (parse, validate, pass to `createApp`) | `bridge/src/env.ts`, `bridge/src/env.test.ts`, `bridge/src/checkEnv.ts`, `bridge/src/index.ts`, `.env.example` | 4 | AC29, E17, E20 |
| 5 | Generator contract switch (shared + bridge prompts/route) | `shared/generator/{kinds.ts (delete),files.ts,schemas.ts,index.ts,*.test.ts}`, `bridge/src/prompts/*`, `bridge/src/routes/generator.ts`, `bridge/src/routes/generator.test.ts`, `bridge/src/integration-generator.test.ts` | 2 | AC22 |
| 6 | Library data layer + bridge client | `src/features/library/{api.ts,hooks.ts,model.ts,index.ts,*.test.ts}`, `src/lib/bridge.ts`, `src/lib/bridge.test.ts`, `src/lib/queryKeys.ts` | 1, 4 | AC5, AC6, AC8, AC10, AC17, AC27, AC32 (`refStatus` tri-state), E22 (`keep`) |
| 7 | Library page + nav (detail shows origin, project paths) | `src/features/library/{LibraryPage,LibraryList,LibraryDetail,RemoveItemDialog}.tsx` (+tests), `src/app/{router.tsx,navigation.ts,Layout.tsx}` (+tests) | 6 | AC1–AC12, AC28, AC30, AC31, E10–E15 |
| 8 | Picker + chip + Command kit | `src/components/ui/command.tsx`, `src/features/library/{LibraryPicker,RefChip}.tsx` (+tests), `src/features/library/index.ts`, `package.json`, `package-lock.json` | 6 | AC13–AC15, AC21, E9, E10, E13 |
| 9 | Prompts: refs, insert, chips, missing, Copy toast; no kind/files | `src/features/prompts/*` (incl. delete `MultiFileEditor.tsx`, `mainContent.ts`, `tests/export/`), `src/components/CopyButton.tsx` (+test) | 1, 8 | AC13–AC18, AC25, AC32 |
| 10 | Builder carries refs | `src/features/builder/{model.ts,api.ts,SaveAsNewDialog.tsx,BuilderPage.tsx}` (+tests) | 9 | AC19, AC20, AC32 (Builder Copy toast) |
| 11a | Generator session: idea items, session api, machine, session page, history | `src/features/generator/{IdeaPage,SessionPage,HistoryPage}.tsx`, `{api,machine,useGeneratorSession}.ts`, `tests/{clarify,core,flow,history}/*` | 5, 8 | AC21, AC22, AC26 |
| 11b | Generator result + save | `src/features/generator/{ResultView,SaveToStoreDialog,RefineChat}.tsx`, `tests/{result,qa}/*` | 11a, 9 | AC22–AC25 |
| 12 | Remove export, FileTree, KindBadge, fflate | `src/lib/export/`, `src/components/{ExportZipButton,FileTree,KindBadge}.tsx` (+tests), `package.json`, `package-lock.json` | 9, 11b | AC25 |
- Parallel: 1, 2 together; then 3 and 5; 6 after 1+4. Steps 7 and 8 both touch `src/features/library/index.ts` → different groups. 8 and 12 both touch `package.json` → different groups.
- Tests: bridge scanner on temp-dir fixtures (AC1–AC4 data; dedupe cases: same plugin installed + extra dir, semver vs mtime, same skill in two synced ids, same MCP in two projects and top level; assert the serialized response contains none of `abc`, `t9`, `v7`, url, command); guard tests via `app.request()` (AC9); prompt builders (library block present, no kind rules); RTL for picker, caret insert, chips, missing badge, Copy toast, Used/Not used; machine replay with `PromptResult`; `npm run test:live` (user-run) for RLS on `library_items` and the DB checks of AC26.
- Release (not a ticket): gate first checks the live `schema_migrations` (0001 live state `unverified`, ISSUES I1); then stop the app → user applies `0002` after an explicit OK → run the new build (no expand/contract, accepted: one user, local app, data wiped anyway); runbook update by writer.

## Decision log
- 2026-12-02 · Read-only `GET /api/library/scan`, fixed roots, metadata projection, caps; frontmatter by own code, not `yaml` · BR-9, ADR-0006; less surface
- 2026-12-02 · Sync via RPC `sync_library` (upsert + anti-join mark missing, one transaction); `prompts.refs jsonb`; fresh migration 0002, manual apply after explicit OK · atomic; ADR-0007; user decision
- 2026-12-02 · Generator keeps `GenerationResult`, 1 file; `outputType` → `libraryItems` (≤10) snapshot on the session · smallest change to machine and stored messages
- 2026-12-02 · Designer [A] confirmed: `cmdk` (exact pin); removing a missing plugin removes its children; chips deduped by identity, independent of text; Builder Copy toasts "N missing" · fits the data model
- 2026-12-02 · Extra plugin roots only from server env `LIBRARY_EXTRA_PLUGIN_DIRS`; scan `skills/synced` and project MCP; duplicates collapse to the newest, installed marketplace kept · user answers Q1, Q2
- 2026-12-02 · QA S1/S10: skipped (malformed/unreadable) sources carry a `scope` that `keep` protects; an absent file is an empty read · a read failure is not "absent from disk"
- 2026-12-02 · QA S2/S11/S5: one total-order dedupe comparator (semver, `lastUpdated`, root order, mtime, path); extra_dir merges only with exactly one installed plugin · E18, deterministic, E6 never guessed
- 2026-12-02 · QA S3: ref status tri-state, `unknown` while Library loads/fails · no false "missing" (AC32)
- 2026-12-02 · QA S6/S9: `usedRefs` boundary allows trailing `.` `:` `@`, rejects `-dev`, `.v2`; QA S13: empty env segments ignored · prefix collisions; lenient config
- 2026-12-02 · dba: 0002 uses TRUNCATE for the wipe, identity index ordered (user_id, marketplace, plugin, type, name), refs/snapshot shape checked by `library_refs_valid`, mark-missing by anti-join; no expand/contract · single admin, fresh start, AC26 empty tables
