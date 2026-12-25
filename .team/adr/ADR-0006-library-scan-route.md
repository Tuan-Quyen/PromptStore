# ADR 0006 — Read-only Library scan route on the bridge

Status: accepted (built and shipped, checked against `bridge/src/routes/library.ts`, `library/scan.ts`, 2026-12-09) · Date: 2026-12-02 · Item: library-catalog

> Owner: **team-architect**. File: `.team/adr/ADR-0006-library-scan-route.md`. Extends ADR-0003 (guard chain, BR-9). Detail: `.team/archive/library-catalog/system-design/library-catalog.md` § Contracts.

## Context
- Library must list the admin's plugins (commands, skills), skills and MCP servers from the local Claude Code install (LIB-AC1–AC4); only a local process can read `~/.claude`.
- `~/.claude.json` and `.mcp.json` hold MCP urls with keys, commands, args, env and headers (secrets, LIB-AC3, E16); `~/.claude.json` is ~279 KB here and also stores per-project state.
- The bridge holds no Supabase credentials (ADR-0004); it already exposes routes only behind `guard.ts:guardChain`.
- A route that took a path from the client would turn the bridge into a file reader for anything holding the token.

## Decision
- `GET /api/library/scan` behind the unchanged guard chain; takes no body or query; reads only fixed roots under `os.homedir()` (`~/.claude/plugins/installed_plugins.json` and plugin folders it lists inside `~/.claude/plugins/`, `~/.claude/skills/*/SKILL.md`, `SKILL.md` under `~/.claude/skills/synced/` up to depth 4, `~/.claude.json` top-level and per-project `mcpServers`) plus the plugin folders directly inside dirs named by the server env `LIBRARY_EXTRA_PLUGIN_DIRS` (user decision Q1; never from the client).
- Duplicates collapse to one item, the newest copy (one total-order comparator for plugins: semver first, higher semver, later `lastUpdated`, root order, later mtime, path; `SKILL.md` mtime for skills, user-level before project-level for MCP; ties by fixed root order).
- Returns metadata built field by field (type, plugin, marketplace, name, description ≤500, transport enum, plugin version/scopes); never url, command, args, env, headers, install paths or file bodies. Read-only fs calls; no symlink/junction followed; realpath containment; caps 500 items, 100 KB per file, 5 MB per config; spawns no Claude.
- Each skip names the scope it left unread; the browser saves the result to Supabase under RLS (RPC `sync_library`), which never marks rows of a skipped scope missing.

## Alternatives
| Option | Why not |
|---|---|
| Client sends the folder to scan | Path traversal / arbitrary file read surface; extra roots come from server env instead |
| Bridge writes rows to Supabase itself | Needs a service key or JWT forwarding (ADR-0004) |
| Ask Claude (`claude -p`) to list its plugins | Needs tools and file access, against ADR-0003; output not deterministic |
| Return raw parsed JSON and filter in the browser | Secrets would cross the bridge boundary |

## Consequences
- Good: no new secret, no new input surface; pure scanner testable on temp-dir fixtures; secrets test asserts the serialized response.
- Bad: plugins installed outside `~/.claude` (e.g. the Claude desktop app's folder holding `technical-team` on this machine) need `LIBRARY_EXTRA_PLUGIN_DIRS`; that path can go stale when the desktop app changes its ids (skip reason shown, AC31).
- Bad: `skills/synced` and the desktop plugin folder are internal layouts of the desktop app; a change skips items, never crashes.
- Risk `unverified`: junctions reported by `lstat().isSymbolicLink()` on Windows; realpath containment backs it up.
- A future change of Claude Code's file layout breaks Sync softly (items skipped with reasons), never the app.

## Decision log
- 2026-12-09 · Accepted: route reads nothing from the request, fixed roots, field-by-field metadata, caps 500 items / 100 KB / 5 MB, no Claude spawn, skip scopes feed `sync_library` keep · matches `routes/library.ts:libraryRoute`, `scan.ts`, `shared/library.ts`
- 2026-12-09 · Drift: extra plugin dirs come from `.data/bridge.json` `extraPluginDirs` (settable by `PUT /api/settings`), not env `LIBRARY_EXTRA_PLUGIN_DIRS` · ADR-0010; `scan.ts:ScanOptions` comment still names the env var
- 2026-12-09 · Drift: roots added beyond the list above: account-synced plugins `~/.claude/plugins/synced/*/manifest.json`; Claude settings files read to keep only active items (`enabled.ts`); plugin MCP servers listed · later scope library-synced-plugins, library-active-only
- 2026-12-09 · Drift: extra file-read budget `shared/library.ts:LIBRARY_MAX_FILES_READ` (truncated scan never marks rows missing) · not in the original caps
