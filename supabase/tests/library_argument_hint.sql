-- library_argument_hint.sql — SQL tests of library_items.argument_hint (GLEAN-AC6; migration 0005).
-- Bound 200 = shared/library.ts:LIBRARY_MAX_ARGUMENT_HINT.
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 with 0001..0005 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with `FAIL`) and aborts the run; success ends with
-- the notice `library_argument_hint: all checks passed`.
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the role `authenticated`, and a superuser/table owner session (fixtures bypass RLS).
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/library_argument_hint.sql
-- Expected before 0005 is applied: FAIL at the first check (column absent).
-- "Existing rows unchanged" across the migration itself: compare
--   select count(*), md5(string_agg((id, user_id, type, marketplace, plugin, name, description, transport,
--     details, missing, last_seen_at, created_at, updated_at)::text, ',' order by id)) from public.library_items;
-- before and after 0005 (same result expected), during the local up -> down -> up run
-- (psql -1 -f for the migration and rollback files, so their `set local` applies). Here: a row written
-- without the column reads null, and sync_library (which does not know the column) never changes it.

begin;

create function pg_temp.check(ok boolean, label text) returns void
language plpgsql as $$
begin
  if ok is not true then
    raise exception 'FAIL %', label;
  end if;
  raise notice 'ok - %', label;
end;
$$;

-- Insert one row as the table owner; returns the SQLSTATE ('00000' on success).
create function pg_temp.try_insert(hint text) returns text
language plpgsql as $$
begin
  insert into public.library_items (user_id, type, marketplace, plugin, name, argument_hint)
  values ('00000000-0000-4000-8000-00000000000a', 'skill', '', '', 'h' || md5(random()::text), hint);
  return '00000';
exception when others then
  return sqlstate;
end;
$$;

do $$ begin raise notice 'test: library_items.argument_hint is null or a bounded plain text; existing rows unchanged'; end $$;

-- Schema shape.
select pg_temp.check(
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'library_items' and column_name = 'argument_hint'),
  'column library_items.argument_hint exists');
select pg_temp.check(
  (select data_type = 'text' and is_nullable = 'YES' and column_default is null
     from information_schema.columns
    where table_schema = 'public' and table_name = 'library_items' and column_name = 'argument_hint'),
  'argument_hint is text, nullable, no default (expand-only, no table rewrite)');
select pg_temp.check(
  exists (select 1 from pg_constraint
           where conrelid = 'public.library_items'::regclass
             and conname = 'library_items_argument_hint_check' and contype = 'c' and convalidated),
  'check constraint library_items_argument_hint_check exists and is validated');

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000000a');

-- Bound: characters, not bytes.
select pg_temp.check(pg_temp.try_insert(null) = '00000', 'null accepted');
select pg_temp.check(pg_temp.try_insert('') = '00000', 'empty string accepted');
select pg_temp.check(pg_temp.try_insert('<file> [--dry-run]') = '00000', 'short hint accepted');
select pg_temp.check(pg_temp.try_insert(repeat('a', 200)) = '00000', '200 ASCII chars accepted');
select pg_temp.check(pg_temp.try_insert(repeat('ế', 200)) = '00000',
  '200 multibyte chars accepted (char_length, not octet_length)');
select pg_temp.check(pg_temp.try_insert(repeat('a', 201)) = '23514', '201 chars rejected with check_violation');
select pg_temp.check(pg_temp.try_insert(repeat('ế', 201)) = '23514', '201 multibyte chars rejected');

-- A row written without the column (every client before GLEAN-T4) reads null.
insert into public.library_items (user_id, type, marketplace, plugin, name, description)
values ('00000000-0000-4000-8000-00000000000a', 'skill', '', '', 'legacy', 'old row');
select pg_temp.check(
  (select argument_hint is null from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a' and name = 'legacy'),
  'a row inserted without argument_hint reads null');

-- The owner can set and clear it through the existing RLS update policy (table-level grant covers it).
insert into public.library_items (user_id, type, marketplace, plugin, name, argument_hint)
values ('00000000-0000-4000-8000-00000000000a', 'skill', '', '', 'synced', '<topic>');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
update public.library_items set argument_hint = '<path>' where name = 'legacy';
-- sync_library does not know the column: its upsert of an existing row keeps argument_hint as is.
select public.sync_library(
  '[{"type":"skill","marketplace":"","plugin":"","name":"synced","description":"new"}]'::jsonb,
  false, '[]'::jsonb);
reset role;
select pg_temp.check(
  (select argument_hint = '<path>' from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a' and name = 'legacy'),
  'authenticated owner updates argument_hint under RLS');
select pg_temp.check(
  (select argument_hint = '<topic>' and description = 'new' from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a' and name = 'synced'),
  'sync_library upsert leaves argument_hint unchanged');

do $$ begin raise notice 'ok - library_items.argument_hint is null or a bounded plain text; existing rows unchanged'; end $$;
do $$ begin raise notice 'library_argument_hint: all checks passed'; end $$;

rollback;
