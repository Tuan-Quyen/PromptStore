-- 0005_library_argument_hint.sql — library_items.argument_hint, a bounded nullable text (GLEAN-AC6).
-- Story GLEAN (.team/stories/GLEAN.json), user decision 2026-12-10 "Làm M1+M2+Unicode".
--
-- EXPAND ONLY: one nullable column, no default, no backfill (contract.out: a re-drop or re-import fills it).
-- Existing rows are not touched: the column reads null for them. sync_library is unchanged and never
-- writes the column (its upsert's `do update set` lists other columns only), so a Sync keeps a stored hint.
-- Bound 200 = shared/library.ts:LIBRARY_MAX_ARGUMENT_HINT; char_length counts characters, not bytes.
-- Cleaning (control and invisible Unicode) is the app's job (shared/libraryFiles.ts), as for description.
--
-- APPLIED on the hosted project on 2026-12-10, at the user's instruction ("Chạy thẳng DB thật"), through the
-- Supabase connector's apply_migration under the name `library_argument_hint` (remote version 20261210063214).
-- Do not apply it again. Never `supabase db push`: the remote history uses timestamp versions that do not
-- match 0001..0005 (see 0004's header).
-- One transaction either way: an error leaves nothing changed.
-- Release order: apply BEFORE the build that writes argument_hint (GLEAN-T4): that build's inserts name
-- the column and fail without it. Builds before T4 never name it and keep working after 0005.
--
-- Target: Supabase Postgres >= 15, 0002_library_catalog.sql applied.
--
-- Locks and duration (real size [assumed]: one user, <= a few thousand library_items rows):
--   1. alter table add column + check: ACCESS EXCLUSIVE on library_items until commit. Nullable, no
--      default = catalog-only change, no table rewrite; the new check is validated by one scan over rows
--      that are all null (ms at this size). Blocks every read and write of library_items for those ms.
--      lock_timeout 5 s: if a long transaction holds the table, the migration fails fast instead of
--      queueing every Library read behind it; just run it again.
--
-- Rollback: supabase/rollback/0005_library_argument_hint.down.sql (drops the column; stored hints are lost,
-- a re-drop or re-import fills them again).
--
-- Tests: supabase/tests/library_argument_hint.sql (local/throwaway DB only).

set local lock_timeout = '5s';

alter table public.library_items
  add column argument_hint text null
    constraint library_items_argument_hint_check
      check (argument_hint is null or char_length(argument_hint) <= 200);
