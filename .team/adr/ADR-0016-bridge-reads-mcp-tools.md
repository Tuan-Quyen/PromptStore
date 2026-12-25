# ADR 0016 — The bridge runs a confirmed stdio MCP server once to read its tool names

Status: rejected — the user chose names only on 2026-12-09 ("Duyệt, MCP chỉ lấy tên") · Date: 2026-12-09 · Story: LMAN

> Owner: **team-architect**. Kept as a record. Current design: `.team/archive/library-manual-list/system-design/library-manual-list.md` (MCP = name + transport from the file).

## Context
- Add item > MCP could fill the description with the server's tools only by starting the server (MCP `tools/list`); only the bridge can start a process.
- No bridge route runs a program named by the request (ADR-0003, ADR-0006); this one would make the bridge token equal to "run a program as the admin".

## Decision
- Proposed, not taken: `POST /api/library/mcp-tools`, one stdio server per request, no shell, 15 s, kill of the process group, own minimal JSON-RPC client, env only in the request body.

## Alternatives
| Option | Why not |
|---|---|
| Names + transport only (chosen by the user) | — no code-execution surface; descriptions stay empty |
| `@modelcontextprotocol/sdk` client | New dependency tree for two requests |

## Consequences
- MCP items carry no tool list; the bridge keeps its surface (no request-named program runs).
