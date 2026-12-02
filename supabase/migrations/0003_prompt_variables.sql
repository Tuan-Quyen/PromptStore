-- 0003_prompt_variables.sql — Per-variable Hint and Example metadata for templates (PTE-AC18, AC24, E12, E14).
-- Design: .team/system-design/prompts-template-editor.md § Data and migrations, § Contracts (DB column), ADR-0008.
--
-- ADDITIVE (expand only): adds public.prompts.variables jsonb not null default '{}' with an object-type check.
-- No data is changed or removed; no backfill (existing rows read the default '{}'). The inner shape
-- { "<name>": { "hint", "example" } } is owned by the app (src/features/prompts/template/variableMeta.ts),
-- not checked here (ADR-0008). Defaults stay inline in Content as {{name|default}}.
--
-- Apply only after a separate, explicit user OK. No agent applies this file. Apply it the same way 0001 and
-- 0002 went in: Supabase SQL editor (paste the whole file, Run) or `supabase db push`. One statement, so it
-- is atomic either way. Release order: apply 0003 BEFORE starting the new build (the new build selects
-- `variables`; without the column every prompts list/get fails with 42703). The old build never names the
-- column, so applying 0003 early is safe.
--
-- Target: Supabase Postgres >= 15, 0001_init.sql applied (needs only public.prompts). Applied after 0002 in
-- file order; it does not depend on 0002 objects.
--
-- Locks and duration (real size [assumed]: one user, <= hundreds of prompts):
--   1. alter table prompts add column ... default '{}' check (...): ACCESS EXCLUSIVE on prompts until commit.
--      The constant default is metadata-only (PG >= 11, no table rewrite); the new CHECK scans every row
--      once: ms at this size. Readers and writers of prompts wait for that time; the statement itself
--      waits behind any open transaction on prompts (none expected; the app holds none open).
--   Triggers: prompts_set_updated_at (0001) bumps updated_at when `variables` changes (it ignores only
--   is_favorite, category_id): a Hint edit is an edit. search_text is unchanged (hints are not searchable).
--   RLS: the existing owner-only policies on prompts cover the new column; no policy change.
--
-- Rollback (manual, SQL editor). Loses every stored Hint/Example; Content and its defaults are untouched.
-- Stop the new build first (it selects `variables`). If 0003 went in via `supabase db push`, also delete
-- its schema_migrations row.
--   alter table public.prompts drop column if exists variables;
--   -- only after `supabase db push`:
--   -- delete from supabase_migrations.schema_migrations where version = '0003';
--
-- Verification status: up -> down -> up NOT run (no scratch Postgres: no supabase CLI/psql, Docker daemon
-- off). Post-apply checks: `npm run test:live` (tests 'schema: migration 0003 applied' and
-- 'prompts.variables: ...' in supabase/tests/rls.live.test.ts).

alter table public.prompts
  add column variables jsonb not null default '{}'::jsonb
    constraint prompts_variables_check check (jsonb_typeof(variables) = 'object');
