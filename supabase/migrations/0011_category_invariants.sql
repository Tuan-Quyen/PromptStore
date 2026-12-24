-- 0011_category_invariants.sql — category names stored trimmed; the system "Other" always exists (story LEFT, I7, I11).
--
-- I7: 0001 keeps names as sent, so a direct API write can store outer whitespace. A BEFORE trigger now trims.
--   - Whitespace = the 25 characters JavaScript's trim() removes, as in the app (categories/schema.ts) and 0008. Not
--     removed, as in trim(): U+200B, U+0085. Inner whitespace is kept.
--   - A trigger, not a CHECK: a check runs before the unique index, so an untrimmed duplicate would fail with 23514
--     instead of the 23505 the app maps to "Category already exists". Blank names still fail 0001's length check (23514).
--   - Its name sorts before categories_protect_system, so "Other " sent for the system row is not seen as a rename.
-- I11: ensure_default_categories() did nothing for a user with any category. It now also makes sure of the system
--   "Other": an ordinary category named "Other" in any case becomes it (same id, prompts stay in it; from then on it
--   cannot be renamed or deleted), else the row is added. The five other defaults still come only to a user with no
--   category, so deleted ones do not return.
--   - protect_system_category() lets the function owner promote a row, as it already did for INSERT (0001, I5).
--     anon and authenticated are refused as before.
--
-- OLD ROWS: trimmed here; no category or prompt is deleted, ids do not change. A name already taken by then gets the
-- next free number: "Design" stays, "Design<tab>" becomes "Design (2)" (cut to fit 40 characters). A name of only
-- whitespace becomes "Untitled". Read-only listing of the rows that will change: docs/runbook.md, Migration 0011.
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004..0008) or the SQL editor. Never supabase db push: the remote history uses timestamp
-- versions that do not match 0001..0011 (ADR-0009). One transaction either way: an error leaves nothing changed.
-- Release order: needs 0001 only; independent of 0009, 0010 and of any build.
--
-- Locks and duration: SHARE ROW EXCLUSIVE on categories until commit (writes to categories wait, reads and prompt
-- saves do not); one scan, plus one update per untrimmed row. Milliseconds at the expected size (tens of rows per
-- user; not counted on hosted). lock_timeout 5 s: behind a long write transaction it fails; rerun.
--
-- Rollback: supabase/rollback/0011_category_invariants.down.sql.
--
-- Tests: supabase/tests/category_invariants.sql (local/throwaway DB only).

set local lock_timeout = '5s';

create function public.normalize_category_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := btrim(new.name, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF');
  return new;
end;
$$;

create trigger categories_normalize_name
  before insert or update on public.categories
  for each row execute function public.normalize_category_name();

-- Old rows. The trigger above already holds the lock, so no untrimmed row can come in meanwhile. The test file has a
-- copy of this block.
do $clean$
declare
  r record;
  base text;
  candidate text;
  n integer;
begin
  for r in
    select c.id, c.user_id, t.name
      from public.categories c,
           btrim(c.name, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') t (name)
     where c.name <> t.name
     order by c.is_system desc, c.created_at, c.id
  loop
    base := coalesce(nullif(r.name, ''), 'Untitled');
    candidate := base;
    n := 1;
    while exists (
      select 1 from public.categories c
       where c.user_id = r.user_id and c.id <> r.id and lower(btrim(c.name)) = lower(candidate)
    ) loop
      n := n + 1;
      candidate := left(base, 40 - length(' (' || n || ')')) || ' (' || n || ')';
    end loop;
    update public.categories set name = candidate where id = r.id;
  end loop;
end;
$clean$;

-- 0001's body; only the is_system condition of UPDATE changed.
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
    elsif (new.is_system is distinct from old.is_system
           and not (new.is_system and current_user not in ('anon', 'authenticated')))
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

-- Concurrent calls: `on conflict do nothing` waits for the other call's row, then the loop sees that row. A row
-- "Other" that a client adds in between is promoted on the next turn. Each statement reads fresh data (READ COMMITTED);
-- a stricter isolation level gives 40001, never an endless loop.
-- SECURITY DEFINER bypasses RLS: every statement is limited to user_id = auth.uid(). Grants of 0001 stay.
create or replace function public.ensure_default_categories()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid constant uuid := auth.uid();
begin
  if uid is null then
    return;
  end if;

  insert into public.categories (user_id, name, is_system)
  select uid, d.name, d.is_system
    from (values
      ('Engineer', false),
      ('Research', false),
      ('Marketing', false),
      ('Video', false),
      ('Writing', false),
      ('Other', true)
    ) as d (name, is_system)
   where not exists (select 1 from public.categories c where c.user_id = uid)
  on conflict do nothing;

  while not exists (select 1 from public.categories c where c.user_id = uid and c.is_system) loop
    update public.categories
       set name = 'Other', is_system = true
     where user_id = uid
       and lower(btrim(name)) = 'other';
    if not found then
      insert into public.categories (user_id, name, is_system) values (uid, 'Other', true)
      on conflict do nothing;
    end if;
  end loop;
end;
$$;
