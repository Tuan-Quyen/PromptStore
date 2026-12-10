-- 0005_library_argument_hint.down.sql — rollback of 0005: drops public.library_items.argument_hint.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: roll the app back to a build before GLEAN-T4 FIRST; T4+ builds name the column and fail without it.
-- Data: every stored argument_hint is lost; a re-drop or re-import fills it again after 0005 is re-applied.
-- Locks: ACCESS EXCLUSIVE on library_items until commit; drop column is catalog-only (no rewrite), ms.
-- The column's check constraint goes with the column.

set local lock_timeout = '5s';

alter table public.library_items drop column if exists argument_hint;
