# ADR 0014 — Library rows of unchosen projects are removed by Sync through client-built identity lists

Status: superseded by story LMAN / ADR-0015 (2026-12-09; LPROJ dropped, never built) · was: proposed · Date: 2026-12-09 · Story: LPROJ

> Owner: **team-architect**. Detail: `.team/archive/library-project-scope/system-design/library-project-scope.md` § Contracts, § Data and migrations.

## Context
- User Q3 B: Sync deletes rows of projects no longer chosen; vanished items of chosen projects stay "Not found" (LPROJ-AC21–AC23a).
- Out of scope vs gone needs the chosen-project set; project paths compare case- and slash-insensitively (LIB-E21), a rule that lives in TypeScript.
- Nothing may be deleted on a partial or failed scan (AC22c); upsert, mark and delete must be one transaction (LIB-E14).
- The new build must still sync before the migration is applied (AC22e); the LFOLD build must keep working after it.

## Decision
- The client computes `scope = { remove, protect }` (lists of row identities) from the stored rows and the scan's folder list.
- A new overload `sync_library(items, mark_missing, keep, scope)` deletes `remove` rows only on a complete scan, never a row in `items` or covered by `keep`/`protect`. The 3-arg function stays.
- The client falls back to the 3-arg call on `PGRST202`.

## Alternatives
| Option | Why not |
|---|---|
| Send chosen paths, match them in SQL | Path normalisation duplicated in plpgsql |
| Client `delete` after the RPC | Not atomic; deletes before the migration (breaks AC22e) |
| New `keep` kind, same signature | 0004 rejects unknown kinds; the fallback cannot tell an old DB from a bad request |

## Consequences
- SQL stays identity-only; the removal rule (including Q4's plugin families) is one TS function with table tests.
- The DB trusts the client's list; RLS limits it to the caller's own rows, which the caller may already delete.
- Two `sync_library` signatures to maintain until the 3-arg one is dropped in a later migration.
- PostgREST overload resolution by argument names is `unverified` until qa runs both builds against the live DB.
