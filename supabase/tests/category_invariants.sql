-- category_invariants.sql — SQL tests of trimmed category names and the system "Other" (LEFT-T1, I7 and I11;
-- migration 0011).
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 (UTF8) with 0001..0011 applied (0010 is not needed).
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with FAIL) and aborts the run; success ends with
-- the notice "category_invariants: all checks passed".
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase), the
-- roles anon and authenticated with table access (0009 or the old defaults), and a superuser/table owner session.
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/category_invariants.sql
-- Expected before 0011 is applied: FAIL at the first check (whitespace is stored).
-- Not covered: concurrent calls of ensure_default_categories() need two sessions.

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

-- Runs one statement as the current role; returns its SQLSTATE ('00000' on success).
create function pg_temp.try(stmt text) returns text
language plpgsql as $$
begin
  execute stmt;
  return '00000';
exception when others then
  return sqlstate;
end;
$$;

create function pg_temp.login(who text) returns void
language sql as $$
  select set_config('request.jwt.claims',
    case when who = '' then '' else json_build_object('sub', '00000000-0000-4000-8000-00000000000' || who)::text end, true);
$$;

-- The caller's categories, system rows marked with *.
create function pg_temp.names() returns text
language sql as $$
  select string_agg(name || case when is_system then '*' else '' end, ',' order by name collate "C") from public.categories;
$$;

insert into auth.users (id)
select ('00000000-0000-4000-8000-00000000000' || u)::uuid from unnest(array['a', 'b', 'c', 'd', 'e', 'f']) u;

-- ---------------------------------------------------------------------------------------------------
-- I7: names are stored trimmed, with the whitespace of JavaScript's trim().
-- ---------------------------------------------------------------------------------------------------
select pg_temp.login('a');
set local role authenticated;

insert into public.categories (name)
select chr(c) || 'n' || c || chr(c) || chr(c)
  from unnest(array[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
                    8232, 8233, 8239, 8287, 12288, 65279]) c;
select pg_temp.check((select count(*) = 25 and bool_and(name ~ '^n[0-9]+$') from public.categories),
  'insert: each of the 25 characters of trim() is removed from both ends');
delete from public.categories;

insert into public.categories (name) values ('plain');
update public.categories set name = E'\t two  words\u00A0\n';
select pg_temp.check(pg_temp.names() = 'two  words', 'update: outer whitespace removed, inner whitespace kept');
update public.categories set name = chr(8203) || 'x' || chr(133);
select pg_temp.check((select name = chr(8203) || 'x' || chr(133) from public.categories),
  'characters that trim() keeps (U+200B, U+0085) are kept');

select pg_temp.check(pg_temp.try($q$insert into public.categories (name) values (E'\t\u00A0')$q$) = '23514', 'blank name refused on insert');
select pg_temp.check(pg_temp.try($q$update public.categories set name = E'\u3000'$q$) = '23514', 'blank name refused on update');
select pg_temp.check(pg_temp.try($q$insert into public.categories (name) values (E'\t' || repeat('b', 40) || E'\u00A0')$q$) = '00000',
  '40 characters plus outer whitespace accepted');
select pg_temp.check(pg_temp.try($q$insert into public.categories (name) values (repeat('c', 41))$q$) = '23514', '41 characters refused');

insert into public.categories (name) values ('Design');
select pg_temp.check(pg_temp.try($q$insert into public.categories (name) values (E'\tdesign\u00A0')$q$) = '23505',
  'insert of a duplicate after the trim: 23505, which the app shows as "Category already exists"');
select pg_temp.check(pg_temp.try($q$update public.categories set name = E'DESIGN\n' where name = repeat('b', 40)$q$) = '23505',
  'update to a duplicate after the trim: 23505');
delete from public.categories;

-- ---------------------------------------------------------------------------------------------------
-- I11: ensure_default_categories() always leaves exactly one system "Other".
-- ---------------------------------------------------------------------------------------------------
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Engineer,Marketing,Other*,Research,Video,Writing', 'no category: the six defaults');
delete from public.categories where name in ('Engineer', 'Video');
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Marketing,Other*,Research,Writing', 'deleted defaults do not come back');
delete from public.categories where not is_system;
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Other*', 'not even when only Other is left');

select pg_temp.login('b');
insert into public.categories (name) values ('Mine');
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Mine,Other*', 'a category already there: Other is added, the other defaults are not');

select pg_temp.login('c');
insert into public.categories (id, name) values ('00000000-0000-4000-8000-0000000000c1', 'other');
insert into public.categories (name) values ('Mine');
insert into public.prompts (title, content, category_id) values ('p', 'p', '00000000-0000-4000-8000-0000000000c1');
select public.ensure_default_categories();
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Mine,Other*', 'an ordinary "other" becomes the system Other');
select pg_temp.check((select c.is_system and c.id = '00000000-0000-4000-8000-0000000000c1'
                        from public.prompts p join public.categories c on c.id = p.category_id),
  'it keeps its id and its prompts');

select pg_temp.login('d');
insert into public.categories (name) values ('Other');
select public.ensure_default_categories();
select pg_temp.check(pg_temp.names() = 'Other*', 'an ordinary "Other" as the only category becomes the system Other');

-- The guard of 0001 still holds for the client.
insert into public.categories (name) values ('Plain');
select pg_temp.check(pg_temp.try($q$insert into public.categories (name, is_system) values ('Forged', true)$q$) = 'P0001', 'client cannot insert a system row');
select pg_temp.check(pg_temp.try($q$update public.categories set is_system = true where name = 'Plain'$q$) = 'P0001', 'client cannot promote a row');
select pg_temp.check(pg_temp.try($q$update public.categories set is_system = false where is_system$q$) = 'P0001', 'client cannot demote Other');
select pg_temp.check(pg_temp.try($q$update public.categories set name = 'Misc' where is_system$q$) = 'P0001', 'client cannot rename Other');
select pg_temp.check(pg_temp.try($q$delete from public.categories where is_system$q$) = 'P0001', 'client cannot delete Other');

reset role;
select pg_temp.check((select count(*) = 0 from public.categories where user_id = '00000000-0000-4000-8000-00000000000e'),
  'calls touch only the caller''s rows');
select pg_temp.login('');
select public.ensure_default_categories();
select pg_temp.check((select count(*) = 7 from public.categories), 'no JWT: nothing is written');
select pg_temp.check(
  not has_function_privilege('anon', 'public.ensure_default_categories()', 'execute')
  and has_function_privilege('authenticated', 'public.ensure_default_categories()', 'execute'),
  'only authenticated may call the function');

-- ---------------------------------------------------------------------------------------------------
-- I7, old rows: names from before 0011, cleaned by the same block as in the migration.
-- ---------------------------------------------------------------------------------------------------
delete from public.categories;
alter table public.categories disable trigger categories_normalize_name;
insert into public.categories (id, user_id, name, is_system, created_at)
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       ('00000000-0000-4000-8000-00000000000' || u)::uuid, name, sys, timestamptz '2026-01-01' + n * interval '1 day'
  from (values
    (1, 'e', E'Design\t', false),
    (2, 'e', 'Design', false),
    (3, 'e', E'\u00A0design', false),
    (4, 'e', 'design (2)', false),
    (5, 'e', E'Foo\n', false),
    (6, 'e', E'\tfoo', false),
    (7, 'e', repeat('x', 39), false),
    (8, 'e', repeat('x', 39) || E'\t', false),
    (9, 'e', E'\u00A0', false),
    (10, 'e', E'\t', false),
    (11, 'e', '  spaces  ', false),
    (12, 'e', 'Other', true),
    (13, 'e', E'Other\u3000', false),
    (14, 'f', E'Design\t', false)
  ) v (n, u, name, sys);
insert into public.prompts (user_id, title, content, category_id) select user_id, id::text, 'p', id from public.categories;
alter table public.categories enable trigger categories_normalize_name;

-- Copy of the "Old rows" block in 0011. Keep both the same.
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

select pg_temp.check(
  (select array_agg(name order by id) = array[
     'Design (3)', 'Design', 'design (4)', 'design (2)', 'Foo', 'foo (2)', repeat('x', 39), repeat('x', 36) || ' (2)',
     'Untitled', 'Untitled (2)', 'spaces', 'Other', 'Other (2)', 'Design'] from public.categories),
  'old rows trimmed; a name already taken gets the next free number within 40 characters');
select pg_temp.check(
  (select count(*) = 14 and bool_and(p.title = c.id::text and p.user_id = c.user_id)
     from public.prompts p join public.categories c on c.id = p.category_id),
  'every category and every prompt is still there, each prompt in its category');
select pg_temp.check((select array_agg(id::text) = array['00000000-0000-4000-8000-000000000112'] from public.categories where is_system),
  'the system Other is untouched');

do $$ begin raise notice 'category_invariants: all checks passed'; end $$;

rollback;
