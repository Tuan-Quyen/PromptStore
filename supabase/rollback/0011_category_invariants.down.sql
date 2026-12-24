-- 0011_category_invariants.down.sql — rollback of 0011: drops the name trigger and restores the 0001 bodies of
-- protect_system_category() and ensure_default_categories().
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Order: any time; no build depends on 0011. Data: untouched. Names already trimmed or numbered keep their new form
-- and an "Other" already added or promoted stays; the app works with both.
-- Hosted effect: a direct API write can store outer whitespace again, and "Other" can be missing again.
-- Locks: ACCESS EXCLUSIVE on categories until commit; catalog only, ms.
-- Bodies below = supabase/migrations/0001_init.sql, verbatim except `or replace`.

set local lock_timeout = '5s';

drop trigger if exists categories_normalize_name on public.categories;
drop function if exists public.normalize_category_name();

create or replace function public.protect_system_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.is_system and current_user in ('anon', 'authenticated') then
        raise exception 'system_category_protected'
          using errcode = 'P0001', hint = 'Only ensure_default_categories() creates the system category.';
      end if;
    elsif tg_op = 'DELETE' then
      if old.is_system then
        raise exception 'system_category_protected'
          using errcode = 'P0001', hint = 'The system category "Other" cannot be deleted.';
      end if;
    elsif new.is_system is distinct from old.is_system
       or (old.is_system and new.name is distinct from old.name) then
      raise exception 'system_category_protected'
        using errcode = 'P0001', hint = 'The system category "Other" cannot be renamed or changed.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.ensure_default_categories()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.categories (user_id, name, is_system)
  select (select auth.uid()), d.name, d.is_system
    from (values
      ('Engineer', false),
      ('Research', false),
      ('Marketing', false),
      ('Video', false),
      ('Writing', false),
      ('Other', true)
    ) as d (name, is_system)
   where (select auth.uid()) is not null
     and not exists (
       select 1 from public.categories c where c.user_id = (select auth.uid())
     )
  on conflict do nothing;
$$;
