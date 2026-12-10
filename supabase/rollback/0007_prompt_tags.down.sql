-- 0007_prompt_tags.down.sql — rollback of 0007: restores the 0006 body of prompts_set_updated_at, drops
-- prompts.tags (with prompts_tags_check) and public.prompt_tags_valid.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: roll the app back to a build before UIMF-T8 FIRST; T8+ builds select `tags` and fail (42703) without it.
-- Data: every tag is lost; prompts themselves are untouched. Re-applying 0007 starts every prompt at '{}'.
-- Locks: ACCESS EXCLUSIVE on prompts until commit; catalog-only drop (no rewrite), ms.

set local lock_timeout = '5s';

create or replace function public.prompts_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['is_favorite', 'category_id', 'source_session_id', 'updated_at', 'search_text'];
begin
  if (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Drops prompts_tags_check with the column.
alter table public.prompts drop column if exists tags;

-- Only after the check that calls it is gone.
drop function if exists public.prompt_tags_valid(text[]);
