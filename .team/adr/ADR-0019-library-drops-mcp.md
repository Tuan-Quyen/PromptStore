# ADR 0019 — The Library has no MCP item type; Import reads plugins and skills only

Status: accepted, amended by ADR-0022 · Date: 2026-12-10 · Story: LNOMCP

> Owner: **team-architect**. Supersedes ADR-0018. Amended by ADR-0022: MCP is back as names only, the scan reads user scope only. Detail: `.team/archive/library-drop-mcp/system-design/library-drop-mcp.md`.

## Context
- The Library cannot get MCP descriptions: ADR-0016 (run a server to read its tools) stays rejected, claude.ai connectors have no token, a registry lookup is a risk.
- Claude Code sees its connected MCP servers itself; a pasted prompt can use them without the Library or the Generator knowing them.
- User decision 2026-12-10: "vậy thôi xoá luôn đường mcp đi nếu ko khả dụng. prompt paste vào claude thì cũng có khả năng tự dùng khi cần"; scope "Xoá khỏi Library".
- 9 hosted `library_items` rows have type `mcp`; prompts and sessions may hold `mcp` refs.

## Decision
- Library items are `command | skill` only: no MCP in Add item, Import, list, filter, picker, Generator catalog or notices.
- Import scans plugins installed at any scope (commands, skills) and `~/.claude/skills`, with origins (user/local/project) and `disabled` (kept from ADR-0018); it no longer reads `~/.claude.json`, `.mcp.json` or `plugin.json`.
- Stored refs keep a legacy `mcp` value (read only, shown missing); existing `mcp` rows are hidden by the list query; no migration until dba deletes them with the user's OK.

## Alternatives
| Option | Why not |
|---|---|
| Keep MCP with name + transport only (ADR-0018) | No description, so the Generator cannot pick one; Claude Code already knows them |
| Read MCP tools by running servers (ADR-0016) | Rejected: runs third-party code |
| Show old mcp rows as deletable | Keeps MCP in the UI |
| Drop `mcp` from stored refs too | Breaks the prompt editor and old sessions |

## Consequences
- Smaller scan: no `~/.claude.json` read, no project folder walk, no claude.ai names, no path of a project without plugins.
- Prompts with old MCP sentences keep their text; their chips show missing.
- DB still accepts `mcp` and `transport` (no UI path writes them); a later check migration is optional.
- Browser and bridge must be the same build (strict `ScanResponse`).

## Decision log
- 2026-12-19 · Amended by ADR-0022: `mcp` is a live ref type again (user `~/.claude.json` `mcpServers` keys and user-plugin MCP names, never values); origins and local/project scope dropped; Import removed · LLOCAL, user approved 2026-12-19
