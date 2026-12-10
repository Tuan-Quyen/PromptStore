-- 0006_prompt_source_session.down.sql — rollback of 0006: drops prompts.source_session_id (with its FK and
-- unique index), generator_sessions_id_user_id_key, and restores the 0001 body of prompts_set_updated_at.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: roll the app back to a build before GLINK-T2 FIRST; T2+ builds name the column and fail without it.
-- Data: every session -> prompt link is lost; prompts and sessions themselves are untouched. Re-applying 0006
-- does not restore links (no backfill): the next Save from an old session creates a new prompt.
-- Locks: ACCESS EXCLUSIVE on prompts, then generator_sessions, until commit; catalog-only drops (no rewrite), ms.

set local lock_timeout = '5s';

create or replace function public.prompts_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['is_favorite', 'category_id', 'updated_at', 'search_text'];
begin
  if (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Drops prompts_source_session_fkey and prompts_source_session_id_key with the column.
alter table public.prompts drop column if exists source_session_id;

-- Only after the FK that depends on it is gone.
alter table public.generator_sessions drop constraint if exists generator_sessions_id_user_id_key;
