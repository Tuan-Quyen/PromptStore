# ADR 0017 — Generator turns read the Library only through the bridge-hosted prompt-store MCP, authorised by the user's JWT per turn

Status: superseded by ADR-0023 (2026-12-19; never built) · was: proposed · Date: 2026-12-10 · Story: GMCP · Amends: ADR-0003 §3-4, ADR-0004, ADR-0006

> Owner: **team-architect**. Contracts, threat model, gate checklist and plan: `.team/archive/generator-library-mcp/system-design/generator-library-mcp.md`.

## Context
- ADR-0003 gives `claude -p` no tools; since GLIB the browser sends the whole Library inline (name + description), which grows without control (user, 2026-12-10).
- User decisions 2026-12-10: only the bridge's own MCP `prompt-store`, only the user's Library; built-in tools off; MCP served by the bridge on localhost over HTTP; tools on clarify, generate and refine; new `detail` column; tool failure stops the turn.
- Auth "A: mỗi lượt": the app is already signed in (supabase-js keeps and refreshes the session); the bridge may use the app's JWT for one turn only.
- ADR-0004: bridge stateless, no Supabase credentials. ADR-0011: the Supabase connection is chosen at runtime in the browser.

## Decision
1. The bridge serves `POST /mcp` (stateless Streamable HTTP JSON-RPC, own handler, outside the `/api` guard) with exactly `library_list` (ranked search, paged, returns item ids) and `library_get(ids ≤ 10, sections?)` (outline tier: `reference`, frontmatter, intro, section list; then only the asked sections, split by `##` headings at read time; no call caps, byte budget or pagination). Access needs a per-turn random token, stored hashed, dead when the run settles; Origin refused.
2. Every clarify/generate/refine turn carries the app's access JWT + Supabase URL + publishable key; the bridge holds them in memory for that run only and calls Supabase REST with them, so RLS scopes every row. A Supabase/auth failure fails the turn (`library_auth_failed` / `library_unavailable`).
3. `claude -p` for those turns: `--tools ""`, `--mcp-config <run dir>/mcp.json` (type `http`, turn token only), `--strict-mcp-config`, `--allowedTools` the two `mcp__prompt-store__*` names, `--permission-mode dontAsk`, `--max-turns` 8 (proposed; was 5 before the tiered read; T1 measures, user confirms). No inline Library.

**Amendments (narrow):**
- ADR-0003 §3-4: `--allowedTools` is allowed with exactly those two names and only with the bridge's own `mcp.json`; inbox args unchanged.
- ADR-0004: the bridge may read (never write) `library_items` and RPC `library_search` with the forwarded user JWT during a turn; no refresh token, no persistence, no service key; JWT never in mcp.json, env, argv, files, logs, tool output or errors.
- ADR-0006: the scan may return a command/skill file as `detail` (whole file, ≤ 102400 B = `LIBRARY_MAX_FILE_BYTES`); configs, urls, env, headers still never.

## Alternatives
| Option | Why not |
|---|---|
| Stdio MCP server with the JWT in env | Credential inside the claude child; second process |
| Whole Library inline per turn | User rejected: prompt length, no control |
| Bridge-held service key | Bypasses RLS; a stored secret |
| Supabase URL/key in `.data/bridge.json` | Drifts from the runtime connection; `iss` check pins the host instead |
| Built-in `Read`/`Glob`/`Bash` or other MCP servers | Refused by the user |
| `@modelcontextprotocol/sdk` | Adapter + dependency tree for 5 methods; T1 fallback |
| Whole `detail` per `library_get`, or stored sections | User: read on principle, split at read time, no new column |

## Consequences
- Good: the Library scales past the prompt; Claude reads real item text on demand; RLS, not bridge code, isolates users; the model and the CLI never hold the JWT.
- Bad: a second auth path on the bridge listener; the bridge now calls Supabase; each turn pays one or more model round trips for search; old rows lack `detail` until refreshed or re-added.
- `unverified` until GMCP-T1: `structured_output` after MCP calls; `type: http` + `headers` under `--strict-mcp-config`; comma form of `--allowedTools`; no Origin; JSON replies; resume with a new `mcp.json`; how a large tool result reaches the model; `num_turns` within 8; latency within 120 s; `iss` format.
- Once built: ARCHITECTURE "the bridge never gives Claude tools" and the ADR-0003/0004/0006 headers get "amended by 0017".
