# ADR 0007 — Fresh-start schema, Library table and prompt refs as jsonb

Status: accepted (built and shipped, checked against `supabase/migrations/0002_library_catalog.sql`, 2026-12-09) · Date: 2026-12-02 · Item: library-catalog

> Owner: **team-architect**. File: `.team/adr/ADR-0007-fresh-schema-and-prompt-refs.md`. Detail: `.team/archive/library-catalog/system-design/library-catalog.md` § Contracts, § Data and migrations.

## Context
- User decisions 2026-12-02: kinds skill/plugin/mcp/set and zip export removed ("Gỡ hết"); all existing prompts and Generator sessions deleted, no migration or backup ("xóa hoàn toàn"); categories kept (ba [A]).
- Wiping the live Supabase DB needs a separate explicit user OK at release.
- A prompt must save its text and its Library refs together (LIB-AC16) and keep refs to removed items (AC28).
- Live state of `0001_init.sql` is `unverified` (its header says never applied; ISSUES I1 open); editing it in place would not reach a DB where it was applied. The release gate checks `schema_migrations` first.

## Decision
- One new migration `0002_library_catalog.sql`: delete all `prompts` and `generator_sessions` rows, fix `kind`/`output_type` to `prompt`, drop `prompts.files`, add `prompts.refs jsonb` (array of `{type, plugin, name}`), `generator_sessions.library_items jsonb`, table `library_items` (unique `user_id, type, marketplace, plugin, name`, RLS) and RPC `sync_library`.
- The user applies it to the live project by hand after an explicit OK; agents verify it only on a scratch DB.

## Alternatives
| Option | Why not |
|---|---|
| In-place data migration (convert old rows) | User chose a fresh start; extra code for data nobody keeps |
| Rewrite `0001` and recreate the project | Loses categories and auth setup; a live DB may already hold 0001 |
| Expand/contract over two releases | One user, local app, data wiped anyway; stop app → apply → new build is enough |
| Join table `prompt_refs` with FK to `library_items` | Two writes per save, no client transaction; FK would delete or block refs of removed items (AC28) |

## Consequences
- Good: one body per prompt everywhere; DB rejects retired kinds (AC26); refs survive Library removal; Builder copies refs by value.
- Bad: refs have no DB integrity; missing status is computed in the browser from the Library list, so it is `unknown` (no warning) until that list loads.
- Irreversible data loss on apply; rollback restores the schema, never the rows.

## Decision log
- 2026-12-09 · Accepted: 0002 truncates both tables, fixes `kind` / `output_type` to `prompt`, drops `prompts.files`, adds `prompts.refs`, `generator_sessions.library_items`, `library_items` with RLS, RPC `sync_library`; app sends no kind/files · matches the migration and `src/features/prompts/editorModel.ts`
- 2026-12-09 · Drift: unique key column order is `(user_id, marketplace, plugin, type, name)` (same set; serves plugin-family delete); `generator_sessions.library_items` entries also carry `description` (≤ 10) · `0002_library_catalog.sql`
- 2026-12-09 · Drift: "Builder copies refs by value" is moot, Builder removed (ADR-0008); scratch-DB up/down/up was never run (migration header) · `0002_library_catalog.sql` header
- 2026-12-09 · Drift: applying moved from "by hand" to MCP `apply_migration` or SQL editor after user OK, never `supabase db push` · ADR-0009; remote state per ARCHITECTURE § Data, `unverified` here
