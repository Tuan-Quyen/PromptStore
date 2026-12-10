# library-collapse-mcp-import — requirements

Status: confirmed (user decisions 2026-12-10); assumptions marked A below

> **Budget:** ≤ 150 lines per story. ACs with concrete values; answered questions become ACs or facts and leave **Open questions**. Change → rewrite the section.
> Story LCOL. Basis: C confirmed by user · E evidenced (file:line) · A assumption.

## Goal
1. The admin can fold each section header in the Library list and in the Import / Add tick lists (user: "UI/UX nên có phần collapse/expand ở mỗi head section"). Built.
2. "Import from Claude" shows what a plain `claude` terminal shows: it was missing many MCP servers (user: "danh sách import from claude thiếu nhiều phần mcp"). Debugger found: user scope holds 0 MCP; the CLI also shows project/local servers and claude.ai connectors, and user-scope plugins are read with gaps.

## Out of scope
- Saving collapse state across reloads or dialog opens; collapse in the prompt list or the Generator picker.
- Connecting, running or testing any MCP server; reading its tools; asking claude.ai for the live connector list (account-side, not on disk).
- Storing where an item came from: the Library keeps type + plugin + name + description only; origin is shown in Import, nowhere else.
- Reading or showing env, args, url, headers, tokens, command (BR-9, LMAN-AC14, LMAN-AC43): still never.
- Add item (drop files) is unchanged. Hosted build is unchanged (no bridge, no Import).
- Bridge shape, routes, types: the architect's (`.team/system-design/library-collapse-mcp-import.md`). Migrations: none expected.

## User stories
- S1 — As the admin, I want to fold sections of a long list so that I reach the part I need.
- S2 — As the admin, I want Import to list every MCP server my terminal `claude` shows so that I can copy them into the Library.
- S3 — As the admin, I want each Import row to say where it comes from (user, which project, claude.ai) so that I know what I am copying.
- S4 — As the admin, I want my disabled plugins listed and marked so that I can still import their items.

## Acceptance criteria
Sections (Library list): Commands, Skills, Connectors (LMAN wording), each header shows its count as "Name (n)". Tick lists (Import, Add item): plugin groups (`name (n)`) and, for items without a plugin, Skills and Connectors.

| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LCOL-AC1 | S1 | Library holds 3 commands, 2 skills, 1 MCP | Open Library | Headers "Commands (3)", "Skills (2)", "Connectors (1)" each a button with `aria-expanded="true"`; all rows visible (default expanded) |
| LCOL-AC2 | S1 | AC1 | Click "Skills" header | Its 2 rows hide, `aria-expanded="false"`, Commands and MCP unchanged; click again: rows back, `true` |
| LCOL-AC3 | S1 | Header focused | Press Enter or Space | Toggles like a click; focus stays on the header |
| LCOL-AC4 | S1 | 2 commands ticked, then their section is collapsed | Look at the selection bar, press Delete | Bar still says "2 selected"; Delete confirm names 2 items; collapse changed nothing |
| LCOL-AC5 | S1 | Search "rev" matches 1 skill and 1 command; Commands collapsed | Select-all | Both matches are ticked (hidden row too); header counts follow the search; only filtered rows are ticked, never unmatched ones |
| LCOL-AC6 | S1 | Import or Add item tick list with plugin `alpha` (3 items), plugin `beta`, loose Skills (2), loose Connectors (1) | Open it | Every plugin header and Skills / Connectors header has `aria-expanded="true"`; all rows visible |
| LCOL-AC7 | S1 | AC6 | Click the `alpha` chevron (only the chevron folds) | Only `alpha`'s rows hide; `beta` and the type sections unchanged |
| LCOL-AC8 | S1 | AC6 | Click the `alpha` group checkbox or its title (the title sits in the checkbox label) | The free items of `alpha` tick or untick; the group does not fold or unfold; clicking the chevron never changes a tick |
| LCOL-AC9 | S1 | `alpha` collapsed, nothing ticked | Tick the `alpha` checkbox, press Import | All free items of `alpha` (hidden or not) are imported; the button count says 3; the group box shows ticked |
| LCOL-AC10 | S1 | Import dialog closed and opened again | Open | All sections expanded again (not remembered) |
| LCOL-AC11 | S2, S3 | Bridge up; `~/.claude.json` has user `mcpServers` `github` (stdio) | Click "Import from Claude" | Row `github` Connector, transport "stdio", origin label "User" |
| LCOL-AC12 | S2, S3 | `~/.claude.json` `projects["/work/api"].mcpServers` has `sentry` (http) | Open Import | Row `sentry`, "http", origin "Local: api" (local scope, folder name; full path in the row's title/tooltip) |
| LCOL-AC13 | S2, S3 | `/work/api/.mcp.json` has `db` (stdio) | Open Import | Row `db`, "stdio", origin "Project: api" |
| LCOL-AC14 | S2, S3 | `claudeAiMcpEverConnected` in `~/.claude.json` lists `Linear` and `Notion` | Open Import | Rows `Linear`, `Notion`, transport "claude.ai connector", origin "claude.ai", note "from your connection history; may no longer be connected"; no description |
| LCOL-AC15 | S2, S3 | Plugin `acme` (scope local, project `/work/api`) holds command `ship` and `.mcp.json` server `acme-db` | Open Import | Group `acme (2)` with origin "Local: api"; both items tickable; the group is not offered under User |
| LCOL-AC16 | S2 | User-scope plugin `docs-kit` declares `mcpServers` `docs` (http) inside `plugin.json` (not in `.mcp.json`) | Open Import | `docs` listed in group `docs-kit`, "http"; a server in both `plugin.json` and `.mcp.json` with the same name shows once |
| LCOL-AC17 | S4 | `enabledPlugins["docs-kit@market"]` is `false`; plugin installed at user scope | Open Import | Group `docs-kit` is listed with a "disabled" mark on the group; its items tickable (A) and import like any other |
| LCOL-AC18 | S2 | Items already in the Library (type + plugin + name) | Open Import | Rows keep the "Already in your list" icon, box disabled and unticked, never overwritten; applies to every origin |
| LCOL-AC19 | S2 | 2 project servers ticked | Press Import | Rows saved as MCP items (plugin `''`, or the plugin name for plugin servers); toast "Imported 2 items"; origin not stored |
| LCOL-AC20 | S2 | Any server with `env`, `args`, `url`, `headers`, token values, in any source | Open Import, Import | Only name, transport (and origin) reach the browser and the database; none of those values appears in the UI, network, logs or rows (extends LMAN-AC14) |
| LCOL-AC21 | S2 | Hosted build or no bridge, token wrong | Open Library | No "Import from Claude" button (hosted); "Bridge unreachable" + Retry (local); nothing is read or saved (LMAN-AC16, AC18 hold) |
| LCOL-AC22 | S2 | Bridge up; user scope, projects, plugins and history all empty | Open Import | "Nothing found in your Claude setup"; Import disabled |
| LCOL-AC23 | S1 | LCOL-AC11..AC15 rows | Look at the tick list | Existing grouping holds (plugin groups, loose Skills, Connectors); origin is a label on each row or group, and every section folds (AC6) |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LCOL-E1 | Same server name `github` at User, in project `api` and in project `web` | One row `github` (identity = type + plugin + name), listing all its origins: "User, Local: api, Project: web"; one tick, one item saved; toast counts it once (A: merged, not three rows) |
| LCOL-E1a | A claude.ai name equals a configured server name that has a transport | One row keeps the server's fields and does NOT list the claude.ai origin (schema: claude.ai rows have transport null). If the server has no transport, both origins stay (ADR-0018) |
| LCOL-E12 | A header or row has a long origin list | Summarised: first labels, "+N more", duplicate labels merged; the tooltip holds the full list with paths |
| LCOL-E13 | A project folder is a symlink | Resolved and its `.mcp.json` read, containment kept; skips are reported one per source + reason, not per file |
| LCOL-E2 | Same name, different transport in two origins | One row; transport shown as the first by order User, Local, Project, claude.ai; the others named in the origin tooltip (A) |
| LCOL-E3 | A project path in `~/.claude.json` no longer exists on disk | Its `~/.claude.json` servers are listed, origin "Local: <folder> (folder not found)", unticked; its `.mcp.json` cannot be read, so nothing from it (A: listed so nothing is hidden) |
| LCOL-E4 | Names in `claudeAiMcpEverConnected` that the user removed on claude.ai | Cannot be told apart from live ones (history only); listed with the AC14 note; unticked; the admin decides |
| LCOL-E5 | Import saves a claude.ai connector name | It is a plain MCP item (name, transport "claude.ai connector"); a later removal on claude.ai does not change the Library (LMAN-AC12) |
| LCOL-E6 | `~/.claude.json` missing, unreadable or invalid JSON | Other sources still listed; a notice "Some sources couldn't be read"; no file content or path-parse error shown |
| LCOL-E7 | One project's `.mcp.json` invalid or too large | That project is skipped with the same notice; other projects and sources unaffected |
| LCOL-E8 | 40 projects in `~/.claude.json`, most without servers | Only projects with at least one server appear and only those count toward the 100-project cap; Search filters across all origins |
| LCOL-E9 | Plugin disabled in settings and also installed at two scopes | Listed once per scope origin; "disabled" mark on each; identity merge as E1 |
| LCOL-E10 | Last tick removed while a section is collapsed | Import button disables as usual; nothing hidden is imported unless ticked |
| LCOL-E11 | 500-item cap, 20 slots left, 30 ticked | Refused as a whole as LMAN-AC17; hidden (collapsed) rows count |

## As-is and impact
| Area | Today (file:line) | Change | Regression risk |
|---|---|---|---|
| Tick list | `ItemTickList.tsx:58-163`: `CollapseToggle`, `aria-expanded`, collapse state in component, group tick over all free items | Built; AC6..AC10 verify | group tick, "Already in your list" icon, accessible names `Command x` |
| Library list | `LibraryList.tsx` (modified, uncommitted): section headers with counts | Built; AC1..AC5 verify | select-all, SelectionBar, search, type filter (LMAN-AC47..AC49) |
| Import | `ImportDialog.tsx:126,137` text "your Claude user scope"; bridge scan = user scope only (ADR-0015 line 17) | Lists user + local + project + claude.ai + plugin `mcpServers` + disabled plugins, each with origin | BR-9 secrets, 500 cap, Import skips existing, no bridge = no Import |
| Bridge scan | `GET /api/library/scan` reads user scope, fixed roots, no client input | More sources, still read-only, no client input; shape is the architect's | guard chain token/Host/Origin |

## Supersedes (find these before building)
- LMAN-AC8 ("user scope has ... MCP `github` in `~/.claude.json`"; dialog lists user-scope items) → extended by LCOL-AC11..AC17.
- LMAN-AC13 (text "Nothing found in your Claude user scope") → LCOL-AC22 text.
- LMAN-AC15 (project/local plugins, project `mcpServers` "none offered (user scope only)") → REVERSED by LCOL-AC12, AC13, AC15; `skills/synced` and extra folders stay not offered.
- LMAN fact "Import as built: user-level MCP only; project MCP via Add item" (library-manual-list.md Facts) and LMAN goal line "Import ... (user scope)" → replaced.
- ADR-0015 Decision line 17 ("scan ... reads user scope only") and Title/Consequence wording "one-shot user-scope import": the architect amends or supersedes with a new ADR.
- `.team/PRODUCT.md`: G-6, feature row line 45, BR-12 ("user scope"), glossary "Import from Claude" (line 76): merge when the story closes. Also `ImportDialog.tsx:42,126`, `LibraryPage.tsx:223` copy "user scope".
- Still holds: LMAN-AC9-AC12, AC14, AC16, AC17, AC18.

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Import also lists local/project MCP servers and claude.ai connector names | C | user, 2026-12-10 |
| User-scope gaps fixed: `mcpServers` in `plugin.json`; disabled plugins listed with a "disabled" mark | C | user, 2026-12-10 |
| Name + transport only; never env/args/url/headers/tokens; Import shows scope/project per item; "already in your list" icon holds; no bridge = no Import | C | user, 2026-12-10; LMAN-AC14, AC16 |
| User scope has 0 MCP; claude.ai connectors are account-side with only a name history `claudeAiMcpEverConnected` | E | debugger finding, `~/.claude.json` |
| Local scope = `projects[path].mcpServers` in `~/.claude.json`; project scope = `<project>/.mcp.json` | E | Claude Code scopes; debugger |
| Collapse is visual only; default expanded; group checkbox does not toggle collapse | C | user request 1; `ItemTickList.tsx:58-146` |
| Collapse state is not remembered | A | BA default |
| Disabled plugin items are tickable | A | "listed with a mark" does not say they are locked |
| Same server name in several origins = one row listing all origins | A | identity has no scope (LMAN, `refKey`) |
| Project folder missing: `~/.claude.json` servers listed with "folder not found", unticked | A | BA default |
| Plugins installed at scope project are treated like scope local | A | not stated by the user |
| claude.ai history names cannot be validated; listed with a note | A | only history exists on disk |

## Open questions
none (all defaults above are assumptions; the user can flip any in one line)

## Decision log
- 2026-12-10 · Import extends to local/project servers, claude.ai connector names, plugin.json `mcpServers`, disabled plugins with a mark · user
- 2026-12-10 · Collapse built for Library headers and tick-list headers; visual only, default expanded · user request
- 2026-12-10 · Same identity from several origins = one row; origin not stored; missing folder listed with a mark; disabled items tickable · BA default (A)
