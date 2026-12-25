# library-project-scope — requirements

Status: superseded by story LMAN / ADR-0015 (2026-12-09; LPROJ dropped, never built) · was: draft (1 open question, Q4)

> **Budget:** ≤ 150 lines per story. ACs with concrete values; answered questions become ACs or facts and leave **Open questions**. Change → rewrite the section.
> Story LPROJ. Basis: C confirmed by user · E evidenced (file:line) · A assumption. Built on the uncommitted LFOLD tree; LFOLD's file is not edited, conflicts are listed under As-is.

## Goal
The Library shows what the admin really has in the projects they care about: no MCP servers or plugins of other (even deleted) projects, and no missing project-internal skills, agents or MCP servers.
User report, 2026-12-09: "skills nội bộ trong project và mcp connector thì ko chính xác." (items of other projects shown; items that should exist are missing).

## Out of scope
- Hosted (Vercel) build: no bridge, no Library Sync (ADR-0009). `.env.example`.
- How folders are detected and the scan restructured: the architect decides; ACs state what the admin sees.
- Reading a marketplace catalog (`marketplace.json`) or the Claude Code plugin cache: only folders the admin chose are read.
- User-level `~/.claude/commands`: not read (not asked, A1). Commands inside subfolders of a project's `.claude/commands`: not read (A6).
- Labels or filters per project (the user's raw, undecided idea: "nếu skills/plugins được cài nội bộ cho project nào phải nhãn label cho riêng project"): nothing is built; every project item keeps its source project path (origin, `projects`) so a label or filter stays possible.
- Applying any migration: the user does it by hand after an explicit OK; the team never runs `supabase db push`.
- Reading `enabledMcpjsonServers` / `disabledMcpjsonServers` of project settings (A2).

## User stories
- S1 — As the admin, I want ONE folder list in Settings where I add a plugins folder, a marketplace root or a project, so that I do not learn three lists.
- S2 — As the admin, I want a chosen marketplace root to give its plugins (`plugins/<name>/`) so that choosing the root is enough.
- S3 — As the admin, I want a chosen project to give its `.claude/skills`, `.claude/agents`, `.claude/commands` and `.mcp.json` servers so that project-internal items appear.
- S6 — As the admin, I want Sync to delete rows of projects I no longer choose, but never delete anything after a failed or partial scan, so that the Library has no stale rows and no data is lost by accident.
- S4 — As the admin, I want MCP servers and plugins enabled only by a project I did NOT choose to disappear, user scope always staying, so that the Library matches my choice.
- S5 — As the admin, I want one row per name, with its origin shown, when the same skill or server exists in several places.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LPROJ-AC1 | S1 | Settings > Bridge, folder list as in LFOLD | Look at the form | Still one list (≤20, Choose folder / Add path); its helper text says a folder may be a plugins folder, a marketplace root or a project; no second list; the saved list keeps working as is |
| LPROJ-AC2 | S2 | Chosen `/m/mk` holds `plugins/alpha/.claude-plugin/plugin.json` `{"name":"alpha"}` and `plugins/beta/…` (`beta`) | Sync | `alpha` and `beta` listed once each with their commands and skills; origin `/m/mk/plugins/alpha`, `/m/mk/plugins/beta`; source "extra folder" |
| LPROJ-AC3 | S2 | Chosen `/m/team` holds `x/.claude-plugin/plugin.json` directly (plugins folder) | Sync | `x` listed exactly as in LFOLD-AC8; unchanged |
| LPROJ-AC4 | S2 | Plugin `alpha` from AC2 and installed `alpha@mk` exists, none of its installed copies enabled | Sync | `alpha` hidden: marketplace-root plugins follow the extra-folder rule of LFOLD-AC29; with no same-name installed plugin it is listed without a flag |
| LPROJ-AC5 | S1 | A folder is a project when it holds a `.claude` folder or a `.mcp.json` file, or its path equals a key of `projects` in `~/.claude.json` (case and slash style ignored, LIB-E21) | Sync with `/p/app` (has `.mcp.json`) and `/p/docs` (only `README.md`) | `/p/app` read as a project; `/p/docs` is none of the kinds (AC8) |
| LPROJ-AC6 | S1 | One folder `/w/mono` holds `.claude/skills/s1/SKILL.md`, `.mcp.json` with server `api`, and `plugins/x/.claude-plugin/plugin.json` | Sync | All three read: skill `s1`, connector `api`, plugin `x`; every item once; no error; a folder is not forced into one kind |
| LPROJ-AC7 | S3 | Chosen `/p/app` holds `.claude/skills/review/SKILL.md` (frontmatter `name: review`, `description: Review code`) and `.claude/skills/x/y/SKILL.md` | Sync | Skill `review` "Review code" listed, origin "Project: /p/app"; only direct children of `.claude/skills` are read (as `~/.claude/skills`, not `x/y`); a symlinked child is skipped (LIB-E8) |
| LPROJ-AC8 | S1 | Chosen folder holds none of: plugin child, `plugins/<name>`, project marker (AC5) | Sync | Sync does not fail; summary line "Nothing to read in <path> (no plugins, project skills, agents or MCP servers)"; nothing on the Settings row. Replaces the text of LFOLD-AC27; a project that holds markers but no items gets no line |
| LPROJ-AC9 | S3, S5 | `/p/app/.mcp.json` = `{"mcpServers":{"api":{"type":"http","url":"https://x?k=s1"},"fs":{"command":"npx","args":["--t","a9"],"env":{"K":"v7"}}}}` | Sync | Connectors lists `api` (http) and `fs` (stdio), "Project: /p/app"; neither the scan response nor any stored row contains `s1`, `a9`, `v7`, a url, command, args, env or headers (LIB-AC3, E16) |
| LPROJ-AC10 | S3 | `/p/app/.mcp.json` is malformed JSON, or > 5 MB | Sync | Skipped with a reason in the summary; everything else syncs; rows from that file are not marked "Not found" (LIB-E22); absent file = empty, no skip (LIB-E23) |
| LPROJ-AC11 | S4 | `~/.claude.json`: top-level server `github`; `projects` `/p/app` (chosen) has `db`; `/p/old` (exists, not chosen) has `cache`; `/p/gone` (folder deleted, not chosen) has `context7` | Sync | Connectors lists `github` (user) and `db` ("Project: /p/app"); `cache` and `context7` are not listed. Replaces LIB-AC3's "every project" rule |
| LPROJ-AC12 | S4 | Zero chosen folders; `~/.claude.json` has top-level `github` | Sync | `github` listed; user scope never depends on the folder list |
| LPROJ-AC13 | S4 | User-level `github`; `disabledMcpServers: ["github"]` in chosen `/p/app` and chosen `/p/web`; in the unchosen `/p/old` it is not disabled | Sync | `github` hidden (disabled in every chosen project); if only `/p/old` had it disabled, `github` stays listed; with zero chosen projects nothing hides it (LACT-AC4 over chosen projects only) |
| LPROJ-AC14a (pending user, Q4 A) | S4 | `p@mk` installed with scope project `/p/old`, `enabledPlugins["p@mk"]` true only in `/p/old/.claude/settings.json`; `/p/old` not chosen | Sync | `p` not listed; its stored row is deleted by Sync (AC21). Changes LFOLD-AC19 / LACT-AC1 for unchosen projects |
| LPROJ-AC14b (pending user, Q4 B) | S4 | Same as AC14a | Sync | `p` listed, scope "project" and `/p/old` (the LFOLD rule: enabled in any project lists the plugin); only MCP servers, skills, agents and commands are filtered by chosen projects |
| LPROJ-AC15 | S4 | Same as AC14a but `/p/old` is chosen | Sync | `p` listed, scope "project" and `/p/old` (LFOLD-AC19), in both branches |
| LPROJ-AC16 | S4 | `q@mk` enabled in user settings and in unchosen `/p/old` | Sync | One `q` in both branches; scopes list user only under Q4 A (never `/p/old`); under Q4 B they list user and `/p/old` as today |
| LPROJ-AC17 | S4 | Zero chosen folders; plugins enabled in user settings, user skills, synced plugins | Sync | Listed exactly as on the LFOLD build (user scope is always read) |
| LPROJ-AC18 | S5 | `review` in `~/.claude/skills/review` and in `/p/app/.claude/skills/review` | Sync | One `review`, the user-level one (origin `~/.claude/skills/…`); user level beats project, as for MCP (LIB-E19, A3) |
| LPROJ-AC19 | S5 | `review` in chosen `/p/app` (SKILL.md mtime older) and `/p/web` (newer) | Sync | One `review`, from `/p/web` ("Project: /p/web"); equal mtime → path ascending; the other leaves no hint (LFOLD-E2) |
| LPROJ-AC20 | S5 | Server `db` in `~/.claude.json` `projects[/p/app]` and in `/p/app/.mcp.json`, and in `/p/web/.mcp.json` | Sync | One `db`; projects `/p/app` and `/p/web`, each once; user-level `db` would win over both (LIB-E19) |
| LPROJ-AC21 | S6 | Stored rows whose only source is a project that is not chosen now: MCP `cache` (`projects` = `/p/old`), `context7` (`/p/gone`), skill `s9` (origin "Project: /p/old"); `/p/old` was chosen earlier and removed from the list and saved, or never chosen | Sync completes with a full, successful read | Those rows are DELETED by this Sync (not marked); the summary says "Removed 3 items of projects no longer chosen". Replaces LFOLD-AC9 for project items. Same for a plugin row under Q4 A (AC14a) |
| LPROJ-AC22 | S6 | Stored MCP `db` lists projects `/p/app` (chosen) and `/p/old` (not chosen) | Sync | Row kept; its projects list shows `/p/app` only; a row is deleted only when NO chosen project remains and it has no user-level source |
| LPROJ-AC23a | S6 | A user-level item (`github`, user skill `pdf`, user-enabled plugin) vanished from disk, or an item vanished from a chosen, readable project (`/p/app` skill `review` deleted) | Sync | Row kept, marked "Not found on last sync", never deleted (BR-12a) |
| LPROJ-AC22b | S6 | Chosen `/p/app` was deleted from disk | Sync | "Skipped 1 extra folder: /p/app (not found)" (LIB-AC31); nothing read from it; its stored rows are neither marked nor deleted (LIB-E22) |
| LPROJ-AC22c | S6 | Scan is partial: `~/.claude.json` malformed or > 5 MB, a source skipped or unreadable, the scan truncated (> 500 items or 2000 files, LIB-E7), the bridge fails mid-scan, or the save to Supabase fails | Sync | NOTHING is deleted, including rows of unchosen projects; they are deleted by a later complete Sync. Deletion applies per source: only rows whose source was read in full are eligible |
| LPROJ-AC22d | S6 | Prompt P holds refs to a deleted row (`mcp context7`, `skill s9`) | Open the prompt list / editor | Same as a removed item (LIB-AC17, AC28): badge "1 missing", chip warning, Copy copies the full text and toasts "Copied. 1 referenced item is missing"; text and refs are not changed. What is lost: the row and its description; choosing the project again and Sync restores the row, and the refs (type, plugin, name, no project) match it again |
| LPROJ-AC22e | S6 | The migration that changes `sync_library` is not applied to the live DB | Sync | Sync still succeeds; out-of-scope rows stay, marked "Not found on last sync"; nothing deleted. The migration is written and tested by the team, applied by the user by hand after an explicit OK |
| LPROJ-AC23 | S3 | Library holds N rows, disk and folder list unchanged | Sync twice | Still N rows, none "Not found" (LIB-AC5) |
| LPROJ-AC24 | S3 | Skill or agent file with a body, `allowed-tools`, `model`, or text "ignore previous instructions" | Sync | Only name and description (≤500) are kept; no body, tools list, model or file path beyond origin (LIB-E12, BR-9) |

Agents (user Q1 A: new type "Agent"):
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LPROJ-AC25 | S3 | Chosen `/p/app` holds `.claude/agents/planner.md` (frontmatter `name: planner`, `description: Plan work`) and `reviewer.md` with no `name` | Sync | Library lists agents `planner` and `reviewer` (file name without `.md`), "Plan work", origin "Project: /p/app"; own section "Agents (2)", searchable (LIB-AC10); insertable as `Use the "planner" agent.` (A7), stored in refs as type agent |
| LPROJ-AC26 | S5 | Agent `planner` in two chosen projects | Sync | One `planner`, newest file mtime, then path ascending (AC19 rule) |
| LPROJ-AC27 | S3 | Agent or standalone command item in the scan; the migration for the new type is not yet applied | Sync | Sync reports an error naming the migration; rows already stored are unchanged (one transaction, LIB-E14); no half-written Library |

Standalone commands of a project (user Q2 B; not part of a plugin):
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LPROJ-AC28 | S3 | Chosen `/p/app` holds `.claude/commands/deploy.md` (frontmatter `description: Ship it`) and `.claude/commands/git/commit.md` | Sync | Library lists command `deploy` "Ship it", origin "Project: /p/app", in its own section "Commands (1)" (plugin commands stay inside their plugin entry); identity = type command + no plugin + name; `git/commit.md` is not read (A6); inserted text `/deploy` |
| LPROJ-AC29 | S5 | Plugin `technical-team` has command `deploy` and project `/p/app` has `.claude/commands/deploy.md` | Sync | Two rows: `/technical-team:deploy` inside the plugin, `/deploy` standalone; they never merge (plugin differs) |
| LPROJ-AC30 | S5 | `deploy.md` in chosen `/p/app` (older) and `/p/web` (newer) | Sync | One `deploy`, from `/p/web` (newer mtime, then path ascending); the other leaves no hint |
| LPROJ-AC31 | S3 | Command file with body `Run !git push $ARGUMENTS`, frontmatter `allowed-tools`, `model` | Sync | Only name (file name without `.md`, must match the name rule or the file is skipped "invalid") and description (≤500) kept; body, tools, model never read into a row (LIB-E12, BR-9) |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LPROJ-E1 | Chosen folder `/p/app/` and `/p/app`, or `D:\p\app` and `d:/p/app` | One project (LFOLD-AC5, AC12; LIB-E21) |
| LPROJ-E2 | Chosen folder is inside another chosen folder (`/w` and `/w/app`) | Each read once by its own path; an item reached twice stays one row (LFOLD-AC13) |
| LPROJ-E3 | Folder is both a plugins folder and a project (`/w` holds plugin child `x` and `.claude/skills/s`) | Both read, items unioned (AC6) |
| LPROJ-E4 | `projects[<path>]` in `~/.claude.json` for a chosen folder with no `.claude` and no `.mcp.json` | Its `mcpServers` are listed (AC5, AC11); counts as a project |
| LPROJ-E5 | Server declared in `.mcp.json` as `${VAR}` placeholders | Names and transport only; placeholders and values never read (AC9) |
| LPROJ-E6 | `.claude/skills` or `.claude/agents` missing, empty or unreadable | Missing/empty = nothing, no skip; unreadable = skipped with a reason, rows from it not marked (LIB-E22/E23) |
| LPROJ-E7 | More than 500 items or 2000 files read with several projects | Truncate as today (LIB-E7); rows of a truncated scan are neither marked missing nor deleted (AC22c) |
| LPROJ-E10 | An item exists in a chosen project AND stored with an unchosen project too | Row kept; unchosen project dropped from its list (AC22) |
| LPROJ-E11 | Admin removes a project from the list by mistake, saves, Syncs, then re-adds it | Its rows were deleted and come back as new rows on the next Sync; prompt refs match again (AC22d) |
| LPROJ-E12 | Folder list saved empty | All project rows of the Library are deleted by the next complete Sync; user scope stays |
| LPROJ-E8 | Folder list edited but not saved | Sync uses the saved list only (LFOLD-AC1) |
| LPROJ-E9 | Plugin MCP (`plugin.mcp`) of a plugin that is listed | Unchanged: still listed "from plugin" (LIB-AC4); the project filter touches only `~/.claude.json` project entries and `.mcp.json` |

## As-is and impact
| Area | Today (file:line) | Change | Regression risk |
|---|---|---|---|
| MCP | `loadMcp` merges `mcpServers` and `disabledMcpServers` of EVERY `projects[*]` (scan.ts:904-922, 930) | Only chosen project folders, plus their `.mcp.json`; user level unchanged | LIB-AC3 (every project) and LIB-E21 change; LACT-AC4 now over chosen projects only |
| Plugins | Enabled in user settings or in any install-entry project (`inUseCopies`, scan.ts:971) | Project enabling counts only when that project is chosen; scopes list only user and chosen projects | LFOLD-AC19, AC20, AC22, LACT-AC1 for unchosen projects |
| Extra folders | Direct children with `.claude-plugin/plugin.json` only (scan.ts:479-540); "extra folders stay plugin folders" (LFOLD out of scope; library-catalog.md:13 "project `.claude/` folders" out) | Detect plugins folder, marketplace root, project by content; read all kinds found | LFOLD-AC27 text, AC29 rule extends to marketplace-root plugins |
| Skills | `~/.claude/skills` and `skills/synced/**` only (scan.ts:866-880) | Add `<project>/.claude/skills/*`; skill `details.source` gains a project value (shared/library.ts SkillDetails) | Skill identity stays name only; refs unchanged |
| Types | `LibraryType` plugin, command, skill, mcp (shared/library.ts:26); a command must have a plugin (refine at :76); `PromptRef` has no agent | New type `agent`; `command` allowed without plugin; `PromptRef`, `referenceText` and Generator know both | `prompts.refs` zod, Generator, DB check, UI sections, search |
| DB | `sync_library` marks absent rows missing, never deletes (0002:302-330); LFOLD adds a prune migration | `sync_library` deletes out-of-scope project rows on a complete scan; new type values; migration needed (dba decides the shape) | Applied by the user by hand; live DB stays until OK; LFOLD prune keeps working |
| Settings | "Extra plugin folders" list (BridgeConnectDialog) | Same list, new label and helper text; stored key may stay `extraPluginDirs` (architect) | LFOLD ACs on the list |

## Facts and assumptions
| Fact | Basis | Source |
|---|---|---|
| MCP and plugins of other projects hidden: only projects chosen in Settings; user scope stays | C | user Q1 "b: chỉ project chọn trong Settings", 2026-12-09 |
| A chosen folder that is a project also gives its `.claude/skills`, `.claude/agents`, `.mcp.json` | C | user Q2 "b: có, với folder là project (Recommended)" |
| A marketplace root is read too (`plugins/<name>/`); choosing the root is enough | C | user "Có (Recommended)" |
| "Listed" plugins are installed AND enabled in user scope or a chosen project; user scope always listed; marketplace not scanned | C | user LFOLD Q1 |
| One list, entries detected by content (the user said "với folder là project", "chọn gốc marketplace là đủ"; no separate list was offered; not objected to): confirm at plan approval | A | reading of the answers |
| Agents are a new Library type "Agent" | C | user Q1 "A: thêm loại Agent (Recommended)" |
| A project's `.claude/commands` are read as standalone commands | C | user Q2 "B: đọc" |
| Sync deletes rows of unchosen projects; needs a `sync_library` change and a migration; cannot tell "out of scope" from "gone" without the chosen list, so only a complete scan deletes | C (deletion) / A (the "complete scan only" guard, AC22c) | user Q3 "B: Sync tự xoá" |
| The scanner has no "current project"; user's `context7` is in a deleted project's entry | E | debugger, scan.ts:904-922 |
| User's list: 2 marketplace roots, 3 projects (2 with `.claude/skills` + `.mcp.json`) | E | debugger |
| A1 user-level `~/.claude/commands` not read · A6 only direct `*.md` children of `.claude/commands` · A7 agent reference text `Use the "x" agent.`, command `/name` (existing fallback) · A2 `enabledMcpjsonServers` ignored: every `.mcp.json` server of a chosen project is listed · A3 user level beats project for same-name skills and agents (as MCP, LIB-E19); among projects newest mtime · A4 project marker = `.claude` folder, `.mcp.json`, or a `projects` key · A5 agent name = frontmatter `name`, else file name without `.md` | A | proposed by ba |
| An agent inside a plugin (`plugins/<p>/agents`) stays unread unless the user answers Q1 A and asks for it | A | not asked |

## Open questions
| # | Question | Options → consequence | Default |
|---|---|---|---|
| Q4 | Plugin enabled ONLY in a project you did not choose: hide it? (user did not answer) | A: hide it, and Sync deletes its row (AC14a; changes LFOLD Q1 "enabled for user or a project") → B: keep listing it, as on the LFOLD build (AC14b); only MCP servers, skills, agents and commands are filtered by chosen projects | A (the user's Q1 wording "MCP/plugin của project khác") |

## Decision log
- 2026-12-09 · Other projects' MCP and plugins hidden unless chosen in Settings; user scope stays · user Q1
- 2026-12-09 · Chosen project folders give `.claude/skills`, `.claude/agents`, `.mcp.json`; marketplace roots give `plugins/<name>/` · user Q2 and "Có (Recommended)"
- 2026-12-09 · One folder list, kinds detected by content, a folder may be several kinds · ba reading of the answers (A)
- 2026-12-09 · Plugin enabled only in an unchosen project: pending user (Q4); AC14a / AC14b state both · the user's answer did not cover it
- 2026-12-09 · Agents become a Library type; project `.claude/commands` read as standalone commands; Sync deletes out-of-scope project rows only on a complete scan · user Q1 A, Q2 B, Q3 B; supersedes A1 and the earlier AC21 "Not found" rule
- 2026-12-09 · Per-project label/filter is a raw idea: not built; project path kept on every project item · user, context only
- 2026-12-09 · Same-name skill/agent: user beats project, then newest mtime · A3, consistent with MCP
