# library-collapse-mcp-import — system design

Status: draft

> **Budget:** ≤ 200 lines per story. Contracts, not code walk-throughs — cite `file:symbol`, never copy constants. Change → rewrite the section.
> Story LCOL. Requirements `.team/requirements/library-collapse-mcp-import.md` (AC1..AC10 collapse: built in LCOL-T1, no design; this file covers AC11..AC23, E1..E11). ADR-0018 (amends ADR-0015, ADR-0006).

## Approach
- Extend `bridge/src/library/scan.ts` with more read-only sources; keep its safety helpers (`readText`, `listDir`, `dirInfo`), caps and field-by-field projection. No new route, no client input, no CLI spawn.
- Each scanned item gains scan-only `origins[]` and `disabled`; the strict `shared/library.ts:ScannedItem` names them, `src/lib/bridge.ts:scanLibrary` re-validates unchanged. `ImportDialog.tsx:toDraft` already copies only draft fields, so origin never reaches Supabase (AC19).
- Merge, not first-wins: items with one identity (`refKey`) become one row with every origin (E1); fields (description, transport) come from the first origin in order User → Local → Project → claude.ai (E2).
- Trade-off chosen: origin shown but not stored = no migration and no LPROJ-style state, at the cost that the Library list cannot later show where an item came from.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/library.ts` (+ `shared/library.test.ts`) | `ScanOrigin`, `ScannedItem` + `origins`, `disabled`; `SkippedEntry.source` + `projects`, `claude_settings`, `plugin_json`; `LIBRARY_MAX_PROJECTS`, `LIBRARY_MAX_ORIGINS`, `LIBRARY_MAX_PATH` |
| bridge | `bridge/src/library/scan.ts`, `bridge/src/library/scan.test.ts` | New loaders, merge, disabled; header comment says "every scope the CLI shows" |
| client | `src/features/library/ImportDialog.tsx`, `ItemTickList.tsx`, `LibraryPage.tsx` (+ their tests) | Origin labels, disabled mark, claude.ai note, "folder not found", new copy |
| docs | `.team/ARCHITECTURE.md` § Library | After build (architect) |
| untouched | `bridge/src/routes/library.ts`, `src/lib/bridge.ts`, `api.ts`, `hooks.ts`, migrations, `shared/libraryFiles.ts`, Add item, `scripts/verifyDist.ts` | — |

## Contracts
### `GET /api/library/scan` (route, guard, 404 `claude_dir_not_found`, 500 unchanged)
200 body `ScanResponse` (strict, unchanged keys `items`, `skipped`, `truncated`). Each item:
- Draft fields as today: `type`, `plugin`, `name`, `description`, `argument_hint`, `transport`.
- `origins`: `ScanOrigin[]`, 1..`LIBRARY_MAX_ORIGINS`, no two equal, sorted User → Local → Project → claude.ai, then path.
- `disabled: boolean` — the plugin is `false` in `~/.claude/settings.json` `enabledPlugins` (AC17); always `false` for `plugin === ''`.
- `ScanOrigin` = strict `{ scope: 'user' | 'local' | 'project' | 'claude.ai', path: string | null, missing: boolean }`.
  - `path`: the project folder, home prefix replaced by `~`, ≤ `LIBRARY_MAX_PATH` chars, no control chars; required for `local`/`project`, `null` for `user`/`claude.ai`.
  - `missing`: the folder does not exist (lstat ENOENT/ENOTDIR) (E3); `false` for `user`/`claude.ai`.
- Refines: `claude.ai` ⇒ `type mcp`, `plugin ''`, `transport null`, `description null`. A non-mcp item with `plugin ''` (standalone skill) has only `user` origins.
- Errors: unchanged. A body failing the schema → client `unreachable` (`src/lib/bridge.ts:scanLibrary`).
- `skipped[].source` adds `projects` (a project folder or its `.mcp.json`), `claude_settings` (`~/.claude/settings.json`), `plugin_json` (a plugin's `plugin.json` or its `mcpServers` file). Never a path (E6, E7).
- `truncated` also set when the projects cap, origins cap or any existing cap is hit.

### Sources (scan.ts), in load order
1. `~/.claude.json` read once (`LIBRARY_MAX_CONFIG_BYTES`; invalid → `claude_json` skip, other sources still read, E6). Keys used: `mcpServers`, `projects`, `claudeAiMcpEverConnected`; nothing else.
2. `~/.claude/settings.json` (`LIBRARY_MAX_CONFIG_BYTES`, absent = none): only `enabledPlugins`; `enabledPlugins["<name>@<marketplace>"] === false` ⇒ `disabled`. Unreadable → `claude_settings` skip, nothing marked.
3. Plugins (`installed_plugins.json`): every entry of every scope. Per plugin key: content from the newest entry (`lastUpdated`) of any scope; origins = one per entry — `user` → `{user}`, `local`/`project` → `{scope, path: projectPath, missing}` (AC15; project-scope plugins are read like local, requirements A). An entry without a valid absolute `projectPath` at local/project scope → `invalid` skip for that entry. One plugin name across marketplaces: first key only (as today).
   - Children as today (commands, skills, `.mcp.json`) plus `.claude-plugin/plugin.json` `mcpServers` (AC16): an object → `mcpItems({ mcpServers })`; a string, or an array of strings (`unverified`: array form) → each a relative file inside the plugin's real path read with `readText(…, dir, LIBRARY_MAX_FILE_BYTES)`, parsed with `serversOf`. Failures → `plugin_json` skip. Same name in both files → one item (merge).
4. `~/.claude/skills` as today (`user`).
5. User `mcpServers` (`user`) (AC11).
6. Projects: keys of `projects`, sorted; a key is used only if absolute, ≤ `LIBRARY_MAX_PATH`, no NUL. For each:
   - `projects[k].mcpServers` → items with origin `{local, path k, missing}` (AC12). `missing` from one `lstat(k)`; a symlinked folder counts as present but its `.mcp.json` is not read.
   - `<k>/.mcp.json` → origin `{project, k}` (AC13): only if `k` is a real directory, not a link; `readText(…, realpath(k), LIBRARY_MAX_FILE_BYTES)` (links refused, must stay inside). Absent = none; invalid/too large → `projects` skip (E7).
   - At most `LIBRARY_MAX_PROJECTS` folders are touched on disk (lstat + read), keys in sorted order; keys past the cap are not used at all (neither their `~/.claude.json` servers nor `.mcp.json`) and `truncated` is set. Keys without `mcpServers` and without `.mcp.json` yield nothing (E8).
7. claude.ai: `claudeAiMcpEverConnected` — array of strings (`unverified` shape; non-array → `claude_json` skip `invalid`). Name rule: drop a leading `claude.ai ` (case-insensitive), whitespace runs → `-`; result must pass `LIBRARY_NAME`, else that entry is skipped `invalid`. Item `{mcp, plugin '', name, description null, transport null}`, origin `{claude.ai}` (AC14, E4). `unverified`: the stored strings' exact form; developer checks names only against the debugger's 6.
- Never read: `projects[*]` keys other than `mcpServers`; `disabledMcpServers`, `enabledMcpjsonServers` (not needed by any AC); project `.claude/` folders, `settings.local.json`; `skills/synced`. A server config gives name + `transportOf` only (AC20).

### Merge and cap (scan.ts end)
- Map by `refKey`: first item keeps its draft fields; later ones add their origins (dedupe equal origins, re-sort, cut at `LIBRARY_MAX_ORIGINS` → `truncated`); `disabled` = OR.
- Then `ScannedItem.safeParse` each row (invalid → skip `invalid`), then `LIBRARY_MAX_ITEMS` as today.

### Shared limits (`shared/library.ts`)
- `LIBRARY_MAX_PROJECTS` = 100 project folders read per scan; `LIBRARY_MAX_ORIGINS` = 20 origins per row; `LIBRARY_MAX_PATH` = 1024 chars. `LIBRARY_MAX_FILES_READ` stays the global file budget.

### Import dialog (`ImportDialog.tsx`, `ItemTickList.tsx`)
- Origin label per row from `origins` (client derives): `user` → "User"; `local` → "Local: <last path segment>"; `project` → "Project: <last path segment>"; `claude.ai` → "claude.ai"; `missing` adds " (folder not found)". Several origins joined with ", " (E1); full paths in the row's `title` (AC12). A plugin group shows the origins of its items once on the header (AC15).
- `TickEntry` gains optional `origin?: string`, `originTitle?: string` and `marks?: string[]` (e.g. "disabled"); `ItemTickList` renders them after the name; the group header shows "disabled" when every item of the group is `disabled` (AC17). Disabled items stay tickable.
- Transport detail: `transport ?? (claude.ai origin ? 'claude.ai connector' : null)`. claude.ai rows sit in the Connectors section with the note "from your connection history; may no longer be connected" under the section (AC14).
- Nothing is pre-ticked (as today), so "unticked" in E3/E4 holds; `missing` rows stay tickable.
- Search also matches the origin label (E8). Copy: description "Pick what to copy from your Claude setup…", empty "Nothing found in your Claude setup" (AC22), skip notice "Some sources couldn't be read. The rest is shown." (E6), `LibraryPage.tsx` copy that says "user scope".
- Grouping, collapse, "Already in your list", cap and Import write unchanged (AC18, AC23, E10, E11).

## Data and migrations
none — `library_items` unchanged; origins and `disabled` are never written; claude.ai items store `transport null`.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| `claudeAiMcpEverConnected` / plugin.json array / `enabledPlugins` location differ from assumption | Missing rows or marks | `unverified` items checked by developer on the real files (names/keys only) before writing tests |
| Hundreds of `projects` keys | Slow scan, file budget | `LIBRARY_MAX_PROJECTS`, `truncated`; no recursion into projects |
| Project path is attacker-shaped (from the user's own `~/.claude.json`) | Reading odd paths | Only `lstat` and one `.mcp.json` per folder, no links, realpath inside the folder, size caps; nothing but names leaves |
| Local paths in the browser | Path disclosure | Dev build only (Import behind `__BRIDGE_ENABLED__`), `~`-shortened, never stored or logged |
| E5 says a claude.ai item stores transport "claude.ai connector" | Spec vs DB check | Stored `transport null`; label is display only (Challenge to ba below) |
| Bridge not restarted after update | "Bridge unreachable" | `tsx watch` restarts on save; runbook note |

## Rejected alternatives
- `claude mcp list` via the bridge — spawns the CLI, parses text, starts every server for health checks.
- Storing origin or `transport 'claude.ai'` — migration and LPROJ-style state for a dialog label.
- One row per origin — duplicate ticks for one saved row (E1).
- A configured project-folder list (LFOLD) — `~/.claude.json` already lists the projects.
- Reading `disabledMcpServers` to mark servers — no AC asks for it; more rules.

## Implementation plan
| Ticket | What | Owner | Files | Depends | Group | ACs / tests first |
|---|---|---|---|---|---|---|
| LCOL-T3 | Shared scan schema: `ScanOrigin`, `origins`, `disabled`, refines, new skip sources, 3 limits | developer | `shared/library.ts`, `shared/library.test.ts` | – | a | AC14 (claude.ai shape), AC20 (strict: url/env key rejected in item and origin), refines |
| LCOL-T2 | Bridge scan: sources 1–7, merge, caps | developer | `bridge/src/library/scan.ts`, `bridge/src/library/scan.test.ts` | T3 | b | AC11–AC17, AC20, AC22, E1–E4, E6–E8; fixture home with each source |
| LCOL-T4 | Import UI: origin labels, marks, claude.ai note, copy | developer | `src/features/library/ImportDialog.tsx`, `ImportDialog.test.tsx`, `ItemTickList.tsx`, `ItemTickList.test.tsx`, `LibraryPage.tsx`, `LibraryPage.test.tsx` | T3, T1 | b | AC11–AC15, AC17–AC19, AC22, AC23, E1–E4 (mocked `scanLibrary`) |
| docs | ARCHITECTURE § Library + decision index; PRODUCT lines named in requirements § Supersedes | architect, ba | `.team/ARCHITECTURE.md`, `.team/PRODUCT.md` | T2, T4 | c | — |
- T2 ∥ T4 after T3 (disjoint files). T4 waits for LCOL-T1 (same `ItemTickList.tsx`, uncommitted).
- Proposed contract accept tests (replace `scan.test.ts::lists every user-scope MCP server the claude CLI lists`):
  - `bridge/src/library/scan.test.ts::lists user, local, project, plugin and claude.ai MCP servers once each with all origins`
  - `src/features/library/ImportDialog.test.tsx::shows origin labels, a disabled mark and the claude.ai note, and imports without origin`
- Gates: code-reviewer ∥ qa (smoke on the real `~/.claude`, names only) ∥ security (new file reads and path exposure).

## Decision log
- 2026-12-10 · Import reads local/project/plugin-any-scope MCP, plugin.json `mcpServers`, claude.ai history names; disabled plugins marked · user decision; ADR-0018
- 2026-12-10 · One row per identity with all origins; origin and `disabled` scan-only, never stored · requirements E1, out of scope "storing origin"
- 2026-12-10 · claude.ai connector stored with `transport null`, labelled in the dialog · 0002 transport check; no migration
- 2026-12-10 · Projects = `~/.claude.json` `projects` keys, ≤ 100 folders read, no links · no folder config (LFOLD lesson)
