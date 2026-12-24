-- 0009_authenticated_grants.sql — explicit table grants to authenticated on categories, prompts and
-- generator_sessions (story DBTAG, I10).
--
-- WHY: 0001 creates the three tables without a grant and relies on Supabase's old default privileges. New projects
-- (since 2026-05-30) no longer grant these four by default, so every read and write of the app fails there with 42501:
-- https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically
-- The later tables have their own grants already (library_items in 0002, dictionary_* in 0008) and are not touched here.
--   - Granted: select, insert, update, delete, all four used on all three tables (src/features/categories/api.ts,
--     prompts/api.ts, generator/api.ts). Not granted: truncate, references, trigger, maintain.
--   - RLS unchanged: the owner policies of 0001 still decide the rows. anon gets nothing and loses nothing;
--     default privileges are not changed.
--
-- Hosted effect: expected none, as authenticated should hold these already through the old defaults. Not checked on
-- hosted. Before the down file, run the read-only query in its header: it shows whether the down would revoke them.
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004..0008) or the SQL editor. Never supabase db push: the remote history uses timestamp
-- versions that do not match 0001..0009 (ADR-0009). One transaction either way: an error leaves nothing changed.
-- Release order: after 0001; no build depends on it on a project that has the old defaults. A project without them
-- needs it before the first sign-in.
--
-- Locks and duration: catalog rows only (pg_class.relacl), no table scan or rewrite, milliseconds at any size. Reads
-- and writes of the tables are not blocked.
--
-- Rollback: supabase/rollback/0009_authenticated_grants.down.sql.
--
-- Tests: supabase/tests/authenticated_grants.sql (local/throwaway DB only).

set local lock_timeout = '5s';

grant select, insert, update, delete on public.categories, public.prompts, public.generator_sessions to authenticated;
