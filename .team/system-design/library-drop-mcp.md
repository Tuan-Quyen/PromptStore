# library-drop-mcp — system design

Status: draft

> Story LNOMCP. Decision: ADR-0019 (supersedes ADR-0018). Removal only: no new module, contract or dependency.

## Approach
- `mcp` stops being a Library item type. Items are `command | skill`; nothing produces, lists, imports or sends an mcp item.
- Stored references stay readable: `prompts.refs` and `generator_sessions.library_items` may hold old `mcp` refs; they parse, show as missing, and are never written new.
- Existing `library_items` rows with type `mcp` are hidden by the list query (like legacy `plugin` rows) until dba deletes them with the user's OK.
- The scan keeps plugins of every scope (commands, skills), `~/.claude/skills`, origins (user/local/project) and `disabled`; it stops reading `~/.claude.json`, `.mcp.json`, `plugin.json`.
- Trade-off: one legacy ref type (`RefType` with `mcp`) beside the item type, in exchange for no data loss, no prompt editor change and no migration.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/library.ts` | `LibraryType` = `command, skill`. New `RefType` = `command, skill, mcp` (stored refs only, doc: legacy, never produced); `PromptRef.type` = `RefType`. `LibraryCatalog` items use `LibraryType` (turn requests reject mcp). Drop `Transport`, `transport` from `itemFields`, `transportOnlyMcp`, the claude.ai refine; `ScanOrigin.scope` = `user, local, project`; standalone-skill refine = `plugin !== '' \|\| every origin user`. `SkippedEntry.source` = `installed_plugins, user_skills, claude_settings`. Drop `LIBRARY_MAX_PROJECTS`. Keep `referenceText` case `mcp` (legacy refs). |
| shared | `shared/libraryFiles.ts` | Drop `transportOf`, `serversOf`, `isServer`, `mcpItems`, `.mcp.json` branch of `pluginItems`; skill/command builders lose `transport`. Header comment updated. |
| bridge | `bridge/src/library/scan.ts` | Drop `readClaudeJson`, `loadUserMcp`, `loadProjects`, `projectRoot`, `MAX_PROJECT_FOLDERS`, `loadClaudeAi`, `CLAUDE_AI`, `loadPluginJson`, `MAX_PLUGIN_MCP_FILES`, `.mcp.json` read in `loadPluginChildren`, claude.ai filter in `merge`; `RANK` without claude.ai. Keep `loadSettings`, `loadInstalled`, `pluginOrigins`, `folderOrigin`, `usablePath`, `shown`, `disabled`. Doc comment: ADR-0019. |
| bridge | `bridge/src/routes/library.ts` | No change (shape comes from `ScanResponse`). |
| bridge | `bridge/src/prompts/generate.ts` | `LIBRARY_NOTICE` and `LIBRARY_EMPTIED_NOTICE`: "command, skill or MCP server" → "command or skill". `resultRules` "never generate an MCP server configuration" stays (output rule, not Library). Brief placed LIBRARY_NOTICE in `catalog.ts`: wrong file. |
| frontend generator | `src/features/generator/catalog.ts` | `toCatalog` keeps `command`/`skill` only; doc comment. |
| frontend library | `api.ts` | `list`: `.in('type', ['command','skill'])` instead of `.neq('type','plugin')`; `COLUMNS` and `fields` drop `transport` (column stays, defaults null). |
| frontend library | `model.ts` | `LibraryRow` drops `transport`; `LibraryView` drops `connectors`; `TypeFilter` drops `mcp`; `classify` drops the transport compare/merge. |
| frontend library | `AddItemDialog.tsx`, `addSources.ts`, `github.ts` | Type switch Plugin \| Skill only; drop MCP picker, drop zone text, `mcp()` source, `NOT_MCP`, transport detail; GitHub stops fetching `.mcp.json`. |
| frontend library | `ImportDialog.tsx`, `ItemTickList.tsx` | Drop transport in `toDraft`/detail, claude.ai note and `hasClaudeAi`, `Connectors` section, `TickType`/labels `mcp`. Origins label and `disabled` mark stay. |
| frontend library | `LibraryPage.tsx`, `LibraryList.tsx`, `LibraryDetail.tsx`, `LibraryPicker.tsx` | Drop MCP toggle, Connectors sections, transport badges, `TYPE_WORD.mcp`, mcp detail block; copy "commands and skills". Collapse/expand untouched. |
| frontend library | `RefChip.tsx` | No logic change: keeps the `mcp` icon/label for legacy refs (typed by `RefType`). |
| prompts | `src/features/prompts/schema.ts` | No change: its inline ref enum keeps `mcp`, so a prompt with an old mcp ref still saves. |
| tests | see plan | Each changed file's tests updated; mcp-positive cases become rejections or are removed. |

## Contracts
- `GET /api/library/scan` → 200 `ScanResponse` = `{ items: ScannedItem[], skipped: SkippedEntry[], truncated }`.
  - `ScannedItem` (strict) = `{ type: command|skill, plugin, name, description, argument_hint?, origins: ScanOrigin[1..20], disabled }`; no `transport` key (strict: a key present is an error).
  - `ScanOrigin` = `{ scope: user|local|project, path, missing }`; `SkippedEntry.source` ∈ `installed_plugins, user_skills, claude_settings`.
  - Errors unchanged: 404 `claude_dir_not_found`, 500 `internal_error`.
- `POST /api/generator/turn`: `libraryItems` items with type `mcp` → 400 `invalid_request` (Zod, `TurnRequest.libraryItems` = `LibraryCatalog`). Rest unchanged.
- `LibraryItemDraft` = `{ type: command|skill, plugin, name, description, argument_hint? }`; `type: 'mcp'` → parse error (AC `shared/library.test.ts::rejects type mcp`).
- `PromptRef` / `LibraryItemInputs` (stored data): accept `mcp` (read compatibility); no code path creates one.
- Browser and bridge must run the same build: an old bridge's response (with `transport`, `claude.ai`) fails the strict schema → "Bridge unreachable" until restart (as ADR-0018).

## Data and migrations
- No migration in this story. `library_items.type` check (0002) keeps `mcp`, `transport` column and check stay; `library_refs_valid` keeps `mcp`.
- Existing 9 `mcp` rows: hidden by `api.ts:list`, not counted in the client 500 cap, unreachable in UI; refs to them show missing. Deletion: dba proposes, user confirms (out of scope).
- Tightening the type check to drop `mcp` is only possible after those rows are deleted; value is low (single admin, RLS, no UI path writes mcp). Recommendation: skip; if wanted, dba files `0006_library_type_no_mcp.sql` (file only, never `supabase db push`) after deletion, and never tightens `library_refs_valid` (old prompt refs).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| A prompt holds an mcp ref | Editor/list must not break | `RefType` keeps `mcp`; prompts `schema.ts` untouched; chip shows missing |
| Old session `library_items` holds mcp | Session load must not fail | `LibraryItemInputs` built on `PromptRef` (tolerant); only `LibraryCatalog` is strict |
| Stale bridge after update | Import fails | Same build both sides; restart (ARCHITECTURE § Operations) |
| Hidden mcp rows linger | Invisible data | dba deletion proposal right after this story |

## Rejected alternatives
- Show existing mcp rows as deletable — keeps an MCP section/type in the UI, contradicts AC "no MCP anywhere".
- Strip mcp refs from prompts on read — silent data change on next save; no gain.
- Drop `mcp` from `PromptRef` too — the editor (`schema.ts` refs) and old sessions would fail to parse.
- Constraint migration now — fails while the 9 rows exist; needs a hosted DB write (out of scope).

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 (LNOMCP-T1) | Shared schema + file builders without mcp/transport/claude.ai; scan without `~/.claude.json`, `.mcp.json`, `plugin.json`; notice text; catalog filter | `shared/library.ts`, `shared/library.test.ts`, `shared/libraryFiles.ts`, `shared/libraryFiles.test.ts`, `bridge/src/library/scan.ts`, `bridge/src/library/scan.test.ts`, `bridge/src/library/library.qa.test.ts`, `bridge/src/routes/library.test.ts`, `bridge/src/prompts/generate.ts` (+ `generate.test.ts`, `prompts/library.qa.test.ts` if they assert the text), `src/features/generator/catalog.ts` (+ its test, `tests/result/harness.tsx` fixture if it feeds a turn) | – | `shared/library.test.ts::rejects type mcp`, `bridge/src/library/scan.test.ts::scan returns no mcp items from any scope` |
| 2 (LNOMCP-T2) | Library UI and model without MCP; list hides mcp rows | `src/features/library/{api,model,addSources,github}.ts`, `{AddItemDialog,ImportDialog,ItemTickList,LibraryPage,LibraryList,LibraryDetail,LibraryPicker}.tsx` and their tests, `lman.filters.qa.test.tsx`, `lman.e2e.test.tsx`, fakes `generator/tests/flow/fakeLibraryDb.ts`, `prompts/fakePromptsDb.ts` | 1 (types) | `ImportDialog.test.tsx::import lists no MCP section`, `LibraryPage.test.tsx::type filter has no MCP option and list has no MCP section`, `AddItemDialog.test.tsx::add item offers no MCP type`, live check |
| 3 | `npm run check`, live check in browser pane (Library, Import, collapse) | – | 2 | all |
- T1 and T2 touch different files but T2 needs T1's types: run in order, not in parallel.

## Decision log
- 2026-12-10 · mcp removed as item type; stored refs keep a legacy `mcp` value · user "Xoá khỏi Library"; no data loss, no prompts change
- 2026-12-10 · existing mcp rows hidden by the list query, not shown deletable · AC "no MCP anywhere"; deletion is dba + user
- 2026-12-10 · no constraint migration in this story · fails while rows exist; low value for one admin under RLS
- 2026-12-10 · scan stops reading `~/.claude.json` and `plugin.json` · only mcp came from them; smaller read surface
