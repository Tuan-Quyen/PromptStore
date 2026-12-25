# library-manual-list — system design

Status: approved (user 2026-12-09: "Duyệt, MCP chỉ lấy tên"; "Đọc mọi plugin trong repo")

> Story LMAN. Requirements: `.team/requirements/library-manual-list.md` (AC6–AC44; AC1–AC5 removed). ADR-0015 (list, import, Add-by-drop). ADR-0016 rejected (no MCP run). User decisions: `.team/stories/LMAN.json` `decisions`.
> Built and uncommitted: LMAN-T1..T10 (list, import, delete, no Sync). This file designs the delta on top. The database steps stay the user's own (§ Data).

## Approach
- **Add item = type + drop or URL, no form.** The browser reads dropped files (Skill `.md`, Plugin folder, `.mcp.json`) or a public GitHub repo, builds drafts with the SAME parsers the bridge scan uses (moved to `shared/`), shows a tick-list preview, saves in one upsert.
- **Re-drop = refresh:** the upsert updates the description of an existing item; identity and `id` stay, so prompt refs keep working.
- **No bridge in Add item:** MCP = name + transport read from the file (description `null`), nothing spawned, nothing leaves the parse. Add item is identical on local and hosted builds: no `__BRIDGE_ENABLED__` branch, no new bridge route, `verify:dist` unchanged.
- **Deleted:** `ItemFormDialog` (+test), Edit in `LibraryDetail`, `api.ts:addItem`/`updateItem`, `hooks.ts:useAddItem`/`useUpdateItem`, `bridge/src/library/frontmatter.ts` (moved). Import from Claude stays as built.
- Trade-off chosen: parsing in the browser keeps one code path for both builds and no new bridge surface, at the cost of reading third-party text (GitHub) in the browser, bounded below.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/libraryFiles.ts` (+test) NEW; `bridge/src/library/frontmatter.ts` (+test) DELETED | Pure parsers: `parseFrontmatter` (moved; adds `broken: true`), `cleanDescription` (was `scan.ts:cut`, also strips control chars), `transportOf`, `serversOf`, `skillItem`, `commandItem`; types `VFile`, `PluginSource` |
| shared | `shared/library.ts` (+test) | Add `LIBRARY_MAX_DROP_ENTRIES` (500), `LIBRARY_MAX_REPO_PLUGINS` (50), `LIBRARY_MAX_REPO_FILES` (300) |
| bridge | `bridge/src/library/scan.ts` | Imports the shared parsers; private `cut`, `transportOf`, server loop go. Behaviour unchanged (`scan.test.ts` green as is) |
| client | `src/features/library/dropFiles.ts` (+test) NEW | `DataTransfer` / `FileList` → `VFile[]` with caps; a dropped Plugin folder → `PluginSource[]` |
| client | `src/features/library/github.ts` (+test) NEW | Repo URL → `PluginSource[]` (discovery + fetch; no item logic) |
| client | `src/features/library/addSources.ts` (+test) NEW | `fromSkills(files)`, `fromPlugins(sources)`, `fromMcpJson(file)` → `Candidate[]` (draft, or invalid + reason) |
| client | `model.ts`, `api.ts`, `hooks.ts` (+tests) | `model.ts:classify`; `checkRoom` counts New only; `api.ts:saveItems` replaces `addItem`+`updateItem`; `hooks.ts:useSaveItems` replaces `useAddItem`+`useUpdateItem`; `importItems` unchanged |
| client | `ItemTickList.tsx` NEW (from `ImportDialog.tsx:groupByPlugin`/`renderItem`), `ImportDialog.tsx`, `AddItemDialog.tsx` (+test) NEW, `LibraryDetail.tsx`, `LibraryPage.tsx` (+tests); `ItemFormDialog.tsx` (+test) DELETED | One Add dialog; Edit removed |
| infra | `vercel.json` | CSP `connect-src` + `https://api.github.com https://raw.githubusercontent.com` |
| untouched | migrations, RLS, bridge routes, `src/lib/bridge.ts`, `scripts/verifyDist.ts`, `LibraryList`, `LibraryPicker`, `RefChip`, `DeleteLibraryItemsDialog`, generator, prompts | — |

## Contracts
**Name rules** (`shared/libraryFiles.ts`; AC26, AC28, AC29, AC31, AC37, E8):
- Skill = frontmatter `name`, else the parent folder name for a `SKILL.md`, else the file name without `.md`. A lone `SKILL.md` with no `name` → invalid "Needs a name: add `name:` to the frontmatter".
- Command = file name without `.md` (as `scan.ts`). A name failing `shared/library.ts:LIBRARY_NAME` → "Name isn't valid"; `broken` frontmatter → "Can't read the frontmatter".
- Description = frontmatter `description` → `cleanDescription` (≤ `LIBRARY_MAX_DESCRIPTION`, cut with "…" and a preview note).
- MCP: `serversOf(json)` = the `mcpServers` map, else a top-level map of objects, else `null` → "Not an .mcp.json file". Item = name + `transportOf(config)`, description `null` (an `.mcp.json` server entry has no description field). `command`, `args`, `env`, `url`, `headers` are never copied out of the parse (AC37, AC43).

**Reading dropped files** (`dropFiles.ts`; AC27, AC32–AC34):
- Drop: `DataTransferItem.webkitGetAsEntry()` (non-standard, in Chrome, Edge, Firefox, Safari per MDN; `unverified` in the admin's browser); folders walked with `createReader().readEntries()` until it returns `[]` (it returns batches).
- Fallback buttons: `<input type="file" multiple>` and `<input type="file" webkitdirectory>` ("Choose folder"). No File System Access API (Chromium only).
- Caps: a file > `LIBRARY_MAX_FILE_BYTES` → invalid "File too large (max 100 KB)", never read (`File.size`). ≤ `LIBRARY_MAX_DROP_ENTRIES` entries visited, then a note. Depth ≤ 3; `node_modules`, `.git`, dot-folders except `.claude-plugin` skipped.
- Skill: every `*.md` in the drop; others → "Only .md files". MCP: one `.json` file. Plugin folder: one `PluginSource` (name = `.claude-plugin/plugin.json` `name` if valid, else folder name).
- A `PluginSource` yields `commands/*.md`, `skills/*/SKILL.md`, `.mcp.json` servers (names only, never run). None → "Nothing to add in this folder".

**GitHub repo** (`github.ts`; AC35, AC36; both builds, browser only, no token):
- URL: `https://github.com/<owner>/<repo>` or `…/tree/<ref>/<path>` (owner/repo `[A-Za-z0-9_.-]{1,100}`); else "Paste a github.com repository URL". `/tree/` limits discovery to that sub-folder.
- REST calls: (1) `GET api.github.com/repos/{o}/{r}` → `default_branch` (skipped when the URL has a ref); (2) `GET …/git/trees/{ref}?recursive=1` → every path + size. At most 2 REST calls per fetch = ≥ 30 fetches/hour at 60/h.
- Discovery, all from the one tree (user "Đọc mọi plugin trong repo"): (a) every `**/.claude-plugin/plugin.json` → its parent folder is a plugin root; (b) `.claude-plugin/marketplace.json` (root or `/tree/` path) → each `plugins[]` entry whose `source` is a relative path in this repo is a root.
- (c) Neither found, but the root has `commands/`, `skills/` or `.mcp.json` → one plugin named after the repo. A marketplace entry pointing at another repo → listed invalid "In another repository: paste its URL". Nothing → "No plugin found at this address".
- Plugin name: its `plugin.json` `name`, else the marketplace entry `name`, else the folder name; must pass `LIBRARY_NAME`. Two roots with one name → the second invalid "Duplicate plugin name".
- Files: (3) `GET raw.githubusercontent.com/{o}/{r}/{ref}/{path}` only for `plugin.json`, `marketplace.json`, `commands/*.md`, `skills/*/SKILL.md`, `.mcp.json` of the found roots; ≤ 6 in flight.
- Caps: ≤ `LIBRARY_MAX_REPO_PLUGINS` plugins and ≤ `LIBRARY_MAX_REPO_FILES` raw files per fetch, each ≤ 100 KB by tree size (bigger → invalid, not fetched); over a cap or tree `truncated: true` → read what fits, note "Only the first N …".
- `unverified` (T16 checks once by hand): raw files do not count against the 60/h REST quota; both hosts answer CORS `*`; `x-ratelimit-reset` is readable through CORS; the `marketplace.json` `source` shapes (string path vs object).
- fetch: `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, 15 s `AbortSignal.timeout`, aborted when the dialog closes.
- Errors (one message each, nothing saved): 404 on (1)/(2) → "Repository not found or it is private"; 403/429 with `x-ratelimit-remaining: 0` → "GitHub limit reached, try again at HH:MM" (no time if the header is hidden); network/timeout → "Couldn't reach GitHub" + Retry.
- Third-party text bound: only `LIBRARY_NAME` names and `cleanDescription` text (≤ 500, plain) leave the parser; no file body is stored or kept after the dialog closes; descriptions render as plain React text (`LibraryDetail.tsx`).
- Descriptions reach the Generator prompt (`LibraryItemInputs`); Claude runs there with no tools (ADR-0003), so injected text can only shape text the admin reviews.

**Add dialog** (`AddItemDialog.tsx`; AC25, AC38–AC41 superseded, AC42, AC44):
- Type switch Plugin / Skill / MCP; switching clears the preview. Drop zone + pickers; Plugin also a URL field + "Fetch". No name, description or plugin input.
- Preview = `ItemTickList`: one group per plugin with ONE tick for all its items (as Import, AC10), loose skills/connectors in sections; status per row New / Update / Unchanged / Invalid(reason); MCP rows show transport only.
- Ticks: New and Update pre-ticked for a file/folder drop or a one-plugin repo; a repo with 2+ plugins starts unticked (the user picks plugins). Unchanged and Invalid not tickable.
- Footer "Add N items"; Cancel / close saves nothing and aborts any GitHub fetch (AC44).

**Preview and save** (`model.ts`, `api.ts`; AC7, AC17, AC30, AC34, E1, E3, E4):
- `classify(candidates, rows)`: invalid → Invalid; no row with the `refKey` → New; row exists and the new description is non-null and differs, or transport differs → Update; else Unchanged. A null description never overwrites a stored one. Duplicate `refKey` in one preview → first kept.
- Save: `checkRoom(rows, newCount)` (updates take no slot), then ONE `upsert(rows, { onConflict: IDENTITY })` without `ignoreDuplicates` = `insert … on conflict do update` of the sent columns, `.select(COLUMNS)`.
- Atomic; identity and `id` kept (AC30); a parallel tab's insert becomes an update (E1). Columns as `api.ts:newRow` (`marketplace: ''`). `23514` → row message; other → toast, preview kept (E4). Success toast "Added n, updated m".
- Import keeps `ignoreDuplicates: true` (never updates, AC11, E3).

**Security gate — test list:** CSP diff adds only the two GitHub hosts; GitHub requests carry no cookie, token or referrer; non-github.com URLs refused before any fetch; caps hold (plugins, files, 100 KB, entries, depth); names failing `LIBRARY_NAME` never saved; descriptions ≤ 500 with control chars stripped and rendered as text; no `command`/`args`/`env`/`url`/`headers` in drafts, rows or logs; no new bridge route.

## Data and migrations
none — no schema change, no migration.
- MCP item = `type mcp`, `plugin` '' (dropped `.mcp.json`) or the plugin name, `name`, `transport`, `description` null. `details` stays `{}` (key check `0002:160`).
- Identity `(user_id, marketplace '', plugin, type, name)`; RLS insert + update + select (`0002:180-190`) cover the merge upsert; dba adds the live case (T14).
- Pending user steps unchanged (rollback 0004, delete the 42 rows): runbook `.team/docs/runbooks/prompt-store.md` § 1c.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| GitHub CORS / quota / header facts wrong | Fetch fails or quota burns faster | Checked by hand in T16; fixed error messages; 2 REST calls per fetch |
| Big marketplace repo | Slow fetch, quota on raw | Plugin and file caps, 6 in flight, note when cut |
| `webkitGetAsEntry` missing | No folder drop | File and folder pickers |
| Merge upsert overwrites with null | Lost description | `classify` never sends null over a stored value |
| Third-party text in prompts | Prompt injection into generated text | Bounds above; Generator has no tools |
| Spec drift: AC16 (MCP part), AC38–AC41 assume a "Read tools" run; AC43 wording; E5 order of the wipe | Tests written against dropped behaviour | ba updates the requirements before T17 tests are written |

## Rejected alternatives
- Bridge runs the MCP server to read tools (ADR-0016) — the bridge token would mean code execution; user chose names only.
- Only `/tree/…/<plugin>` URLs — user chose every plugin in the repo; `/tree/` still narrows.
- GitHub contents API per file — one REST call per file burns the 60/h quota.
- Bridge parses dropped files and GitHub — hosted build would lose Add item; two copies of file handling.
- Keep the form as an "advanced" path — user chose "Bỏ hẳn form".

## Implementation plan
| Ticket | Title | Owner | Files | Depends | Group | ACs / tests first |
|---|---|---|---|---|---|---|
| T11 | Shared file parsers; scan reuses them | developer | `shared/libraryFiles.ts`(+test), `shared/library.ts`(+test), delete `bridge/src/library/frontmatter.ts`(+test; cases move), `bridge/src/library/scan.ts` | – | a | AC26, AC28, AC29, AC31, AC37, E8; `scan.test.ts` green |
| T12 | Save as merge upsert; classify | developer | `src/features/library/{api,hooks,model}.ts` (+tests) | – | a | AC7, AC17, AC30, AC34, E1, E3, E4 |
| T13 | CSP allows GitHub hosts | devops | `vercel.json` | – | a | AC18, AC35 (hosted) |
| T14 | Live test: merge upsert | dba | `supabase/tests/rls.live.test.ts` | – | a | AC30, E1 (own row updated, same id; other user's row untouched); `test:live` only on user OK |
| T15 | Drop reader and item builders | developer | `src/features/library/{dropFiles,addSources}.ts` (+tests) | T11 | b | AC27–AC29, AC32–AC34, AC37, E7, E8 |
| T16 | GitHub reader: every plugin in repo | developer | `src/features/library/github.ts` (+test) | T11 | b | AC35, AC36 |
| T17 | Add dialog; remove form and Edit | developer | `src/features/library/{ItemTickList,AddItemDialog,ImportDialog,LibraryDetail,LibraryPage}.tsx` (+tests), delete `ItemFormDialog.tsx`(+test) | T12, T15, T16 | c | AC18, AC24–AC26, AC30, AC42, AC44; contract tests below |

After T17: gates code-reviewer ∥ security (list above) ∥ dba (T14 only) ∥ qa (`lman.e2e.test.tsx`, E2E AC6–AC37, AC42–AC44); `npm run check`, `npm run verify:dist`. Then docs: writer (README, CHANGELOG, runbook), architect (`.team/ARCHITECTURE.md` § Library, hosted CSP line).
Critical path T11 → T15/T16 → T17 → gates.

**Contract (replaces `…::user adds, edits and deletes a Library item by hand`; the other four stay):**
- `src/features/library/LibraryPage.test.tsx::user adds a skill by dropping its file, re-drops it to update the description, and deletes it`
- `src/features/library/AddItemDialog.test.tsx::a dropped plugin folder previews its commands, skills and connectors under the plugin name`
- `src/features/library/github.test.ts::a repo URL lists every plugin from marketplace.json and plugin.json with two API calls, each failure one message`

Assumptions: (a) one `.mcp.json` per MCP drop; (b) commands enter only inside a Plugin; (c) a repo with 2+ plugins starts unticked.

## Decision log
- 2026-12-09 · Library = hand-kept CRUD list + one-shot user-scope import; no sync, no RPC, no migration · user "chốt B"; ADR-0015
- 2026-12-09 · Import writes with insert on-conflict-do-nothing, skip existing, client cap · simplest atomic batch
- 2026-12-09 · 0004 rollback and the 42-row delete: user's own steps after the new build runs, each on its own OK · user
- 2026-12-09 · Add item = type + drop/URL, parsed in the browser with shared parsers; no form, no Edit; re-drop = merge upsert of description · user "Bỏ hẳn form"
- 2026-12-09 · MCP = name + transport from the file, description null, nothing run; no bridge in Add item, no `__BRIDGE_ENABLED__` branch · user "Duyệt, MCP chỉ lấy tên"; ADR-0016 rejected
- 2026-12-09 · GitHub: every plugin in a public repo (plugin.json + marketplace.json from one tree call), 2 REST calls + raw files, caps 50 plugins / 300 files · user "Đọc mọi plugin trong repo"
