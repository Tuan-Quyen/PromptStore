# ADR 0018 — Import from Claude reads every scope the CLI shows; origin is shown, never stored

Status: Superseded by ADR-0019 · Date: 2026-12-10 · Story: LCOL

> Owner: **team-architect**. Amends ADR-0015 (Decision line "the scan reads user scope only"; "one-shot user-scope import") and ADR-0006 (scan sources). Detail: `.team/archive/library-collapse-mcp-import/system-design/library-collapse-mcp-import.md`; requirements `.team/archive/library-collapse-mcp-import/requirements/library-collapse-mcp-import.md` (LCOL-AC11..AC23).

## Context
- Import showed 0 MCP servers: user `mcpServers` in `~/.claude.json` is empty; the CLI's servers are local (`projects[<path>].mcpServers`), project (`<path>/.mcp.json`), plugins installed at `scope: local`/`project`, and claude.ai connectors (account-side; on disk only the name history `claudeAiMcpEverConnected`).
- User-scope gaps: `plugin.json` `mcpServers` not read; plugins `false` in `enabledPlugins` listed as if on.
- User decision 2026-12-10: add local/project servers and claude.ai connector names; read `plugin.json` `mcpServers`; list disabled plugins with a mark.
- LFOLD/LPROJ (ADR-0012..0014, superseded) failed on a configured folder list, project paths stored on rows and removal rules.

## Decision
- The scan reads, read-only and capped: user scope as today; MCP servers of every `projects[*]` key of `~/.claude.json` (local) and its `.mcp.json` (project); plugins installed at any scope (all their items); `plugin.json` `mcpServers`; `enabledPlugins` of `~/.claude/settings.json`; claude.ai history names. Name + transport only.
- One scanned row per Library identity (type + plugin + name) with every `origin` (scope, `~`-shortened folder path, folder missing) and a `disabled` flag. Origins and `disabled` live only in the scan response and the Import dialog; `library_items` and the DB stay unchanged.
- A claude.ai connector is an `mcp` item with `transport: null` (DB check allows only http/sse/stdio); the dialog labels it "claude.ai connector".
- A claude.ai name equal to a configured server with a transport merges into that row and drops the claude.ai origin (schema needs claude.ai rows transport null); without a transport both origins stay (LCOL-E1a).

## Alternatives
| Option | Why not |
|---|---|
| Keep user scope only (ADR-0015 as is) | Admin's real servers never appear; user chose "2 & 3" |
| Run `claude mcp list` from the bridge | Spawns the CLI on the user's config, parses human text, and health-checks (starts) every server |
| Store scope/project on `library_items` | LPROJ's per-project state and a migration; a prompt ref needs only the name |
| Store `transport: 'claude.ai'` | Migration of the 0002 transport check for a label only Import shows |
| One row per origin | Three ticks for one identity, one saved row; confusing counts (LCOL-E1) |

## Consequences
- Import shows what the CLI sees with origins; Library model, DB, Add item and the hosted build do not change.
- More reads per scan (one `.mcp.json` per project, settings.json, plugin.json), bounded by a project cap and the existing file, byte and item caps.
- Local paths reach the browser in the dev build only; never stored, never in the hosted bundle.
- claude.ai names are history: removed connectors may show; the dialog says so.
- A bridge process still on the old code fails the stricter `ScanResponse` ("Bridge unreachable") until restarted.
