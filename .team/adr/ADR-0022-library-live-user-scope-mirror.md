# ADR 0022 — The Library is a live, read-only mirror of Claude user scope on this machine

Status: accepted (user approved the plan 2026-12-19, "Duyệt Q1b và Q2a") · Date: 2026-12-18 · Story: LLOCAL

> Owner: **team-architect**. Supersedes ADR-0015. Amends ADR-0019 (MCP back, names only) and ADR-0009 (no Library on hosted). Keeps ADR-0006 (route, guards, caps). Detail: `.team/archive/library-local-scan/system-design/library-local-scan.md`.

## Context
- User decision 2026-12-18: "change logic library that don't be work on vecel or superbase anymore. This library only work when user ran on local machine that will be mimic list skills, plugins, mcps that user already installed in userscope."
- ADR-0015 made the Library a hand-kept Supabase list (Add item, Import, `.skill`, GitHub); it goes stale and lives on the server.
- Only a local process can read `~/.claude`; `GET /api/library/scan` (ADR-0006) already does this read-only behind the guard chain.
- User-scope MCP servers live in `~/.claude.json` top-level `mcpServers` (code.claude.com/docs/en/mcp); that file also holds MCP keys and account data.
- Prompts reference items by `refKey` (type + plugin + name) only; nothing needs a stored row.

## Decision
- We read the Library live from the bridge scan on each use and store none of it. The scan covers user scope only: `~/.claude/skills`, user-scope plugins (commands, skills, MCP names), and `~/.claude.json` top-level MCP server names, never their values.
- claude.ai connectors (Q1b): the names in `~/.claude.json` `claudeAiMcpEverConnected` only, labelled "claude.ai, seen before"; a display name, not a reference (`shared/library.ts:ScanConnector`). No current connector list exists on disk.
- No plugin-level reference (Q2a): plugins are groups; their commands, skills and MCP names are the refs. `PromptRef` and `0002:library_refs_valid` unchanged.
- MCP is a referenceable type again (names only; not sent to the Generator). The hosted build has no Library: no route, nav item, picker or scan code. `library_items` stays unused until a separate user OK.

## Alternatives
| Option | Why not |
|---|---|
| Keep `library_items`, refreshed from the scan (Sync) | User: no Supabase; Sync, stale rows and prune rules were already rejected (ADR-0015) |
| Cache the last scan in localStorage | A stale mirror; the scan is local file reads |
| `claude mcp list` / `claude plugin list` from the bridge | Spawns Claude, parses text, starts servers to health-check them (ADR-0018, ADR-0003) |
| Local + project scope too (ADR-0018) | User asked for user scope; project paths would reach the browser |
| Hosted Library from Supabase, read-only | Contradicts the user decision |
| claude.ai connectors not listed (Q1a) | User chose Q1b |
| Ref type `plugin` (Q2b) | User chose Q2a; would need a `library_refs_valid` migration and `PromptRef` change |

## Consequences
- Good: the Library is always what Claude Code has installed; no machine data on the server; Add/Import/GitHub/`.skill`/delete code and the GitHub CSP hosts go; scan responses carry no paths.
- Bad: no Library on hosted or while the bridge is down (chips show no missing state, Generator runs with an empty catalog).
- Bad: refs saved from the old list may show "missing" when not installed here; plugins installed only in local/project scope are no longer listed.
- Bad: user-scope `mcpServers` is often empty (ADR-0018 evidence); the claude.ai list is history, so it can name connectors since removed.
- Breaking scan shape: browser and bridge must run the same build (as ADR-0019).
- Dead schema grows: `library_items` joins `sync_library`, `missing`, `last_seen_at`, `details` until a dba cleanup with the user's OK.

## Decision log
- 2026-12-18 · Library = live read-only mirror of user scope, nothing stored · user decision 2026-12-18
- 2026-12-19 · Accepted; Q1b claude.ai connectors from `claudeAiMcpEverConnected` names only, "seen before"; Q2a no plugin-level ref · user "Duyệt Q1b và Q2a"
