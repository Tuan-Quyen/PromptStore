# library-folder-picker — system design

Status: superseded by story LMAN / ADR-0015 (2026-12-09; the code was removed, never shipped) · was: approved (user 2026-12-09)

> **Budget:** ≤ 200 lines per story. Contracts, not code walk-throughs — cite `file:symbol`, never copy constants. Change → rewrite the section.
> Story LFOLD. Requirements: `.team/requirements/library-folder-picker.md` (LFOLD-AC1..AC27, E1..E9). ADR-0012 (picker), ADR-0013 (identity, prune).

## Approach
- Picker: a browser cannot return an absolute folder path, so the bridge opens the OS's own folder dialog and returns the one chosen path (ADR-0012). New guarded `POST /api/settings/pick-folder`; Settings > Bridge gets rows + "Choose folder" + "Add path"; `PUT /api/settings` body unchanged.
- Folder list (G3): the bridge stores folders `path.resolve`d and deduped; the scan reads each folder once (resolved path, then real path).
- Scan (Q1 reading): filter each plugin copy by "in use" first, then group copies by plugin name only, then pick the newest (LIB-E19) among the copies left (G8). Marketplace leaves the identity but stays a stored column (ADR-0013).
- Sync (Q2 B): `sync_library` gains one step: delete "Not found" plugin families whose plugin name is in this scan under another marketplace, never under a kept (skipped) scope. Same signature and same client call, so the new build works before and after the migration (AC25).
- Trade-offs: native dialog = no dependency, but 3 OS paths checked only by hand; stored marketplace kept as a column = no table migration and few row flips, but the column now means "anchor copy" rather than identity.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/bridgeSettings.ts` | `PickFolderRequest`, `PickFolderResponse`, pick error codes; `folderKey(dir)` (trailing `/` `\` stripped except a root) |
| shared | `shared/library.ts` | `SkipReason` + `no_plugins` |
| bridge | `bridge/src/settings/pickFolder.ts` (new) | pure `pickCommands(platform, env)`, `parsePickResult`, `pickerEnv`; `runPicker` (spawn, timeout, abort, one at a time) |
| bridge | `bridge/src/routes/settings.ts`, `bridge/src/app.ts` | `.post('/settings/pick-folder')`, `pickFolder` seam; PUT applies `normalizeExtraDirs` |
| bridge | `bridge/src/config.ts` | export `normalizeExtraDirs`; `toConfig` applies it |
| bridge | `bridge/src/library/scan.ts` | `loadExtra`: seen by resolved + real path, `no_plugins` skip; `isActiveCandidate` per copy; `pickPlugins` groups by name over active copies; anchor marketplace |
| bridge | `bridge/src/library/enabled.ts`, `dedupe.ts` | unchanged (rules reused) |
| frontend | `src/lib/bridge.ts` | `pickFolder(signal?)` → `string | null` |
| frontend | `src/features/settings/BridgeConnectDialog.tsx:BridgeSettingsForm` | `folders: string[]`, rows + Remove, "Choose folder", "Add path" input + Add, one `addFolder(dir)` |
| frontend | `src/features/library/` Sync summary (component rendering `SyncOutcome.skipped`; exact symbol `unverified`) | text for `no_plugins`: "No plugins found in <path>" |
| data | `supabase/migrations/0004_library_sync_prune.sql` (new, team-dba) | `create or replace` `sync_library(jsonb, boolean, jsonb)` with the prune step |
| scripts | `scripts/verifyDist.ts` | none: `BRIDGE_LEFTOVERS` holds `/api/settings`, which covers the new route |
| docs | `.team/ARCHITECTURE.md` § Bridge API, § Library, ADR index | after approval, with the build |

## Contracts
- `POST /api/settings/pick-folder` — behind `guard.ts:guardChain`. POST + JSON forces a CORS preflight, so no foreign page can open a dialog.
  - Request `PickFolderRequest` = `z.strictObject({})`; else 400 `invalid_request`.
  - 200 `PickFolderResponse` = `z.strictObject({ path: <dirSchema>.nullable() })`; `null` = Cancel (AC4). `path` is `path.resolve`d (macOS adds a trailing `/`), `path.isAbsolute`, no NUL, ≤ `EXTRA_DIR_MAX_LENGTH`. Nothing else returned (AC10).
  - 409 `picker_busy` (E7) · 503 `picker_unavailable` (unsupported OS, Linux without `DISPLAY`/`WAYLAND_DISPLAY`, binary `ENOENT`) · 504 `picker_timeout` (`pickFolder.ts:PICK_TIMEOUT_MS`, 5 min, then `killTree`) · 502 `picker_failed` (other exit, bad output). Fixed messages; stdout/stderr never echoed or logged.
  - Client disconnect (`c.req.raw.signal`) kills the dialog; as built the route answers 502 `picker_failed` (nobody reads it).
  - Client (F1): `addFolder` checks duplicate and `EXTRA_DIRS_MAX` against a ref that mirrors the current list (`foldersRef.current`, updated with every set), never against the list captured when the dialog opened, so a pick that resolves late cannot add a 21st folder or a twin.
  - As built: `createApp` option `pickFolder` defaults to `runPicker` (test seam).
- Per-OS command (`pickCommands`), `spawn(bin, args, { shell: false, env: pickerEnv(process.env) })`, constant args, stdout cap 8 KiB counted in bytes; stdout/stderr kept as `Buffer[]` and decoded once as UTF-8 at `close` (F7):
  - darwin `/usr/bin/osascript -e` `choose folder` + `POSIX path of`; Cancel = exit 1 with `-128` (F5: absolute bin).
  - win32 `<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -STA -Command` `FolderBrowserDialog`, TopMost owner, UTF-8 out; empty out = Cancel. `SystemRoot` from the bridge's own env, accepted only when it matches a drive-letter absolute path, else `picker_unavailable` (F5).
  - linux `zenity --file-selection --directory`, then `kdialog --getexistingdirectory` on `ENOENT`; exit 1 = Cancel. Found by PATH on purpose (F5): install paths vary (Nix, `/usr/local`, distro packaging), and PATH is the bridge user's own env, which the bridge already trusts for `claude` (ADR-0003); a hostile PATH means the account is already compromised.
- `parsePickResult` (F6): strip one trailing line break; more than one non-empty line → `picker_failed` (a folder name holding a newline is refused, never truncated).
- `pickerEnv`: `childEnv`'s OS names plus `DISPLAY`, `WAYLAND_DISPLAY`, `XAUTHORITY`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`; never `BRIDGE_*`, `VITE_*`, `CLAUDE_*`, `ANTHROPIC_*`, `SUPABASE_*`, `LIVE_TEST_*`.
- `PUT /api/settings`: after the current checks, `normalizeExtraDirs`; stores and returns each folder once (AC12).
- `config.ts:normalizeExtraDirs` (F2): never `path.resolve` (no cwd join). By shape: drive-letter or UNC → `path.win32.normalize`, `/…` → `path.posix.normalize`, whatever the bridge OS; then trailing separators trimmed except a root (`/`, `C:\`, UNC share root). Dedupe key: Windows-shape lower-cased, POSIX exact; first wins; order kept.
- Form: `addFolder(dir)` is the one entry for picker and "Add path": "Already in the list" on `folderKey` match (AC5), "isn't an absolute path" on `dirSchema` failure (AC7, AC26), else append (AC2). "Choose folder" and Add disabled at `EXTRA_DIRS_MAX` with "Up to 20 folders" (AC6); "Choose folder" disabled while a pick or Save runs (E7). `picker_*` → "Couldn't open the folder dialog", list unchanged (AC11); connection codes → `onConnectionError` (E8).
- `src/lib/bridge.ts:pickFolder()` re-validates with `PickFolderResponse`; throws `BridgeError` with the bridge code.
- Scan `no_plugins` skip: a readable extra folder with no direct child holding `.claude-plugin/plugin.json` → one entry `{ name: <configured path>, reason: 'no_plugins', scope: { kind: 'none' } }` (AC27). Scope `none`: it protects nothing. The reason is not sent to the DB (`api.ts:syncLibrary` sends items, `mark_missing`, `keep` only). As built, `/a` listed beside `/a/p1` (AC13) gives a `no_plugins` line for `/a` when `/a` has no direct plugin child.

## Scan scope and identity (AC14–AC23)
- Step 1, collect copies as today: `loadInstalled`, `loadExtra`, `loadSynced`; `loadActive` reads user settings and blocklist.
- Step 2, `isActiveCandidate(ctx, active, copy)` per copy, replacing `isActivePlugin` on the winner (G8, AC17):
  - installed `name@mk`: not in blocklist, and `enabledIn(user)` ≠ false or `enabledIn` ≠ false in a settings file of a `projectPath` of its own install entries (`pluginActive`; project files read lazily, cached per path, `missing` enables nothing, AC19, AC21, AC22). Unknown layers keep it (LACT-AC5).
  - synced (Q5 B): not blocklisted under its sanitised or raw marketplace, and `enabledIn(user, name@<sanitised or raw marketplace>) !== false` for one of them (true, or an unreadable layer, LACT-AC5); no key or `false` = off. Synced copies have no install entry, so no project scope. LSYN's "listed unless explicitly off" is retired.
  - extra folder (user 2026-12-09 "chỉ bản installed tắt mới ẩn"): dropped only when the scan holds an INSTALLED copy of the same name and none of the installed copies is active; a synced copy, on or off, never hides it; else active without a flag (E3).
  - The extra rule needs every installed copy's result first: evaluate installed and synced copies, then extra copies (`scan.ts:inUseCopies`: `flagNames`/`onNames` from installed copies only).
- Step 3, `pickPlugins(active copies)`: group by `name` only (exact text, A3, E4); winner = `newest(comparePlugins)` (AC14, AC15, AC18; ties: list order, A1); scopes merged from the group's copies (AC20).
- Step 4, stored row key: `marketplace` = the anchor = marketplace of the best-ranked (`comparePlugins`) copy in the group that has one, else `''`. So: the winner's own marketplace when it has one; an extra-folder winner borrows the newest installed/synced copy's; extra-only stays `''`. Children carry the same value; skip scopes use it (`pluginScope`).
- Why the anchor and not `''` for all: every plugin row stored today keeps its key, so a normal Library has no twins even before the migration; only real twins flip (AC16 today's 3 rows → 1 row + 2 "Not found", deleted once 0004 is applied).
- Unique key `library_items_identity_key` unchanged: the scan sends one family per name, so `(marketplace, plugin, type, name)` stays unique. Final `seen` dedupe in `scanLibrary` unchanged.
- Refs: `PromptRef` has no marketplace (`shared/library.ts:refKey`); `model.ts:refStatus` matches type+plugin+name on any non-missing row, so refs stay "present" through a flip (AC24). G5 goes away: one family per name.
- `keepScopes`: unchanged (`{kind:'plugin', marketplace, plugin}` from the stored key; `installed_plugins` / `extra_dirs` as today).

## Dedupe
- Plugins: § Scan scope and identity (one family per name) and the prune in § Data and migrations (stale twins).
- Standalone skills and MCP servers: unchanged (LFOLD-E5, E6); folders: § Contracts `normalizeExtraDirs`, `loadExtra`.

## Data and migrations
Outline for team-dba; the user applies it by hand after an explicit OK (never `supabase db push`). No table change.
| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand (only step) | `0004_library_sync_prune.sql`: `create or replace function public.sync_library(items jsonb, mark_missing boolean, keep jsonb)`, same checks and upsert/mark as 0002, plus a prune step; same grants (`revoke … from public, anon; grant … to authenticated`) | catalog lock on the function only, ms; no row lock outside a Sync call | `0004_library_sync_prune.down.sql`: `create or replace` with the 0002 body (verbatim; pruned rows not restored, next Sync re-creates them) |
- Prune step, only when `mark_missing` is true (complete scan), after marking: delete own rows `li` where `li.missing` and `li.plugin <> ''` and the items hold a `type = 'plugin'` row with `plugin = li.plugin` and `marketplace <> li.marketplace`, and no keep scope covers `li` (same predicate as marking) and no keep `{kind:'plugin'}` has `plugin = li.plugin` (any marketplace). One `delete` statement, so a family's children and plugin row go together (AC24). Standalone rows (`plugin = ''`) never pruned.
- Result: `{ upserted, marked_missing, deleted }`. `api.ts:syncResultSchema` is a non-strict `z.object`, so the extra key is ignored by today's client; showing a count is optional (not in any AC).
- Compatibility: before 0004 the new build calls the 0002 function → twins stay "Not found" (AC25). Order (dba finding): apply 0004 only after the new build is in use; an older build's per-marketplace scan would feed the prune old-style keys.
- Keep in the prune: `{kind:'plugin'}` by name (any marketplace), `installed_plugins` (`marketplace <> ''`), `extra_dirs` (`marketplace = ''`); `user_skills`/`claude_json` cover only `plugin = ''` rows, never pruned. `marked_missing` still counts rows then pruned.
- Tests (dba): `supabase/tests/library_sync_prune.sql` — plain SQL in one rolled-back transaction (no pgTAP): AC24 family deleted, AC9 kept, plugin/source keep scopes kept, `mark_missing = false` deletes nothing, other user's rows untouched (RLS), second Sync deletes 0. Run on a throwaway DB only (local `supabase start` + `psql -f`, or PGlite with an auth stub); up → down → up verified on PGlite 17.5.

## Security limits
- Same guard chain; a token holder could already set any folder via PUT; the picker only adds a window on the admin's screen (one at a time, 409).
- No injection: constant `bin`/`args`, `shell: false`, empty body. No leak: no `readdir`/`stat` on pick, stdout/stderr never echoed. Env allowlisted (ADR-0003 §7 pattern).
- Prune is `security invoker`, RLS applies, rows of `auth.uid()` only; one transaction with the upsert.

## Hosted build
- `BridgeSettingsForm` and Sync render only when `__BRIDGE_ENABLED__` (ADR-0009); `pickFolder` sits beside `putSettings` in `src/lib/bridge.ts`. `npm run verify:dist` already fails on `/api/settings`; no script change. The migration is DB-side and affects hosted rows only through a local Sync.

## User answers and their effect
- Q1 reading confirmed; Q7 A (Sync summary) = as designed.
- Q5 B and Q6 B tighten only the step-2 filter in `scan.ts`. Unchanged versus the approved plan: route contract, `shared/` schemas (`SkipReason` `no_plugins` as planned), `keepScopes`, migration 0004.
- First Sync after release, a synced plugin with no `enabledPlugins` true: no other in-use copy of that name → its family is marked "Not found" (name absent from the scan, so 0004 never prunes it; delete by hand if wanted). Another in-use copy of that name under a different stored marketplace → pruned once 0004 is applied. Same stored marketplace → the row stays current with the other copy's data.
- Q6: only a disabled installed copy hides a same-name extra-folder copy (user, fix round 1); Q5 B unchanged (an unflagged synced copy is not listed itself).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Dialog opens behind the browser | Looks like nothing happened | "Waiting for the folder dialog…" state; activate/TopMost; manual check per OS (`unverified`) |
| No GUI / no zenity, kdialog / osascript blocked | No picker | 503 → AC11 message; "Add path" (AC26) |
| First Sync after release flips some keys | Twins stay "Not found" until 0004 is applied | Anchor rule keeps most keys; AC25; user applies 0004 |
| Prune deletes a row the user wanted | Data loss of catalog rows only (re-created by Sync) | Only missing rows, only cross-key same name, never kept scopes, complete scans only |
| Q5 B: every synced plugin without an explicit `enabledPlugins` true leaves the Library | Admin may think Sync lost them | Expected per user; "Not found" rows, not deleted; runbook line |
| F9: `installed_plugins.json` (or synced) skipped → an extra-folder winner anchors to `''` while the stored `(mk, x)` family is kept | One Sync shows two `x` families; the next complete Sync marks `('', x)` "Not found", pruned by 0004 | Accepted and documented: rare, self-healing; fixing it needs the stored anchor sent into the scan (contract change) or a misleading skip reason (schema change). A scan test pins the behaviour |
| Per-copy filter reads more project settings files | File budget (`LIBRARY_MAX_FILES_READ`) used sooner | Lazy, cached per path, as today |
| Anchor marketplace on an extra-folder winner | `extra_dirs` keep no longer covers that row | The installed copy is in the scan anyway; `installed_plugins` keep covers `marketplace <> ''` |

## Rejected alternatives
- `webkitdirectory` / File System Access API — no absolute path. Listing route + in-app browser — leaks folder names (AC10). Native dialog npm package — dependency for one button.
- Store `marketplace = ''` for every plugin — every stored plugin row flips on the first Sync: the whole plugin list doubles with "Not found" twins until 0004 is applied.
- Drop marketplace from the unique key — table migration the new build would depend on (breaks AC25), and keep scopes use it.
- New RPC name (`sync_library_v2`) — client must detect which exists; same signature `create or replace` needs no client change.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Shared: pick schemas, codes, `folderKey`; `SkipReason` `no_plugins`; unit tests | `shared/bridgeSettings.ts`, `shared/library.ts`, tests | – | AC5, AC7, AC10, AC27 |
| 2 | Picker module + unit tests (per OS: cancel, no display, ENOENT, bad output, timeout, busy) | `bridge/src/settings/pickFolder.ts`, test | 1 | AC4, AC7, AC10, AC11 |
| 3 | Route + folder normalisation: pick route, `normalizeExtraDirs` in PUT and load; `app.request()` tests (401, 403 `forbidden_host`, 400, 200 path/null, 409/502/503/504, body holds only `path`) | `bridge/src/routes/settings.ts`, `bridge/src/app.ts`, `bridge/src/config.ts`, tests | 2 | AC10–AC12 |
| 4 | Scan: `loadExtra` once-per-folder + `no_plugins`; per-copy active filter; group by name; anchor marketplace; fixture tests per AC | `bridge/src/library/scan.ts`, `bridge/src/library/scan.test.ts` | 1 | AC8, AC12–AC23, AC27, E3, E9 |
| 5 | Client: `pickFolder()`; form rows, Choose folder, Add path, messages; Sync summary text; component/unit tests mocking `src/lib/bridge.ts` | `src/lib/bridge.ts`, `BridgeConnectDialog.tsx`, `src/features/library/` summary, tests | 1 | AC1–AC7, AC11, AC26, AC27, E7, E8 |
| 6 | Migration 0004 (team-dba, tests first): prune step, down script, SQL tests; not applied | `supabase/migrations/0004_library_sync_prune.sql` | – | AC24, AC25, AC9 |
| 7 | Manual (qa + user): dialogs on macOS (and Windows if available), Cancel, non-ASCII folder; Sync on the real `~/.claude` before 0004 (AC25), then after the user applies 0004 (AC24); record in ADR-0012/0013 | none | 3, 4, 5, 6 | AC1, AC4, AC16, AC19, AC24, AC25 |
| 8 | Docs: ARCHITECTURE § Bridge API, § Library, ADR index; runbook (headless picker, applying 0004) | `.team/ARCHITECTURE.md`, `.team/docs/runbooks/prompt-store.md` | 3, 4, 6 | – |
- Parallel-safe groups: {2 → 3} (bridge settings files), {4} (scan only), {5} (`src/` only), {6} (`supabase/` only); all four start after step 1. Steps 3 and 4 share no file.
- Test layers: shared/bridge unit (1, 2, 4), bridge route via `app.request()` (3), React component (5), SQL (6), manual (7). Contract accept tests: component test → 5; pick contract behind the guard → 3; same plugin in two folders / folder + default source → one item → 4; `npm run check` → every step.
- Manual only: native dialogs (front, Cancel, Unicode) per OS; AC24 and AC25 on the live DB; AC19 on the admin's real project settings.

## Decision log
- 2026-12-09 · Picker = OS native dialog via the bridge, `POST /api/settings/pick-folder`, one folder per dialog · only way to a real absolute path without a listing or dependency; ADR-0012
- 2026-12-09 · Bridge stores folders resolved and deduped; scan reads each once · G3, AC12
- 2026-12-09 · "Add path" shares `addFolder` with the picker · user Q3 B
- 2026-12-09 · `no_plugins` skip reason with scope `none`, shown in the Sync summary · user Q4 B, Q7 default A
- 2026-12-09 · Filter copies by in-use before picking; group by name; stored marketplace = anchor copy's · user Q1 (ba reading), G8; ADR-0013
- 2026-12-09 · Prune in `sync_library` via `create or replace`, same signature · user Q2 B; new build works before the migration (AC25); ADR-0013
- 2026-12-09 · As built: client abort → 502 `picker_failed`; synced flag `!== false`; nested parent folder gets `no_plugins`; 0004 applied after the new build · built code, dba finding
- 2026-12-09 · Only a disabled installed copy hides an extra-folder copy · user fix round 1 ("chỉ bản installed tắt mới ẩn")
- 2026-12-09 · Fix round 1: shape-based folder normalise (F2), absolute dialog bins on macOS/Windows, PATH on Linux (F5), one-line pick output (F6), byte-buffered stdout (F7), ref-checked add (F1), F9 accepted · findings; no contract, schema or SQL change
- 2026-12-09 · Plan approved, Q1 reading confirmed · user "Duyệt, Q1 hiểu đúng"
- 2026-12-09 · Synced copies need `enabledPlugins` true; extra copy hidden when every same-name flag copy is off · user Q5 B, Q6 B (orchestrator reading); filter only, no contract or migration change
