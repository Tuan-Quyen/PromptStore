# ADR 0008 — Template variable metadata in prompts.variables jsonb; defaults stay in the text

Status: accepted (built; migration 0003 and `prompts/template/` checked against the decisions, 2026-12-09) · Date: 2026-12-02 · Item: prompts-template-editor

> Owner: **team-architect**. File: `.team/adr/ADR-0008-template-variable-metadata.md`. Detail: `.team/archive/prompts-template-editor/system-design/prompts-template-editor.md` § Contracts, § Data and migrations.

## Context
- User decision 2026-12-02: a Hint and an Example per template variable, stored per variable in a new `variables jsonb` column of `prompts` (needs a Supabase migration the user applies by hand).
- Defaults already live in Content as `{{name|default}}` and `template.ts:renderTemplate` reads them there.
- Variable names are user text (`[A-Za-z_][A-Za-z0-9_]*`), so `__proto__` and `constructor` are valid names.
- Names come and go as Content is typed; metadata must survive a transient rename until Save (PTE-E1).

## Decision
- Migration `0003_prompt_variables.sql` adds `prompts.variables jsonb not null default '{}'` with an object-type check only; shape `{ "<name>": { "hint", "example" } }` is owned by the app (`prompts/template/variableMeta.ts`).
- Defaults stay inline in Content; the editor rewrites occurrences with `template.ts:setDefault`.
- The app reads the column tolerantly, keeps it as an entry array in form state, and prunes names absent from Content on every save.

## Alternatives
| Option | Why not |
|---|---|
| Defaults also in `variables` | Two sources of truth with Content; quick-use and render would need both |
| Table `prompt_variables` | Two writes per save without a client transaction; diffing on rename; jsonb matches `refs` (ADR-0007) |
| DB function validating the inner shape | BA scoped the DB check to "object"; one writer (the editor); can be added later without a data change |

## Consequences
- Good: additive migration (old build unaffected, no backfill); one write per save; quick-use reads hints from the list row.
- Bad: inner shape not enforced by the DB, so every read must tolerate bad entries (PTE-E9); the new build fails to load prompts until 0003 is applied.
- Stale keys can sit in the row until the next save of that prompt.

## Decision log
- 2026-12-09 · Accepted: 0003 adds `variables` with object check only; defaults inline via `setDefault`; tolerant read (`readVariableMeta`); entry array in form state; save prunes absent names (`toStoredVariables`) · matches `supabase/migrations/0003_prompt_variables.sql`, `prompts/template/variableMeta.ts`, `editorModel.ts`
- 2026-12-09 · Drift: applying 0003 moved from "by hand" to MCP `apply_migration` or SQL editor after user OK; the 0003 header still lists `supabase db push` as an option · ADR-0009; ARCHITECTURE § Data; `0003_prompt_variables.sql` header
- 2026-12-09 · Drift: not in the decision text: a change of `variables` alone bumps `updated_at` (trigger `prompts_set_updated_at` ignores only `is_favorite`, `category_id`, `updated_at`, `search_text`) · `0001_init.sql:prompts_set_updated_at`
