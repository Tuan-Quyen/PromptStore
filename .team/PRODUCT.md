# Product

> Owner: **team-ba**. The product's current truth: a closed item's requirements merge here; delete rows no longer true.
> Basis: **C** confirmed by the user · **E** evidenced (file:line, doc) · **A** assumption.
> **Budget:** ≤ 150 lines. One row per rule; no history.

## Vision
Prompt Store is a personal, local-only web app for one admin to store, categorise, reuse and generate prompts that run packaged workflows from Claude Code plugins, skills and MCP servers the admin already has, instead of spelling every step out. A Library, kept by hand (with a one-shot import of user-scope items from the local Claude Code install through a local Node.js (Hono) bridge), lists those items; prompts and the Generator reference them. Data lives in Supabase (Auth + Postgres + RLS). The app does not create, edit or install skills, plugins or MCP servers.

## Users
| Role | Goal |
|---|---|
| Admin (the only user) | Keep a searchable prompt library, fill templates quickly, generate short prompts that call existing plugins/skills/MCP servers |

## Goals
| ID | Goal | Measure | Basis |
|---|---|---|---|
| G-1 | Find and copy a stored prompt in seconds | Search/filter/star/copy work per PROM-AC14–AC18 | C |
| G-2 | Reuse a prompt as a parameterised template | Edit variables, defaults, hint and example in the editor; card click fills and copies (PTE-AC1–AC24, PQU-AC1–AC5) | C |
| G-3 | Generate one prompt from an idea plus ≤10 selected Library items, with guided clarification | ≤3 clarify rounds, then one kind=prompt result; selected items it names are saved as refs, the rest shown "not used" (LIB-AC21–AC24; clarify rules PROM-AC29–AC37) | C |
| G-4 | Keep data private and the bridge unreachable by anything else | Single admin email gate, RLS, 127.0.0.1 + bearer + Host/Origin checks (PROM-AC4, AC8, AC41–AC44) | C |
| G-5 | Shorter prompts that run packaged processes | A prompt names a plugin command, plugin skill, skill or MCP server by inserted text; stored refs warn when one is gone, never while the Library is still loading (LIB-AC13–AC20, AC32) | C |
| G-6 | Know what is available locally without typing it | The Library is the admin's own list (add, edit, delete by hand); "Import from Claude" copies ticked user-scope commands, skills and connectors once; metadata only (LMAN-AC1–AC24) | C |

## Context
- Other systems: Supabase cloud (Auth, Postgres, RLS); Claude Code CLI run headless by the local bridge via `claude -p --output-format json --json-schema` and `--resume`; the admin's local Claude Code install (`~/.claude/plugins`, `~/.claude/skills`, `~/.claude.json`) read (user scope only) by the bridge on Import.
- Constraints: runs only on the admin's machine (`npm run dev` = Vite + bridge via concurrently, Vite proxy `/api`); no deploy, PWA or mobile; desktop/laptop widths.
- Stack fixed by the user: React, TS strict, Vite, Tailwind, shadcn/ui, React Router, TanStack Query, RHF+Zod, Lucide, Hono, Vitest+RTL. See `ARCHITECTURE.md` and `adr/`.

## Capabilities
Release 0.1.0 is live (`CHANGELOG.md`). Item `library-catalog` (LIB-*) is built, unreleased: the live DB stays on 0001 until the user applies `supabase/migrations/0002_library_catalog.sql` by hand after an explicit OK. Items ui-refresh, prompts-quick-use and prompts-template-editor are built and accepted, unreleased; migration `0003_prompt_variables.sql` is applied to the live DB. Open bugs and unrun checks: `ISSUES.md` I62–I68.
Archived specs (`archive/prompt-store/`) describe 0.1.0; LIB-* supersedes them where they differ.
Runbook: `docs/runbook.md`.

| Capability | Status (live / building / planned) | Requirements |
|---|---|---|
| Admin auth, protected routes, RLS | live | PROM-AC4, AC8 |
| Prompt CRUD, categories, search, favorites, copy | live | PROM-AC14–AC18 |
| Template editor in the prompt editor (variable list, quick-add, default, hint, example); the Builder page and Save as new prompt are removed | built, unreleased | PTE-AC1–AC29 |
| Card click quick use: plain prompt copies at once; template opens a fill-and-copy dialog with hint and `e.g.` placeholder | built, unreleased | PQU-AC1–AC5, PTE-AC16, AC19–AC23 |
| Glass UI theme on every screen, shared spacing/type scale, WCAG AA, 1024–1440 px without horizontal scroll | built, unreleased | UIR-AC1–AC3, AC5, PTE-AC30–AC33 |
| Inbox: drafts sent by `npm run prompt:send`, saved from `/inbox` | live | none (built after 0.1.0) |
| Generator history page (list, resume, delete sessions) | live | PROM-AC60–AC64 |
| Prompt Generator + local bridge, kind=prompt output from idea + Library items | built, unreleased (live build still outputs any kind until 0002 is applied) | PROM-AC29–AC44, LIB-AC21–AC24 |
| Library: hand-kept list (add, edit, delete), Import from Claude (user scope, one-shot), browse, search | built, unreleased | LMAN-AC1–AC24 |
| Library references in prompts (insert, ref list, missing warning) | built, unreleased | LIB-AC13–AC20, AC32 |
| Retire skill/plugin/mcp/set kinds and .zip export; fresh schema and data | built, unreleased (DB part waits for the user's apply of 0002) | LIB-AC25–AC26 |
| Remote sync of prompts (Google Drive, GitHub) via bridge | planned (out of scope now) | none |

## Business rules
| ID | Rule | Example | Basis |
|---|---|---|---|
| BR-1 | Only the user whose email equals ADMIN_EMAIL may use the app; there is no sign-up | Other valid Supabase user is signed out at once | C |
| BR-2 | Every table row is readable/writable only when user_id = auth.uid() | User B cannot read user A's prompts | C |
| BR-3 | Default categories (Engineer, Research, Marketing, Video, Writing, Other) are created by the app (RPC `ensure_default_categories`, once per signed-in session, only when the user has none). Names are 1–40 chars and unique per user, case-insensitive after trim, on create and rename ("Category already exists"). The admin may add, rename or delete any category except "Other" (system row): "Other" can be neither renamed nor deleted (DB trigger). Deleting a category moves its prompts to "Other" | Delete "Design" → its prompts go to Other; rename "UI" to " ui " when "UI" exists → rejected | C (seed, delete, Other undeletable) / E (rename rules: `supabase/migrations/0001_init.sql` `categories_user_name_key`, `protect_system_category`) |
| BR-4 | Starred prompts list first, then newest updated | Starred old prompt above unstarred new one | C (starred first) / A (updated_at desc) |
| BR-5 | Template variables are `{{param}}` or `{{param|default}}`; the default lives in the content; unfilled ones warn | `{{tone|formal}}` prefilled "formal" | C |
| BR-6 | Template variables carry optional Hint and Example (≤200 chars each) in `prompts.variables` jsonb, keyed by name; shown in the fill form (hint line, `e.g.` placeholder while empty); never copied; dropped on save when the name leaves the content. No page builds a prompt from a template: the card click fills and copies; `source_template_id` stays unused | Hint "City of the guest", Example "Da Nang" | C (storage, hint/e.g.) / A (limits, drop rule) |
| BR-7 | Generator: ≤4 questions per round, each with options + one recommended + free text; ≤3 clarify rounds; user may generate early | Round 3 answered → generate | C |
| BR-8 | A stored prompt is one body (kind `prompt`, DB-enforced). Skill, plugin and MCP server are Library items, never prompts; no set kind; no .zip export. Applying 0002 deletes all prompts and sessions, nothing migrated or backed up; only the user applies it | Insert kind `skill` → DB rejects | C |
| BR-9 | Bridge: 127.0.0.1 only, bearer token from .env, rejects foreign Host/Origin, has timeout and cancel. Claude has no file-write or Bash tools. The Library scan (`GET /api/library/scan`) is read-only, spawns no Claude, takes no client input, returns metadata only | Host "evil.com" → 403; scan has no MCP env, args, url, headers | C |
| BR-10 | Deletions need a confirm dialog (prompts, sessions, Library items) | Delete prompt → dialog | C |
| BR-11 | Generator history: deleting a session needs a confirm dialog; prompts saved from it stay | Delete session → confirm → row gone, prompts kept | A (confirm) |
| BR-12 | Library items are the admin's own: added by hand or copied once by Import from Claude (user scope, ticked, bridge build only). Identity = type + plugin + name per user; the same identity is refused or skipped on import. Nothing syncs with the machine afterwards | Import twice → no duplicates; delete a plugin on disk → Library unchanged | C (user "chốt B") / E (`library_items_identity_key` with `marketplace = ''`) |
| BR-12a | The app never changes or deletes a Library item by itself; stale items are removed by the admin | Rename a tool on disk → Library unchanged | C |
| BR-13 | A prompt references an item by inserted text (`/plugin:command`, `Use the "x" skill from the "p" plugin.`, `Use the "x" skill.`, `Use the "x" MCP server.`) plus a stored ref list (type, plugin, name; no marketplace; ≤50); an item with no present Library row shows a warning once the Library has loaded, never blocks Copy | Ref to removed plugin → badge "1 missing" | C (text + list, warn) / A (sentence forms) |
| BR-14 | Generator saves refs only for selected items whose reference text appears in the result as a whole token (`/p:feature.` counts, `/p:feature-dev` does not); others show "not used"; unselected mentions stay plain | Result names `feature` not `github` → one ref | A (boundary rule: LIB-AC23) |

## Glossary
| Term | Meaning |
|---|---|
| Template | Prompt with is_template=true containing `{{param}}` variables |
| Generator | Screen that turns an idea plus selected Library items into one prompt via Claude |
| Bridge | Local Hono server in `bridge/` that runs Claude Code headless and scans the local Claude Code install |
| Library | The admin's own list of commands, skills and MCP connectors (name, plugin, description), kept by hand, with a one-shot import from user scope |
| Import from Claude | Bridge builds only: the bridge reads user scope, the admin ticks items, the browser copies them once into `library_items`; items already in the list are skipped |
| Missing ref | A prompt ref with no matching Library item (type + plugin + name); its chip shows a warning, Copy still works |
| Ref | Stored pointer (type, plugin, name) from a prompt to a Library item |
| Clarify round | One Claude turn of ≤4 questions answered by the admin |
| Connector | An MCP server in the Library (not the Drive/GitHub sync of the backlog) |

## Backlog
| # | Opportunity | Option | Serves | Value | Size | Status |
|---|---|---|---|---|---|---|
| 1 | Pull/push prompts from Google Drive, GitHub, etc. | Remote sync through the local bridge | G-1 | medium (user stated as later phase) | L | idea |

## Decision log
- 2026-12-02 · MVP scope = auth, prompts, categories, builder, generator, bridge; sharing, versioning, team, multi-user, deploy excluded · user request
- 2026-12-02 · Category delete moves prompts to Other (Other protected); defaults seeded by app at first login · user answers Q1–Q3
- 2026-12-02 · Bearer token injected by the Vite proxy · user decision
- 2026-12-02 · MVP adds Generator history page · user decision
- 2026-12-02 · Session delete in history needs confirm · BA assumption
- 2026-12-02 · Item prompt-store closed at release 0.1.0; requirements merged here, specs archived under `archive/prompt-store/{requirements,system-design,frontend-design}/` · item close
- 2026-12-02 · BR-3 made exact: "Other" cannot be renamed, enforced in `0001_init.sql` · matches built behaviour
- 2026-12-02 · Product pivot: no generation of skill/plugin/mcp/set and no .zip export; Generator composes one prompt from selected Library items; Vision and Goals rewritten · user, side chat
- 2026-12-02 · Library = Sync of `~/.claude` through a read-only bridge route, metadata only, never MCP secrets; stored in Supabase · user answer (Sync replaced 2026-12-09, see below)
- 2026-12-02 · Sync also reads extra plugin folders from server env `LIBRARY_EXTRA_PLUGIN_DIRS`, `skills/synced/**`, per-project MCP servers; duplicates keep the newest version · user answers
- 2026-12-02 · Prompts reference items by inserted text plus a stored ref list; warn when an item is gone · user answer
- 2026-12-02 · Fresh start: all existing prompts (every kind) and Generator sessions are deleted, no migration or backup; wiping the live DB needs a separate explicit user OK · user answers
- 2026-12-02 · Library identity includes marketplace (unique on user, marketplace, plugin, type, name); prompt refs omit it, same-name plugins from two marketplaces are an accepted ambiguity · as built, `0002_library_catalog.sql`
- 2026-12-02 · A skipped or unreadable source never marks its rows missing; an absent file reads as empty · as built, QA S1/S10
- 2026-12-02 · Builder page and Save as new prompt removed; variables edited in the editor with default, Hint, Example in new `variables jsonb` (migration 0003, applied by the user 2026-12-02); route `/prompts/:id/build` = 404 · user decisions, item prompts-template-editor
- 2026-12-02 · Glass UI on every screen, WCAG AA kept; supersedes the no-blur/gradient style rule of ui-refresh for this aspect only · user decision
- 2026-12-02 · Items ui-refresh, prompts-quick-use, prompts-template-editor closed together: built, unreleased; 0003 applied; ui-refresh no-blur rule superseded by glass, its other rules kept · user "Đóng cả ba"
- 2026-12-02 · Item library-catalog closed: built, unreleased until the user applies 0002 · item close; unverified live: I66–I68
- 2026-12-09 · Library redefined: own list edited by hand + one-shot user-scope import; Sync, "Not found", extra plugin folders, marketplace rules removed · user "chốt B"; ADR-0015
