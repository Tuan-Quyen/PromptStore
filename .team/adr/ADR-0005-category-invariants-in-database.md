# ADR 0005 — Category invariants enforced in Postgres

Status: accepted · Date: 2026-12-02 · Item: prompt-store

> Owner: **team-architect**. File: `.team/adr/ADR-0005-category-invariants-in-database.md`. Data model: `.team/ARCHITECTURE.md` § Data.

## Context
- User decisions 2026-12-02: Q1 deleting a category moves its prompts to "Other", "Other" cannot be deleted (PROM-AC22, AC22a "a delete attempt via API is refused"); Q3 the app creates the 6 defaults at login, idempotent under repeated and concurrent logins (PROM-AC19).
- Assumption in requirements: "Other" is also not renamable.
- Duplicate names are rejected case-insensitively after trim (PROM-AC20, E10).

## Decision
- `categories.is_system boolean` marks "Other"; a partial unique index allows one system row per user; a unique index on `(user_id, lower(btrim(name)))` blocks duplicates.
- A `BEFORE UPDATE OR DELETE` trigger raises on the system row (no delete, no rename).
- A `BEFORE DELETE` trigger on a non-system category moves its prompts to the user's "Other" in the same transaction.
- RPC `ensure_default_categories()` (`security invoker`, uses `auth.uid()`) inserts the 6 defaults only when the user has no category, with `on conflict do nothing`; the frontend calls it once after the admin gate passes. The unique indexes make concurrent calls safe.

## Alternatives
| Option | Why not |
|---|---|
| App-level checks only | AC22a requires the API delete to be refused; a second tab or direct API call could lose prompts |
| `ON DELETE SET NULL` then app moves prompts | Two requests, not atomic; prompts end in "no category" on failure |
| DB trigger on `auth.users` insert for seeding | User chose app-at-login (Q3); admin user is created in the Dashboard before the migration may exist |

## Consequences
- Good: invariants hold whatever client calls PostgREST; frontend only maps the raised error code to a message.
- Bad: business rules live in SQL — dba owns the migration and its tests (live RLS test also covers the triggers).
- The protect trigger must not block `on delete cascade` from `auth.users` (deleting the admin in the Dashboard): it only raises when `auth.uid()` is not null (`unverified` that cascades run with a null `auth.uid()`; dba confirms).
- The system row is identified by `is_system`, never by name, so the label "Other" could be localised later without schema change.
