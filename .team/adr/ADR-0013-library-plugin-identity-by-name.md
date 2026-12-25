# ADR 0013 — Library plugin identity by name; Sync prunes superseded twins

Status: superseded by story LMAN / ADR-0015 (2026-12-09; the code was removed, never shipped) · was: accepted (user 2026-12-09 "Duyệt, Q1 hiểu đúng") · Date: 2026-12-09 · Story: LFOLD

> Owner: **team-architect**. File: `.team/adr/ADR-0013-library-plugin-identity-by-name.md`. Amends ADR-0006 (scan picks among in-use copies only) and ADR-0007 (`library_items.marketplace` no longer defines plugin identity; `sync_library` may delete). Detail: `.team/archive/library-folder-picker/system-design/library-folder-picker.md`.

## Context
- User 2026-12-09, verbatim: "Q1: ko scan marketplace, chỉ scan plugin đang dùng và đã bật cài cho project và user scope(mặc định sẽ có user scope)"; "Q2: B: Sync tự xoá (Recommended)".
- Today one plugin name under 2+ marketplaces gives 2–3 rows (`scan.ts:pickPlugins`); the winner is picked before the in-use check, so a disabled newer copy hides an enabled one (`scan.ts:scanLibrary`, G8).
- DB identity is `(user_id, marketplace, plugin, type, name)` (`0002_library_catalog.sql:library_items_identity_key`); `sync_library` never deletes, so a flipped key leaves a "Not found" twin.
- The new build must work before the user applies any migration by hand (LFOLD-AC25).

## Decision
- In use: installed and synced copies need `enabledPlugins` true (user or own project scope) and no blocklist entry; an extra-folder copy needs no flag and is hidden only when a same-name INSTALLED copy exists and none is on; a synced copy never hides it (user Q5 B; Q6 revised 2026-12-09).
- Scan: filter every copy by in use first, group by plugin name, newest copy wins (LIB-E19). Stored `marketplace` = the best-ranked copy that has one, else `''`; the unique key and the column stay.
- Migration 0004 replaces `sync_library` (same signature): on a complete scan it deletes "Not found" plugin families whose name the scan holds under another marketplace, never under a kept scope.

## Alternatives
| Option | Why not |
|---|---|
| Store `marketplace = ''` for every plugin | Every stored plugin flips key on the first Sync: the list doubles with twins until 0004 is applied |
| Drop marketplace from the unique key | Table migration the new build depends on (breaks AC25); keep scopes use the column |
| `sync_library_v2` beside the old RPC | Client must detect which exists; `create or replace` needs no client change |
| Keep one row per marketplace | Not the user's Q1 answer |

## Consequences
- Good: one row per plugin name; refs (no marketplace) unaffected; no table change; old and new builds work with either function.
- Bad: `marketplace` now means "anchor copy", not identity; a row's key still flips when the newest copy moves marketplace (then pruned).
- Bad: Sync can delete catalog rows; limited to missing, cross-key, same-name, unkept rows on a complete scan. Prompt refs survive (no FK).
- `unverified`: SQL test harness for 0004 (dba picks); live AC24 after the user applies 0004.

## Decision log
- 2026-12-09 · Proposed · user Q1, Q2 B
- 2026-12-09 · Accepted; synced need the flag, extra copy follows a same-name flag copy · user Q5 B, Q6 B; LSYN "listed unless off" retired
- 2026-12-09 · Only installed copies can hide an extra-folder copy; F9 transient twin on a skipped source accepted · user "chỉ bản installed tắt mới ẩn"; dba F9
