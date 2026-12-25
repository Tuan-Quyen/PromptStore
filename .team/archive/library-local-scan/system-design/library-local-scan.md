# library-local-scan — system design

Status: draft

> Story LLOCAL. Requirements: `.team/stories/LLOCAL.json` (contract, user decision 2026-12-18). Frontend: `.team/frontend-design/library-local-scan.md`. ADR: `.team/adr/ADR-0022-library-live-user-scope-mirror.md` (supersedes ADR-0015, amends ADR-0019 and ADR-0009).

## Approach
- The Library stops being a Supabase table. It is a live, read-only mirror of Claude Code **user scope** on this machine, read through the existing bridge route `GET /api/library/scan` (ADR-0006 guards kept) on each use. Nothing is stored: not in Supabase, not in localStorage.
- The route keeps its path, guard chain and "reads nothing from the request" rule; its response shape changes from a flat import list with origins to a grouped mirror: standalone skills, user-scope plugins with their commands, skills and MCP server names, user-scope MCP server names.
- The browser holds the scan in one TanStack query (`['library','scan']`) read by every consumer: Library page, picker, ref chips, copy toast, Generator catalog.
- `useLibrary()` keeps its name and returns the scan flattened to referenceable entries, so consumers change little.
- Hosted build (ADR-0009): no Library route, nav item, picker or scan code. Stored `prompts.refs` stay and render as plain chips (status `unknown`).
- No migration. `library_items` and its rows stay, unread and unwritten, until a separate user OK (dba).
- Trade-off chosen: a mirror that is always current and never stores machine data, at the cost of no Library on hosted and no Library while the bridge is down.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/library.ts`, `shared/libraryFiles.ts` | `LibraryScan` contract replaces `ScannedItem`/`ScanOrigin`/`ScanResponse`; drop drop/repo/origin limits; drop browser-only `pluginItems`/`PluginSource` |
| bridge | `bridge/src/library/scan.ts`, `routes/library.ts` (doc only) | user-scope only; plugin `plugin.json` description + MCP names; `~/.claude.json` top-level `mcpServers` keys; no origins, no project folders |
| frontend lib | `src/lib/bridge.ts:scanLibrary`, `src/lib/queryKeys.ts` | parse `LibraryScan`; key `library.scan` replaces `library`, `libraryPages`, `libraryPage` |
| library | `src/features/library/{hooks,model,index}.ts`, `LibraryPage`, `LibraryList`, `LibraryDetail`, `LibraryPicker`, `RefChip` | scan query, flatten, refStatus against the scan, mirror page per frontend design |
| library (deleted) | `api.ts`, `servePage.ts`, `AddItemDialog`, `ImportDialog`, `ItemTickList`, `DeleteLibraryItemsDialog`, `skillArchive*`, `github.ts`, `addSources.ts`, `dropFiles.ts`, `lman.e2e.test.tsx`, `lman.filters.qa.test.tsx` + their tests | removed |
| generator | `catalog.ts`, `IdeaPage.tsx`, `SessionPage.tsx` | catalog from the scan; idea line copy |
| prompts | `PromptEditor.tsx`, `useMissingRefs.ts` | picker/Insert local only; chips read the scan |
| app | `router.tsx`, `navigation.ts`, `HealthBadge.tsx`, `generator/BridgeProgress.tsx`, `settings/BridgeConnectDialog.tsx` | `/library` and nav item bridge-only; copy "Import" → "the Library" |
| infra | `vercel.json`, `scripts/verifyDist.ts` | CSP drops `api.github.com`, `raw.githubusercontent.com`; hosted dist must not contain `library_items` |

## Contracts
- **`GET /api/library/scan`** (bridge, guard chain unchanged; no body, query or header read).
  - 200 `LibraryScan` (all objects strict; unknown key = schema error, so a secret cannot pass):
    - `skills: { name, description }[]` — `~/.claude/skills/<dir>/SKILL.md` (not `synced/`).
    - `plugins: { name, marketplace, description, disabled, commands: { name, description, argument_hint }[], skills: { name, description }[], mcpServers: { name }[] }[]`.
    - A plugin = a key of `installed_plugins.json` with a `scope: "user"` entry; `description` from `<plugin>/.claude-plugin/plugin.json`.
    - Plugin MCP names = keys of `mcpServers` in that `plugin.json` and in `<plugin>/.mcp.json` (Claude Code docs: plugins define MCP servers in either).
    - `disabled` = `enabledPlugins["<name>@<marketplace>"] === false` in `~/.claude/settings.json`.
    - `mcpServers: { name }[]` — keys of the top-level `mcpServers` of `~/.claude.json` (user scope per Claude Code docs, code.claude.com/docs/en/mcp "User-scoped servers are stored in ~/.claude.json"). `projects` is never read (local scope).
    - `skipped: { source: 'installed_plugins' | 'user_skills' | 'claude_settings' | 'claude_json', reason: SkipReason }[]` ≤ 100; `truncated: boolean`.
  - Names: every name matches `LIBRARY_NAME` or is skipped `invalid`; descriptions via `libraryFiles.ts:cleanDescription` (≤ 500); sorted by name; a plugin name once (first marketplace kept, as today).
  - Secrets: MCP values (command, args, url, env, headers, type) never enter the result; only `Object.keys` of `mcpServers`.
  - Caps: skills + plugin commands + plugin skills + all MCP names ≤ `LIBRARY_MAX_ITEMS`, else `truncated`; lstat/realpath containment and file budget unchanged.
  - Sizes: `~/.claude.json`, `installed_plugins.json` ≤ `LIBRARY_MAX_CONFIG_BYTES`; `plugin.json`, `.mcp.json` ≤ `LIBRARY_MAX_FILE_BYTES`.
  - Errors (unchanged): 404 `claude_dir_not_found`, 500 `internal_error` fixed text; 401/403 guard. Browser side (`src/lib/bridge.ts:scanLibrary`): `not_configured`, `unreachable` (incl. a 200 failing the strict schema = old bridge), `aborted`.
  - Compatibility: breaking shape change; browser and bridge ship together (same rule as ADR-0019). An old bridge yields "Couldn't scan Claude — Restart the bridge" (frontend design ST7).
- **Scan query** (`src/features/library/hooks.ts:libraryScanQuery`): key `['library','scan']`, `staleTime 30_000`, one retry on `unreachable` (as `bridge.ts:shouldRetryHealth`), `refetchOnWindowFocus: true`.
  - Library page: `refetchOnMount: 'always'` (scan on open); Scan again = `refetch()`; a failed refetch keeps the last data. Picker and Generator reuse a scan < 30 s old.
  - Hosted: the query is never built (`__BRIDGE_ENABLED__` constant-folded), so `scanLibrary` leaves the bundle.
- **Flattened entry** (`model.ts`): `LibraryRow` becomes `{ id, type: RefType, plugin, name, description, argument_hint?, disabled }`, `id = refKey`. MCP from `~/.claude.json` has `plugin ''`; plugin MCP has `plugin = <plugin>`. Plugins are not entries.
- **`?item=` key**: `refKey` (`type|plugin|name`) for skill, command, MCP; `plugin||<name>` for a plugin. Unknown or old uuid values → "Select an item".
- **refStatus(ref, scan)**: `unknown` while loading, on error, on hosted. `missing` only when the scan succeeded, is not truncated and the ref's source was not skipped; else `present` when an entry has its `refKey`.
  - Source of a ref: skill with plugin '' → `user_skills`; plugin command/skill/MCP → `installed_plugins`; MCP with plugin '' → `claude_json`.
- **Generator catalog** (`catalog.ts:toCatalog`): entries of type command | skill, not `disabled`, one per `refKey`, ≤ 500. MCP names are not sent: `TurnRequest.libraryItems` (`LibraryCatalogItem`, command | skill) and the bridge P1 prompt are unchanged (ADR-0020).
- **References**: `PromptRef` / `referenceText` unchanged; `mcp` is a live ref type again (`Use the "<name>" MCP server.`); DB check `0002:library_refs_valid` already allows `mcp`. No plugin ref type (see Q2).
- **Unchanged**: `prompts.refs` (stored, ≤ 50), `generator_sessions.library_items` (new sessions store `[]`; old rows parse via `LibraryItemInputs`; `machine.ts` filters `mcp`).

## Data and migrations
none — no schema change. `library_items` (rows, RLS, `sync_library`, 0004) stays unread and unwritten; dropping it needs a separate user OK and a dba plan. `supabase/tests/rls.live.test.ts` library tests stay (they test the table, not the app).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| User-scope MCP is often empty: ADR-0018 found the CLI's servers in local/project scope and claude.ai, not user `mcpServers` | MCP section near empty; user surprise | Empty-section copy names user scope; plugin MCP names listed; Q1 on claude.ai connectors |
| `~/.claude.json` holds MCP keys and account data | Secret leaves the bridge | Only `Object.keys(mcpServers)` read; strict schema; secrets test on the serialized response; fixed error texts; security gate |
| Refs saved from `library_items` name items not installed here | Chips turn "missing" after the switch | Intended (mirror); text unchanged; missing only on a complete scan |
| Old bridge process, new browser | Scan refused | Strict parse → "Restart the bridge" copy |
| Bridge down | No Library, picker, missing marks | Status `unknown`, never false "missing"; Generator runs with `[]` (today's `loadCatalog` rule) |
| `scanLibrary` pulled into hosted bundle via the shared hook | verify:dist fails | Query built only under `__BRIDGE_ENABLED__`; `npm run verify:dist` already forbids `/api/library/scan` |
| Plugin `.mcp.json` / `plugin.json` layout: `unverified` beyond the docs quote | Plugin MCP names skipped | Skip with reason, never crash |

## Rejected alternatives
- Keep `library_items` as a cache synced from the scan — user decision: no Supabase; brings back Sync, stale rows and prune rules (ADR-0015 context).
- Persist the last scan in localStorage — a stale mirror; a scan is local file reads.
- `claude mcp list` / `claude plugin list` through the CLI — spawns Claude, parses text, health-checks (starts) servers (ADR-0018, ADR-0003).
- Keep the flat `ScannedItem` list with a `plugin` type — loses plugin → children nesting the page and picker group by.
- A second route (`/api/library/mirror`) beside the old one — the old shape has no consumer left.
- Send MCP names to Generator P1 — no description to choose by; changes the bridge prompt and `TurnRequest` (out of scope; keyword matching story).
- Hosted read-only Library from Supabase — contradicts the user decision.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Scan contract + bridge reader; remove Import (only consumer of the old shape) | F1 | – | AC1, AC2, R1 |
| 2 | Library data from the scan + mirror page; delete the Supabase Library | F2 | 1 | AC3, AC4 |
| 3 | Generator copy and flow tests on the scan | `src/features/generator/{IdeaPage,SessionPage,BridgeProgress}.tsx`, `tests/flow/generatorFlow.test.tsx`, `tests/clarify/BridgeProgress.test.tsx` | 2 | AC4, R2 |
| 4 | Editor picker and chips on the scan; Insert local only | `src/features/library/LibraryPicker.tsx`(+test), `src/features/prompts/PromptEditor.tsx`, `PromptEditorPage.test.tsx` | 2 | R3 |
| 5 | Hosted: no Library route or nav; copy; dist gate | `src/app/{router,navigation}.tsx/.ts`, `hosted.test.tsx`, `router.test.tsx`, `src/components/HealthBadge.tsx`(+test), `src/features/settings/BridgeConnectDialog.tsx`(+test), `scripts/verifyDist.ts`(+test) | 2 | AC5, R4 |
- Files:
  - F1: `shared/library.ts`, `shared/libraryFiles.ts` (+tests), `bridge/src/library/{scan.ts,scan.test.ts,library.qa.test.ts}`, `bridge/src/routes/{library.ts,library.test.ts}`, `src/lib/bridge.ts` (+test).
  - F1 (cont.): delete `src/features/library/{ImportDialog,ItemTickList}.tsx` + tests; `LibraryPage.tsx` Import button only; `src/components/Icon.test.tsx`.
  - F2: `src/features/library/{hooks,model,index}.ts`, `LibraryPage`, `LibraryList`, `LibraryDetail`, `RefChip` (+tests); the deletes in Components; `src/lib/queryKeys.ts`; `vercel.json`.
  - F2 (cont.): `src/features/generator/{catalog.ts,tests/core/catalog.test.ts,tests/flow/fakeLibraryDb.ts,tests/clarify/IdeaPage.test.tsx}`, `src/features/prompts/{useMissingRefs.ts,fakePromptsDb.ts}`, `src/app/hosted.test.tsx` (api mock only).
- Steps 3, 4, 5 run in parallel (disjoint files). Step 4 also removes the picker's unused `multi` mode (only its tests use `mode="multi"`).
- After the build: `.team/ARCHITECTURE.md` § Library, Hosted build and ADR index rewritten (architect), ADR-0015 → superseded by 0022, ADR-0019/0009 → amended by 0022.

### Acceptance tests (contract.accept, refined)
- AC1 `bridge/src/library/scan.test.ts::user scope only: skills, plugins and MCP server names, never project or local origins` (fixture: local/project plugin entries, `projects[*].mcpServers`, project `.mcp.json` → absent).
- AC2 `bridge/src/library/scan.test.ts::an MCP entry carries only its name, never command, args, url, env or headers` (fixture values with marker secrets; assert `JSON.stringify(result)` lacks every marker, user and plugin MCP).
- AC3 `src/features/library/LibraryPage.test.tsx::lists the bridge scan grouped as Skill, Plugin, MCP with Scan again; no Supabase call`.
- AC4 path fixed: `src/features/generator/tests/core/catalog.test.ts::the generator catalog comes from the scan, not library_items` (the brief's `src/features/generator/catalog.test.ts` does not exist).
- AC5 path fixed: `src/app/hosted.test.tsx::hosted build has no Library nav item and /library redirects to /prompts` (`router.test.tsx` runs with the bridge on; `hosted.test.tsx` stubs `__BRIDGE_ENABLED__` false).
- Proposed extra (orchestrator decides):
  - R1 `bridge/src/routes/library.test.ts::the serialized scan response has no MCP command, url, env or header value`
  - R2 `src/features/generator/tests/core/catalog.test.ts::turned-off plugin items and MCP names are not in the catalog`
  - R3 `src/features/prompts/PromptEditorPage.test.tsx::chips show missing only after a complete scan; MCP can be inserted`
  - R4 `scripts/verifyDist.test.ts::hosted dist has no library_items`

## Open questions (user)
- Q1 claude.ai connectors: no current list on disk (ADR-0018: only the history `claudeAiMcpEverConnected` in `~/.claude.json`; `unverified` today).
  - (a) not listed — **recommended**: account-level, not user scope; the history includes removed ones; Claude Code knows them anyway.
  - (b) list history names labelled "claude.ai, seen before" (small addition to step 1).
- Q2 Plugin-level reference (frontend A1):
  - (a) none — **recommended**: a plugin is not callable, its commands and skills are; "work the same" read as "scanned the same way".
  - (b) ref type `plugin`, line `Use the "<name>" plugin.` — needs a dba migration of `0002:library_refs_valid` (command/skill/mcp only), `PromptRef` and chip changes.

## Decision log
- 2026-12-18 · Library = live read-only mirror of user scope via `GET /api/library/scan`, nothing stored · user decision 2026-12-18 (LLOCAL)
- 2026-12-18 · Scan response grouped (skills, plugins with children + MCP names, MCP names), no origins · user scope only makes origins meaningless; page and picker group by plugin
- 2026-12-18 · MCP names from `~/.claude.json` top-level `mcpServers` keys and user plugins' `plugin.json`/`.mcp.json` keys only · Claude Code docs scope table; ADR-0006 secret rule
- 2026-12-18 · MCP is a referenceable type again; not sent to the Generator · amends ADR-0019; P1 contract unchanged (frontend A2)
- 2026-12-18 · Turned-off plugin items listed and pickable, kept out of the Generator catalog · Claude cannot call them (frontend A3)
- 2026-12-18 · Reference texts unchanged; hosted redirects, no panel · frontend A4, A5; contract AC5
- 2026-12-18 · Scan on Library open and Scan again; picker and Generator reuse < 30 s · frontend A6
- 2026-12-18 · New SkippedEntry source `claude_json` (UI label "MCP servers") · frontend open point
- 2026-12-18 · `library_items` left unused, no migration · deletion needs a separate user OK
