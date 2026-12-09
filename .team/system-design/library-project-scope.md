# library-project-scope — system design

Status: superseded by story LMAN / ADR-0015 (2026-12-09; LPROJ dropped, never built) · was: draft (Q4 open)

> **Budget:** ≤ 200 lines per story. Contracts, not code walk-throughs — cite `file:symbol`, never copy constants. Change → rewrite the section.
> Story LPROJ. Requirements: `.team/requirements/library-project-scope.md` (LPROJ-AC1..AC31, E1..E12). Built on the uncommitted LFOLD tree (`library-folder-picker.md`, ADR-0012, ADR-0013); LFOLD is not redesigned. ADR-0014 (scoped removal in `sync_library`).

## Approach
- One folder list, kind by content: `extraPluginDirs` stays the only list and the stored key; each folder is classified at scan time as plugins folder, marketplace root and/or project (several at once, AC6). No config migration.
- Scanner: read `~/.claude.json` once up front; the chosen-project set = configured folders detected as projects. MCP, `disabledMcpServers`, project skills/agents/commands and `.mcp.json` come only from that set; user scope unchanged (AC11–AC13, AC17).
- Removal: the client, which already holds the stored rows, computes two identity lists from the scan's folder list: `remove` (rows whose only sources are unchosen projects) and `protect` (rows of chosen projects that could not be read in full). A new 4-arg overload `sync_library(items, mark_missing, keep, scope)` deletes `remove` rows inside the same transaction, only on a complete scan, and never a row present in `items` or covered by `keep`/`protect` (ADR-0014). The 3-arg function stays for an older build.
- Path logic stays in TypeScript (`projectKey`, shared by bridge and browser); SQL only compares identities.
- Q4 is one constant: `shared/library.ts:PLUGIN_PROJECT_RULE` = `'chosen'` (AC14a) or `'any'` (AC14b); read by `scan.ts` and the client's removal builder.
- Trade-offs: keeping the key name `extraPluginDirs` = zero migration, but the name now under-describes the list (documented in code). Client-computed `remove` = simple SQL and one normalisation rule, but the DB trusts the client's list (acceptable: RLS limits it to the caller's rows, which the caller may already delete via `library_items_delete`).

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/library.ts` | `LibraryType` + `agent`; agent item; standalone command (plugin `''`); `ProjectDetails`; `SkipScope` + `project`; `ScanResponse.folders`; `PromptRef.type` + `agent`; `referenceText` agent; `projectKey` (moved from `bridge/src/library/dedupe.ts:normalizeProjectPath`); `PLUGIN_PROJECT_RULE`; `SyncScope` |
| bridge | `bridge/src/library/scan.ts`, new `bridge/src/library/project.ts`, `dedupe.ts` (re-export `projectKey`), `testFixture.ts` | classify folders; `loadMarketplace`; project loaders; scoped `loadMcp`; plugin rule; dedupe of standalone skills/agents/commands |
| bridge | `bridge/src/config.ts`, `bridge/src/app.ts` | none (key kept; `scanLibrary` call unchanged) |
| frontend | `src/features/library/api.ts`, new `src/features/library/scope.ts`, `model.ts`, `hooks.ts`, `LibraryPage.tsx` | `buildSyncScope`; 4-arg RPC + fallback; result `removed`; error copy for missing migration; view gains `agents`, `commands`; summary lines |
| frontend | `LibraryList.tsx`, `LibraryDetail.tsx`, `LibraryPicker.tsx`, `RefChip.tsx`, `src/features/prompts/schema.ts` | Agents and Commands sections, "Project: <path>", agent icon/word, refs enum + `agent` |
| frontend | `src/features/settings/BridgeConnectDialog.tsx` | label "Folders", helper text (AC1) |
| data | `supabase/migrations/0005_library_project_scope.sql`, `supabase/rollback/0005_library_project_scope.down.sql`, `supabase/tests/library_project_scope.sql` (team-dba) | type checks, refs check, 4-arg `sync_library` |
| untouched | `src/components/SelectionBar*.tsx`, `.env.example`, `scripts/verifyDist.ts` | – |

## Contracts
### Settings and folder kinds (AC1, AC5, AC6, AC8)
- `.data/bridge.json` and `PUT /api/settings` unchanged (`extraPluginDirs`, ≤ `EXTRA_DIRS_MAX`). No migration of an existing file.
- `classifyFolder(real)` → set of kinds, all checked, none exclusive:
  - plugins folder: a direct child with `.claude-plugin/plugin.json` (today's `loadExtra` rule, AC3 unchanged).
  - marketplace root: `plugins/` is a real directory (not a link) inside the folder with ≥ 1 child holding `.claude-plugin/plugin.json`. `marketplace.json` never read.
  - project: `.claude/` directory or `.mcp.json` file in the folder, or `projectKey(folder)` equals `projectKey` of a `projects` key of `~/.claude.json` (AC5, E4).
- None → skip `{ name: <configured>, reason: 'no_plugins', scope: none }`; text becomes "Nothing to read in <path> (no plugins, project skills, agents or MCP servers)" (AC8). Enum value kept (never sent to the DB). A project with markers but no items → no line.
- Missing/unreadable configured folder → `{ reason: not_found|unreadable, scope: { kind: 'extra_dirs' } }` as today, plus `{ kind: 'project', path }` if its key is a `projects` key (AC22b).

### Scanner (bridge/src/library/scan.ts, project.ts)
- Order: `readClaudeJson` (once; `LIBRARY_MAX_CONFIG_BYTES`; malformed → `claude_json` skip as today) → `loadInstalled` → `loadFolders` (classify; plugins-folder and marketplace copies; chosen projects) → `loadSynced` → `loadActive` → plugins → standalone skills/agents/commands → `loadMcp`.
- Marketplace copies: `source: 'extra_dir'`, `marketplace: ''`, `rootOrder` of their folder, `origin` = `<root>/plugins/<child>` (AC2); then the LFOLD path unchanged: `inUseCopies` (AC29 rule, AC4), `pickPlugins` by name.
- `ChosenProject = { path: configured folder (display), key: projectKey(path), real, complete: boolean }`. `complete` false when the folder, its `.claude`, any of `skills|agents|commands` dirs, any item file, or `.mcp.json` was skipped. Every such skip has scope `{ kind: 'project', path }`.
- Project items (direct children only, AC7, A6): `.claude/skills/<d>/SKILL.md`, `.claude/agents/<f>.md`, `.claude/commands/<f>.md`. `parseFrontmatter` → `name`, `description` only; body never kept (AC24, AC31). Names: skill `fm.name ?? dir`; agent `fm.name ?? file stem` (A5); command = file stem only. Not `LIBRARY_NAME` → skip `invalid` (AC31).
- Details of every project item: `{ origin: <project path>, source: 'project', projects: [<project path>] }` — the per-project path stays on the row (raw label idea; nothing built).
- Same-name standalone skill: user/synced candidates beat project ones (AC18); among projects newest `mtimeMs`, then path ascending (AC19). Agents and standalone commands: projects only, same rule (AC26, AC30). `skillOff(user, name)` still applies to skills.
- `loadMcp(claudeJson, chosen)`: user servers as today; project servers from `projects[k]` only when `k` ∈ chosen keys, plus each chosen project's `.mcp.json` (`mcpServers` else top-level map; name + `transportOf` only, AC9, E5). `where` for a user server = chosen keys (AC13; none chosen → never hidden, AC12). `details.projects` = chosen display paths where defined, each once (AC20); `origin` `~/.claude.json` when user-level or in a `projects` entry, else `<path>/.mcp.json`. `enabledMcpjsonServers` ignored (A2). Plugin `.mcp.json` unchanged (E9).
- Plugin rule (Q4): `PLUGIN_PROJECT_RULE === 'chosen'` → `enabledAnywhere` counts a project scope only when its key ∈ chosen keys, and `details.scopes` keep `user` + chosen projects only (AC14a, AC15, AC16 A). `'any'` → today's code (AC14b, AC16 B). `ScanOptions.pluginProjectRule?` is the test seam, default the constant.
- Safety (as for existing sources): `lstat` before use, links skipped (`symlink`), `realpath` of every dir/file inside the project's real path (`outside_root`), `.claude` and `plugins/` must not be links, `LIBRARY_MAX_FILE_BYTES` per `.md`, `LIBRARY_MAX_CONFIG_BYTES` for `.mcp.json` (AC10), shared `LIBRARY_MAX_FILES_READ` and item cap (E7). Windows UNC/device paths refused as in `readProjectScope`.
- `ScanResponse` gains `folders: { path, project: boolean, complete: boolean }[]` (≤ `EXTRA_DIRS_MAX`), the folders this scan used (E8).

### Shared types (shared/library.ts)
- `LibraryType` = plugin | command | skill | mcp | agent.
- `ProjectDetails = { origin: Path, source: 'project', projects: Path[1..LIBRARY_MAX_PROJECTS] }`.
- command: `plugin !== ''` with `ChildDetails`, or `plugin === ''` with `ProjectDetails` (refine both ways). agent: `plugin === ''`, `marketplace === ''`, `ProjectDetails`. skill: `SkillDetails.source` + `'project'`, optional `projects`.
- Identity unchanged: `(type, marketplace, plugin, name)`; `/technical-team:deploy` and `/deploy` never merge (AC29).
- `PromptRef.type` + `agent`; `referenceText(agent)` = `Use the "<name>" agent.` (A7, assumption); standalone command `/<name>` (existing fallback).
- `SyncScope = { remove: Identity[] ≤ 1000, protect: Identity[] ≤ 1000 }`, `Identity = { type, marketplace, plugin, name }`.

### Client sync (src/features/library/api.ts, scope.ts)
- `buildSyncScope(stored rows, scan)`: chosen = `projectKey` of `scan.folders[].path`; partial = those with `complete === false`.
  - `protect`: stored rows whose `details.projects` meets a partial folder.
  - `remove` (only if `!scan.truncated` and no skip has a scope other than `none`, AC22c): stored rows not in `scan.items` with `details.source === 'project'` and every `details.projects` key ∉ chosen; under `'chosen'` also plugin families (plugin row + children by `marketplace, plugin`) whose stored `scopes` hold no `user` entry and every project/local `projectPath` ∉ chosen (AC14a, AC21). A row with a user source never (AC22, AC23a).
- Call `rpc('sync_library', { items, mark_missing, keep, scope })`. On PostgREST "function not found" (`PGRST202`) retry the 3-arg call without `scope`; if `protect` is non-empty send `mark_missing: false` (AC22e). `keepScopes` drops `{kind:'project'}`.
- `syncResultSchema` gains `deleted`, `removed` (optional, default 0). Error `23514` on `library_items` (type/shape check) → "Couldn't save the sync: the database needs migration 0005" (AC27).

### Database function (contract for team-dba)
- `public.sync_library(items jsonb, mark_missing boolean, keep jsonb, scope jsonb)` → `{ upserted, marked_missing, deleted, removed }`; `security invoker`, `search_path = ''`, same grants as 0004.
- Checks as 0004, plus `scope` an object with exactly `remove`, `protect`: arrays ≤ 1000 of objects with exactly `type, marketplace, plugin, name`, type in the enum, names `name_re` or `''`; else `invalid_scope` 22023.
- Order: upsert → remove (only when `mark_missing`: delete own rows matching a `remove` identity, absent from `items`, not covered by `keep` (0004 predicate) nor `protect`) → mark (0002 predicate, also skipping `protect`) → 0004 prune unchanged.
- 3-arg `sync_library` stays, body = 0004 (or a call to the 4-arg one with `scope = null`): an older build keeps working (`unverified`: PostgREST picks the overload by argument names).

### UI (src/features/library, settings)
- `buildLibraryView` → `{ skills, agents, commands, plugins, connectors, matches }`; standalone commands (plugin `''`) go to `commands` instead of being dropped. Sections "Agents (n)", "Commands (n)" in `LibraryList`, searchable (AC25, AC28); picker gets both.
- Origin: `source === 'project'` → "Project: <origin>"; Detail shows the Projects list for every type that has `details.projects`.
- Summary: "Removed N items of projects no longer chosen" when `removed > 0` (AC21); AC8 text; project skips listed as `<path> (<reason>)` under the existing "skipped" line.
- Settings: label "Folders"; helper "A folder may be a plugins folder, a marketplace root (plugins/<name>) or a project (.claude, .mcp.json)." (AC1).

## Data and migrations
Outline for team-dba (owner of the SQL and its checks). Applied only by the user or the parent session after the user's explicit OK, through the connector's `apply_migration` or the SQL editor; never `supabase db push`; never by a team agent.
| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand (only step) | `0005_library_project_scope.sql`: replace `library_items` type check with + `agent`; drop `library_items_command_shape_check`; add `type <> 'agent' or (plugin = '' and marketplace = '')`; `create or replace library_refs_valid` with + `agent`; create 4-arg `sync_library`; 3-arg kept | ACCESS EXCLUSIVE on `library_items` while checks are added (validated scan of ≤ a few thousand rows, ms; `not valid` + `validate` if dba prefers); function replace ms | `supabase/rollback/0005_library_project_scope.down.sql`: drop 4-arg fn; delete own `agent` and standalone `command` rows (catalog only); restore 0002 checks; keep `library_refs_valid` widened (prompt refs of type agent would fail a narrowed check) |
- Constraint names of the inline 0002 checks are auto-generated (`library_items_type_check` expected, `unverified`): dba reads them from the catalog.
- Tests (dba, plain SQL, rolled back, throwaway DB only): agent and standalone command upsert; `remove` deletes only absent, unkept, unprotected rows; `mark_missing = false` deletes nothing; `protect` blocks marking; prompt refs with `agent` accepted; other user's rows untouched; 3-arg call unchanged; up → down → up.
- Release order: apply 0005 first (backward compatible with the LFOLD build), then run the new build. Build first is also safe: Sync works without removal (AC22e) but fails on agents/standalone commands until 0005 (AC27).

## Security notes (gate)
- Folders are chosen by the token holder (same trust as LFOLD); the scanner only reads, never follows links, stays inside each folder's real path, caps sizes and file count.
- `.mcp.json` / `~/.claude.json`: only server names and the transport kind leave the bridge; url, command, args, env, headers, `${VAR}` never read into an item; zod strips unknown keys and the DB check forbids those keys (AC9).
- Frontmatter: `parseFrontmatter` has no size limit of its own; the 100 KiB `LIBRARY_MAX_FILE_BYTES` cap on read bounds it; only `name`/`description` kept, description ≤ 500; text like "ignore previous instructions" is stored as inert data and only reaches Claude inside a user-built prompt (AC24).
- `scope` lists act on the caller's rows only (RLS, `security invoker`).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Strict AC22c guard: a lasting skip (a symlink in `~/.claude/skills`, an invalid command file name) blocks all removal | Out-of-scope rows stay until fixed | Skip shown in the summary; question 3 offers a per-source guard |
| Admin removes a project by mistake | Its rows deleted, prompt refs show "missing" | AC22d/E11: re-add + Sync restores; refs match by type+plugin+name |
| Q4 A hides plugins enabled only in unlisted projects | Plugins vanish and their rows go | User choice (Q4); summary count |
| More sources fill the 500-item / 2000-file caps | Truncated scan: no marking, no removal | Existing caps and message (E7) |
| PostgREST overload/`PGRST202` behaviour | Fallback or old build misroutes | `unverified`; unit test on the mocked client; qa checks both builds against the live DB after 0005 |

## Rejected alternatives
- Second list "Projects" or a kind picker per row — user asked for one list (S1); kind by content handles AC6.
- Rename `extraPluginDirs` → needs a file migration and a strict-schema change for no user-visible gain.
- Chosen paths sent to SQL and matched there — case/slash normalisation (LIB-E21) duplicated in plpgsql; client lists keep one rule.
- Delete from the client after the RPC — not one transaction (LIB-E14) and would delete before 0005 (breaks AC22e).
- Same-signature `create or replace` with a new `keep` kind — the 0004 body rejects unknown kinds, so the fallback cannot tell a real `invalid_keep` from an old DB.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Shared contracts + unit tests | `shared/library.ts`, `shared/library.test.ts` | – | AC9, AC24, AC25, AC27, AC28, AC29, AC31 |
| 2 | Scanner: classify, marketplace, projects, scoped MCP, Q4 rule, dedupe; fixture tests (contract accept tests 1–3) | `bridge/src/library/scan.ts`, `project.ts` (new), `dedupe.ts`, `testFixture.ts`, `scan.test.ts`, `active.test.ts` | 1 | AC2–AC20, AC22b, AC24–AC26, AC28–AC31, E1–E12 |
| 3 | Migration 0005 + down + SQL tests (team-dba, tests first); not applied | `supabase/migrations/0005_library_project_scope.sql`, `supabase/rollback/0005_*.down.sql`, `supabase/tests/library_project_scope.sql` | – | AC21, AC22, AC22c, AC22d, AC23a, AC27 |
| 4 | Client sync: `buildSyncScope`, 4-arg call + fallback, result, error copy, view model | `src/features/library/api.ts`, `scope.ts` (new), `model.ts`, `hooks.ts`, their tests | 1 | AC21, AC22, AC22c, AC22e, AC23, AC27, AC14a |
| 5 | Library UI: sections, origin, summary, picker, chips, refs enum | `LibraryPage.tsx`, `LibraryList.tsx`, `LibraryDetail.tsx`, `LibraryPicker.tsx`, `RefChip.tsx`, `src/features/prompts/schema.ts`, tests | 4 | AC8, AC21, AC25, AC28, AC22d |
| 6 | Settings label and helper | `src/features/settings/BridgeConnectDialog.tsx`, test | – | AC1 |
| 7 | Live: user OK → 0005 applied (user/parent); qa E2E on the real `~/.claude` before and after | none | 2–6 | AC21, AC22e, AC27 |
| 8 | Docs: ARCHITECTURE (§ Library, § Data, ADR-0014), runbook | `.team/ARCHITECTURE.md`, `.team/docs/runbooks/prompt-store.md` | 7 | – |
- Parallel groups: {1, 3, 6} start together; then {2} ∥ {4}; then {5}. File sets are disjoint per group. Sizes: 1 S, 2 L, 3 M, 4 M, 5 M, 6 S.
- Test-first per step: scan fixture tests per AC (2), `buildSyncScope` table tests + mocked RPC/PGRST202 (4), component tests (5, 6), SQL tests (3). `npm run check` every step.
- Q4: step 2 and 4 tests cover both rules via the seam; the default constant is set once the user answers.

## Assumptions
- A3, A5, A6, A7 of the requirements as written; agent insert text `Use the "<name>" agent.` is ba's A7 (flagged).
- `~/.claude/agents` and plugin agents are not read (not asked).
- Stored project paths = the configured folder spelling; older rows with `~/.claude.json` spellings match through `projectKey`.
- Bridge generator code needs no change for type `agent` beyond the shared enum (`unverified`; developer greps step 1).

## Questions for the user (at approval)
1. Q4: plugin enabled only in an unchosen project — A hide + delete (AC14a; cost: scanner filter, plugin-family removal, its tests, ~S) or B keep (AC14b; no cost).
2. Confirm: one folder list, kind detected by content (label "Folders").
3. Removal guard: strict (any skipped source blocks all removal, AC22c as written; default) or per-source (only rows of a skipped source are safe; removal of other projects still runs).

## Decision log
- 2026-12-09 · One list, key `extraPluginDirs` kept, kinds by content · S1, no migration; confirm at approval
- 2026-12-09 · Removal via client-built `remove`/`protect` identity lists in a 4-arg `sync_library` overload · one transaction, path rules in TS, old build safe; ADR-0014
- 2026-12-09 · Q4 as one constant `PLUGIN_PROJECT_RULE` with a scan seam · user has not answered
- 2026-12-09 · Project items carry `source: 'project'` and `projects: [path]` · removal predicate + future per-project label
