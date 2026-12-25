# library-manual-list — requirements

Status: confirmed (Q1-Q3 and the architect's plan answered by the user 2026-12-09)

> **Budget:** ≤ 150 lines per story. ACs with concrete values; answered questions become ACs or facts and leave **Open questions**. Change → rewrite the section.
> Story LMAN. Basis: C confirmed by user · E evidenced (file:line) · A assumption.

## Goal
The Library is the admin's own list. Items get in by dropping files (Add item: Plugin, Skill or MCP) or by "Import from Claude" (user scope, as built). Name and description are read from the files; nobody types them. No Sync, no "Not found", no auto-delete.
User, 2026-12-09: "chốt B, tự thêm + nút nhập"; then "Add item không cần user set manual nữa. Chỉ cần chọn theo type: Plugin | Skill | MCP và kéo file là add được".

## Out of scope
- Sync button, "Last synced", skip alerts; "Not found on last sync" (badge, alert, filter); auto-prune (`sync_library` marking, 0004).
- Extra plugin folders, folder picker, `extraPluginDirs` (LFOLD): all LFOLD code dropped (Q3 A). Marketplace/enabled rules, project/local scan, synced plugins, any link to the machine after adding.
- Typing or editing an item by hand: no form, no Edit button, no `ItemFormDialog`. Project label (Q4 A). LPROJ.
- Standalone command files: a command enters only inside a Plugin (it needs the plugin name).
- Running any MCP server, reading its tools or description: never (user, "MCP chỉ lấy tên"). No new bridge route for Add item.
- Prompt refs, Generator selection (≤10), Insert-from-Library, bulk delete: unchanged. Import stays as built (user: "ổn"); it reads user-level MCP only, project MCP comes in through Add item > MCP.
- `.env.example`; applying migrations and the wipe of the 42 hosted rows: the user's own steps after an explicit OK; the team never runs them.

## User stories
- S1 — As the admin, I want to choose a type and drop a file, folder or GitHub URL so that name and description come from the files, not from typing.
- S2 — As the admin, I want to tick items from my Claude user scope and import them once.
- S3 — As the admin, I want to see what will be added or updated before it is saved.
- S4 — As the admin, I want to drop an edited file again to refresh a description, and to delete items myself.
- S5 — As the admin on the hosted build (no bridge), I want everything except what needs the bridge.
- S6 — As the admin, I want my prompt references to keep working: an item with the same type + plugin + name matches again.

## Acceptance criteria
Item shape: type command | skill | mcp; name, plugin (`''` or plugin name; required for a command), description (≤500, optional). Identity = type + plugin + name. No `plugin` row (Q3 default).

| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LMAN-AC1..AC5 | — | — | — | REMOVED 2026-12-09: manual form, Edit and typed validation; replaced by AC25-AC31, AC42. AC5 "duplicate refused" is replaced by AC30 (re-drop updates) |
| LMAN-AC6 | S4 | Item selected | Delete, confirm (BR-10) | Row gone; prompts keep their text; their chip shows "missing" (BR-13). Bulk delete by ticking as today |
| LMAN-AC7 | S1 | Library holds 500 items | Add or import one more | Refused: "The Library holds up to 500 items" (A: `LIBRARY_MAX_ITEMS`) |
| LMAN-AC8 | S2 | Bridge up; user scope has plugin `technical-team` (commands `feature`, `review`; skill `review`), skill `pdf`, MCP `github` in `~/.claude.json` | Click "Import from Claude" | Dialog lists them by name and description, grouped by type, none pre-ticked, with Search; nothing saved yet |
| LMAN-AC9 | S2 | Dialog open | Tick `pdf` and `github`, Import | Exactly those 2 rows added; toast "Imported 2 items"; dialog closes |
| LMAN-AC10 | S2 | Plugin `technical-team` in the dialog | Tick the plugin | Its commands, skills, connectors tick as a group, each can be unticked; stored as separate items with `plugin` = `technical-team` |
| LMAN-AC11 | S2 | `pdf` already in the list | Open the Import dialog | `pdf` shows "Already in your list", not tickable, never overwritten (Import skips; only Add item updates, AC30) |
| LMAN-AC12 | S2 | After an add or import | The source changes or disappears on the machine | The Library does not change; no badge, no warning |
| LMAN-AC13 | S2 | Import dialog, 0 items in user scope | — | "Nothing found in your Claude user scope"; Import disabled |
| LMAN-AC14 | S2 | MCP `sentry` has `env`, `args`, `url`, `headers` in `~/.claude.json` | Dialog, Import | Only name, description, transport reach browser and database (BR-9, LIB-AC3) |
| LMAN-AC15 | S2 | Project/local plugins, project `mcpServers`, `skills/synced`, extra folders exist | Open the Import dialog | None offered (user scope only) |
| LMAN-AC16 | S2 | Bridge not running or token wrong | Click "Import from Claude" | "Bridge unreachable" with Retry; skills, plugin folders, GitHub URL, delete still work; nothing saved |
| LMAN-AC17 | S2 | 30 chosen new items, 20 slots left | Import or Add | Refused as a whole: "Only 20 more items fit"; nothing partly saved. Updates take no slot |
| LMAN-AC18 | S5 | Hosted build (`__BRIDGE_ENABLED__` false) | Open Library | List, search, Add item (Skill, Plugin folder, GitHub URL, MCP), delete work; "Import from Claude" hidden; no dead button |
| LMAN-AC19 | S1 | Any state | Open Library | No Sync, "Last synced", "Not found", skip alert; empty state "Add your first item" with "Add item" (+ Import when the bridge exists) |
| LMAN-AC20 | S1 | Settings > Bridge | Open it | No extra-folder list, "Choose folder" or "Add path"; the bridge keeps no such setting |
| LMAN-AC21 | S6 | The new build runs; the user later wipes the 42 hosted rows (Q2 B) | Open Library after the wipe | List empty (AC19); no legacy `plugin` row. The wipe is the user's own step after an explicit OK, never the team's |
| LMAN-AC22 | S6 | After the wipe a prompt holds ref `{command, technical-team, feature}` | Open the prompt or card | Chip "missing", card "1 missing", Copy still copies all text; `prompts.refs` untouched. Add command `feature` of `technical-team` and the chip resolves, no prompt edit |
| LMAN-AC23 | S6 | Generator, Insert-from-Library | Use them | Items and inserted text as today (`referenceText`); nothing disabled as "missing" |
| LMAN-AC24 | S4 | Any item | Open its detail | Read-only: name, type, plugin, description, Reference text; no Edit; no Source/Read from/Scopes lines |
| LMAN-AC25 | S1 | Library open | Click "Add item" | Dialog: type choice Plugin / Skill / MCP; after a choice, a drop zone (Plugin also a GitHub URL field). No name, description or plugin input anywhere |
| LMAN-AC26 | S1, S3 | Type Skill; drop `sql-review/SKILL.md` with frontmatter `name: sql-review`, `description: Review SQL` | Drop | Preview row "sql-review · Skill · New · Review SQL", ticked; nothing saved; "Add 1 item" saves; row shows `Use the "sql-review" skill.` |
| LMAN-AC27 | S1 | Type Skill; drop 3 `.md` files, or a folder holding them (depth ≤ 3, A) | Drop | 3 preview rows, each ticked; only `.md` accepted ("Only .md files" for others) |
| LMAN-AC28 | S1 | Skill file `pdf-tools.md` without frontmatter; `pdf/SKILL.md` without `name`; a lone `SKILL.md` without `name` | Drop | Names `pdf-tools` (file name), `pdf` (folder name), third row invalid "Needs a name: add `name:` to the frontmatter"; no description |
| LMAN-AC29 | S1 | Name `bad name!`; frontmatter that cannot be parsed; file over 100 KB (A: `LIBRARY_MAX_FILE_BYTES`) | Drop | Row shown invalid with its reason ("Name isn't valid", "Can't read the frontmatter", "File too large (max 100 KB)"); not tickable; other rows still addable |
| LMAN-AC30 | S4 | `skill\|''\|sql-review` stored with "Review SQL"; file now says "Review SQL files" | Drop it again | Preview "Update", ticked; Add replaces only the description; same row, prompt refs untouched. Same text: "Unchanged", not tickable |
| LMAN-AC31 | S1 | Description of 600 chars | Drop | Cut to 500 with "…" and a note in the preview; not an error |
| LMAN-AC32 | S1 | Type Plugin; drop folder `technical-team/` (`.claude-plugin/plugin.json` name `technical-team`, `commands/feature.md`, `skills/review/SKILL.md`, `.mcp.json` server `db`) | Drop | Preview group `technical-team`: command `feature`, skill `review`, mcp `db`, each with plugin `technical-team`; no plugin row; read in the browser, no bridge, works on hosted |
| LMAN-AC33 | S1 | Plugin folder with no `plugin.json`; or with no commands, skills, `.mcp.json` | Drop | Name = folder name; empty: "Nothing to add in this folder" |
| LMAN-AC34 | S4 | `technical-team` stored; the folder now has a new command and lacks an old one | Drop it again | New added, existing updated (AC30), the removed one stays; no auto-delete |
| LMAN-AC35 | S1, S3 | Type Plugin; paste public `https://github.com/acme/team-plugins`; repo holds plugins `alpha` and `beta` (each with `.claude-plugin/plugin.json`) | Fetch | Preview lists every plugin found, grouped per plugin, one tick per plugin, none pre-ticked; read in the browser via the GitHub API, no bridge, hosted too |
| LMAN-AC45 | S1 | AC35 preview | Tick `beta`, "Add" | Only `beta`'s commands, skills, connectors are added, each with plugin `beta`; `alpha` is not. A repo with exactly 1 plugin shows it pre-ticked |
| LMAN-AC47 | S-Library | Rows of each type | Pick type filter All / Commands / Skills / MCP | Only that type's section shows; All shows the three; counts follow the filter; search still applies |
| LMAN-AC48 | S-Library | Rows from plugins `alpha`, `beta` and rows with no plugin | Toggle chips `alpha`, `beta` (multi-select) | Only rows of the chosen plugins show; no chip on = no plugin filter; chips list every plugin in the Library, sorted, with counts; the selection clears when a filter changes |
| LMAN-AC49 | S-Library | A command, skill or MCP row with plugin `alpha` | Look at the list | The row shows a tag `alpha` without opening the detail; a row with no plugin shows no tag |
| LMAN-AC46 | S1 | URL `https://github.com/acme/team-plugins/tree/main/beta` | Fetch | Only `beta` is listed, pre-ticked; same result as AC32 for that folder |
| LMAN-AC36 | S1 | Bad URL, repo private or missing, no plugin in it, API limit hit (60/hour), offline | Fetch | One message: "Paste a github.com repository URL" / "Repository not found or it is private" / "No plugin found at this address" / "GitHub limit reached, try again at 14:05" / "Couldn't reach GitHub" + Retry; nothing saved |
| LMAN-AC37 | S1, S3 | Type MCP; drop `.mcp.json` with `mcpServers` `db` (`command npx`, `args ["-y","db-mcp"]`, `env DB_URL=…`) and `docs` (`type http`, `url`, `headers Authorization`) | Drop | 2 preview rows `db` (stdio), `docs` (http), New, ticked, description empty; env, headers, url, args values are never shown |
| LMAN-AC38 | — | — | — | REMOVED 2026-12-09: "Read tools" confirm step showing the command; no server is ever run (user: "MCP chỉ lấy tên") |
| LMAN-AC39, AC40 | — | — | — | REMOVED 2026-12-09: bridge runs the server, timeout, server-error rows; no server is run |
| LMAN-AC41 | S5 | Local build or hosted build, same `.mcp.json` | Drop | Same result on both: name + transport, empty description, no bridge call, no button for tools |
| LMAN-AC42 | S4 | Any item | Look for editing | No Edit button, no form; to change a description the admin edits the file and drops it again (AC30); Delete stays (AC6) |
| LMAN-AC43 | S1 | A dropped `.mcp.json` holds `env`, `args`, `url`, `headers`, `command` values | Drop, preview, Add | The browser reads the file in memory only; those values are never stored, cached, logged or sent anywhere (no request carries them, no Supabase row holds them); only name + transport are kept; `details` keeps its key check (`0002:160`) |
| LMAN-AC44 | S3 | Preview open | Close or Cancel | Nothing saved |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LMAN-E1 | Two tabs add the same item | The second becomes an update; no duplicate, no error |
| LMAN-E2 | Same skill name in two plugins (`a:review`, `b:review`) | Two items (identity has plugin) |
| LMAN-E3 | Import and Add hold the same item | Import skips, Add updates (AC11, AC30) |
| LMAN-E4 | Save fails (network, RLS) | Error toast; preview and ticks stay for Retry |
| LMAN-E5 | New build runs before the wipe (adopted order: build first, wipe after, on the user's own OK) | Old rows show as normal items, `plugin` rows too (no children grouping); deletable one by one or in bulk; refs still resolve |
| LMAN-E6 | Library empty, prompts hold refs | Every ref "missing" (AC22); pickers empty |
| LMAN-E7 | A file is renamed, not edited | Name from file name changes: a new item; the old stays until deleted |
| LMAN-E8 | MCP file with one server, or top-level server map without `mcpServers` | Both read; any other JSON: "Not an .mcp.json file" |

## As-is and impact
| Area | Today | Change | Regression risk |
|---|---|---|---|
| Library page | Sync, "Last synced", alerts (`LibraryPage.tsx:61-98, 247-341`) | Remove; add "Add item", Import (bridge builds) | search, `/`, ticking, bulk delete, SelectionBar untouched, focus after delete |
| Detail, form | Read-only detail with "Not found" alert, scopes (`LibraryDetail.tsx:170-239`); item form and Edit (built this story) | Read-only; form and Edit removed | Reference text block |
| Bridge | Scan route takes no client input (BR-9) | Add item needs no bridge route; Import keeps the scan route (user scope) | Guard chain: token, Host, Origin; BR-9 unchanged |
| Browser | none | Reads dropped files and GitHub API (frontmatter, `plugin.json`, `.mcp.json`) | third-party text in descriptions (see risks) |
| Types | `plugin\|command\|skill\|mcp` (`shared/library.ts:26`) | New items are command, skill, mcp | refs never use `plugin` (`:119`) |
| Settings | Extra folders (LFOLD) | Removed (AC20) | port, token, timeout |

## Database needs (names only; architect and dba decide)
- RLS insert/update/delete exist (`0002:182-188`): Add and the description update are not blocked.
- Re-drop needs insert-or-update on identity in one transaction per batch (AC17): `sync_library` is not needed; if kept, 0004 prune must never delete in this path.
- `marketplace` always `''`; keep or drop is a dba call. `missing`, `last_seen_at`, `details`, type `plugin` unused: keep or drop is a dba call.
- MCP items carry an empty description; no new column. `details` rejects `url, command, args, env, headers` (`:160`).
- The wipe of 42 rows and migration 0004's fate: the user's steps after an explicit OK; rollback of 0004 only if the dba finds it matters.

## Risks for the architect and the security gate (stated, not decided here)
- A dropped `.mcp.json` may hold secrets (`env`, `headers`, `url`): the browser reads it in memory and keeps only name + transport (AC43). Nothing is run.
- GitHub text (descriptions, tool descriptions) is third-party text that later feeds prompts and the Generator (LIB-AC22): plain text only, ≤500, control characters stripped. Unauthenticated API = 60 requests/hour: keep requests per fetch low (a tree call plus raw files).
- A dropped folder or repo can be huge: caps on file count and size (A: 100 KB per file, `LIBRARY_MAX_FILES_READ`).

## Facts and assumptions
| Fact | Basis | Source |
|---|---|---|
| Library = user's own list; no sync state; stale items are deleted by the user; Import copies user scope once | C | user "chốt B", 2026-12-09 |
| Types command/skill/mcp; 42 hosted rows wiped; LFOLD code dropped; no project label | C | user Q1 A, Q2 B, Q3 A, Q4 A |
| Add item = choose Plugin / Skill / MCP and drop; name and description from frontmatter, `plugin.json`, the server; Skill `.md`; Plugin folder or GitHub URL; MCP `.mcp.json` | C | user, 2026-12-09 |
| MCP item = name + transport from the dropped `.mcp.json`, description empty, same on local and hosted; no server is ever run (replaces "Bridge chạy server lấy tools") | C | user, "Duyệt, MCP chỉ lấy tên" |
| A pasted public GitHub repo URL lists every plugin in the repo, one tick each; `/tree/…/<plugin>` lists one | C | user, "Đọc mọi plugin trong repo" |
| Hosted MCP drop adds names; plugin-contained `.mcp.json` gives names only; Plugin adds only child items, no plugin row | C | user Q1, Q2, Q3 ("Chỉ các item con") |
| Plugin: folder read in the browser; public GitHub URL read from the browser; no private repos | C | user, "Folder + URL GitHub public" |
| No form, no hand edit; edit the file and drop again; no frontmatter → name from file name | C | user, "Bỏ hẳn form" |
| Import as built: user-level MCP only; project MCP via Add item | C | user, "Import không hiện MCP nào" |
| Prompts reference command, skill, mcp only | E | `shared/library.ts:119-125` |
| Preview with tick-list before saving, pre-ticked for dropped files (a repo with ≥2 plugins: none pre-ticked); re-drop updates the description; 500 cap | A | BA defaults |

## Open questions
none

## Decision log
- 2026-12-09 · Library = own list plus one-shot Import (user scope); Sync, Not found, prune, extra folders, marketplace rules, project scope removed · user "chốt B"
- 2026-12-09 · Q1 A types command/skill/mcp; Q2 B wipe the 42 rows (user's own step); Q3 A drop all LFOLD code; Q4 A no label · user
- 2026-12-09 · Add item replaces the manual form: choose Plugin/Skill/MCP and drop; no typing, no Edit; re-drop updates; AC1-AC5 removed · user "Bỏ hẳn form"
- 2026-12-09 · Plugin: folder or public GitHub URL, read in the browser; Q1 names on hosted, Q2 plugin `.mcp.json` names only, Q3 child items only · user
- 2026-12-09 · MCP chỉ lấy tên: no server is ever run; replaces "Bridge chạy server lấy tools"; AC38-AC40 removed; repo URL lists every plugin (AC35, AC45, AC46); wipe after the new build · user on the architect's plan
- 2026-12-09 · Import skips existing items, Add updates them; identity = type + plugin + name · BA default
