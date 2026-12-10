-- 0007_prompt_tags.sql — prompts.tags: free-form, per-prompt organising tags (story UIMF, AC2).
-- Design: .team/system-design/ui-motion-material-facets.md § Contracts (DB column), § Data and migrations;
-- ADR-0021. User decision 2026-12-10 "Duyệt, AND (Recommended)": <= 10 tags, lowercase, 1-32 chars.
--
-- EXPAND ONLY: one new column with a constant default, no backfill (existing rows read '{}').
--   - public.prompt_tags_valid(text[]) is the DB backstop of src/features/prompts/tags.ts (normalizeTag,
--     TAGS_MAX, TAG_MAX_LENGTH). True iff: 1-dim (or empty), <= 10 elements, no null, each 1-32 chars,
--     lowercase (= lower(el)), NFC (= normalize(el, NFC)), no comma / control char / edge or double space
--     (only single ASCII spaces inside), no duplicates. Pattern of library_refs_valid (0002): immutable,
--     empty search_path. Violation = 23514 on prompts_tags_check (PostgREST 400).
--   - RLS unchanged: the owner policies on prompts cover every column, so tags are per owner by construction.
--   - prompts_set_updated_at: `tags` joins the ignored columns (organising, like is_favorite / category_id),
--     so a tags-only update keeps updated_at. Body otherwise identical to 0006 (hosted body = 0006's).
--   - No index: chips filter client-side. Add GIN (tags) only with a server-side tag filter.
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004..0006). Never `supabase db push`: the remote history uses timestamp versions
-- that do not match 0001..0007 (see 0004's header). One transaction either way: an error leaves nothing changed.
-- Before applying, read-only on hosted: `select lower('ĐỖ Ê') = 'đỗ ê', normalize(U&'go\031B\0303', NFC) = 'gỡ';`
-- must return true, true (DB lower()/normalize() agree with JS toLowerCase/normalize('NFC') for Vietnamese).
-- Release order: apply BEFORE the build that selects `tags` (UIMF-T8 data layer); that build's list/get name
-- the column and fail with 42703 without it. Builds before T8 never name it and keep working after 0007.
--
-- Target: Supabase Postgres >= 13 (normalize), UTF8 database. Hosted is 17, at 0006 (read-only check
-- 2026-12-10: list_migrations ends at 0006_prompt_source_session; prompts has no tags column, 28 rows).
--
-- Locks and duration (real size, hosted 2026-12-10: 28 prompts, one user):
--   1. create function: pg_proc row only, no table lock.
--   2. prompts add column text[] not null default '{}' + check: ACCESS EXCLUSIVE on prompts. Constant default
--      = catalog-only (no rewrite); the new CHECK makes Postgres scan the table once to validate (28 rows, ms).
--      Blocks every prompt read and write for those ms (List, editor, Generator save).
--   3. create or replace function prompts_set_updated_at: pg_proc row only, no table lock.
--   The lock from 2 is held until commit (whole file: well under 1 s). lock_timeout 5 s: if a long
--   transaction holds prompts, the migration fails fast instead of queueing every read behind it; rerun.
--
-- Rollback: supabase/rollback/0007_prompt_tags.down.sql (restores the 0006 trigger body, drops the column
-- with its check, drops the function; every stored tag is lost).
--
-- Tests: supabase/tests/prompt_tags.sql (local/throwaway DB only); after apply, `npm run test:live`
-- ('schema: migration 0007 applied' and the prompts.tags case in supabase/tests/rls.live.test.ts).

set local lock_timeout = '5s';

-- 1. Shape check for prompts.tags.
create function public.prompt_tags_valid(t text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and (array_ndims(t) is null or array_ndims(t) = 1)
     and cardinality(t) <= 10
     and not exists (
       select 1
         from unnest(t) as u (el)
        where el is null
           or char_length(el) not between 1 and 32
           or el <> lower(el)
           or el <> normalize(el, NFC)
           or el !~ '^[^,[:space:][:cntrl:]]+( [^,[:space:][:cntrl:]]+)*$'
     )
     and (select count(distinct el) from unnest(t) as u (el)) = cardinality(t)
$$;

-- 2. The column; existing rows read '{}' (catalog-only default), the check validates them in one scan.
alter table public.prompts
  add column tags text[] not null default '{}'
    constraint prompts_tags_check check (public.prompt_tags_valid(tags));

-- 3. updated_at for prompts: organising (is_favorite, category_id, tags) and linking (source_session_id) keep
-- the old value; any other changed column bumps it (spec-8). search_text is generated after BEFORE triggers.
create or replace function public.prompts_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['is_favorite', 'category_id', 'source_session_id', 'tags', 'updated_at', 'search_text'];
begin
  if (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;
