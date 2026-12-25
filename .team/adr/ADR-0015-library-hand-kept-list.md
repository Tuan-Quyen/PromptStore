# ADR 0015 — Library is a hand-kept list with a one-shot user-scope import; no sync

Status: Superseded by ADR-0022 (2026-12-19) · Date: 2026-12-09 · Story: LMAN

> Owner: **team-architect**. Detail: `.team/archive/library-manual-list/system-design/library-manual-list.md`.

## Context
- The Library mirrored `~/.claude` through Sync (`sync_library`, `missing`, keep scopes, 0004 prune, marketplace/enabled/project rules, extra folders). The user found it confusing and not useful.
- User decision 2026-12-09 "chốt B, tự thêm + nút nhập": the list is the admin's own; import copies ticked USER-scope items once; no sync state.
- Prompts reference items by type + plugin + name only (`shared/library.ts:refKey`); nothing needs a live link to the machine.

## Decision
- `library_items` is written directly by the browser under the existing RLS. No RPC, no migration; new rows use `marketplace = ''`, no `plugin` rows.
- Items enter by Add item (choose Plugin / Skill / MCP, drop files or paste a public GitHub URL; name and description read from the files in the browser with parsers shared with the bridge; no form, no Edit) or by Import. Amended 2026-12-09, user "Bỏ hẳn form".
- Add writes with one upsert on the identity that updates the description of existing items (re-drop = refresh); Import inserts with on-conflict-do-nothing (never updates).
- MCP via Add = name + transport from the `.mcp.json`, description null; nothing is run (user "Duyệt, MCP chỉ lấy tên"; ADR-0016 rejected). A GitHub URL lists every plugin in the repo. Add item has no bridge part and is the same on both builds.
- `GET /api/library/scan` (ADR-0006) stays read-only and reads user scope only, returning name, plugin, description, transport.
- Supersedes for the Library: the Sync parts of ADR-0007 (`sync_library`, `missing`), ADR-0012, ADR-0013, ADR-0014. `sync_library`, `missing`, `last_seen_at`, `details` stay in the DB unused until a later cleanup migration.

## Alternatives
| Option | Why not |
|---|---|
| Keep Sync, user scope only | Still a sync state, "Not found" and prune rules the user rejected |
| Import through `sync_library(mark_missing = false)` | Keeps a large RPC and keep scopes for what one insert does |
| Drop dead columns/function now | Extra destructive migration in the same release; no user gain |
| Hand-typed add/edit form (built first) | User tried it: typing names is the work the files already hold; removed |
| Parse dropped files on the bridge | Hosted build would lose Add item; a second copy of file handling |

## Consequences
- Much less code (scanner ~1035 → ≤400 lines; enabled/dedupe/picker/settings removed); nothing changes the list behind the user's back.
- The list goes stale silently; a description is refreshed by dropping the file again; renamed or removed tools are deleted by hand. 500 cap is enforced in the client only.
- Third-party text (GitHub, dropped files) enters descriptions: bounded to `LIBRARY_NAME` names and ≤ 500 plain-text descriptions; the hosted CSP gains the GitHub hosts.
- 0004 stays applied but unreachable; dead schema remains until cleanup.
