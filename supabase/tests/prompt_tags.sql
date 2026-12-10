-- prompt_tags.sql — SQL tests of prompts.tags (UIMF-T7, story AC2; migration 0007).
-- Design: .team/system-design/ui-motion-material-facets.md § Contracts (DB column), § Data and migrations; ADR-0021.
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 (UTF8) with 0001..0007 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with `FAIL`) and aborts the run; success ends with
-- the notice `prompt_tags: all checks passed`.
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the role `authenticated`, and a superuser/table owner session (fixtures bypass RLS).
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/prompt_tags.sql
-- Expected before 0007 is applied: FAIL at the first check (column absent).
-- now() is fixed for the whole transaction, so "updated_at not bumped" is proven against a fixture value
-- (2000-01-01) written at insert time, where no update trigger runs.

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

-- Runs one statement as the current role; returns the SQLSTATE ('00000' on success).
create function pg_temp.try(stmt text) returns text
language plpgsql as $$
begin
  execute stmt;
  return '00000';
exception when others then
  return sqlstate;
end;
$$;

-- Schema shape.
select pg_temp.check(
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'prompts' and column_name = 'tags'),
  'column prompts.tags exists');
select pg_temp.check(
  (select data_type = 'ARRAY' and udt_name = '_text' and is_nullable = 'NO' and column_default = '''{}''::text[]'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'prompts' and column_name = 'tags'),
  'tags is text[] not null default {}');
select pg_temp.check(
  exists (select 1 from pg_constraint
           where conrelid = 'public.prompts'::regclass and conname = 'prompts_tags_check'
             and contype = 'c' and convalidated),
  'check constraint prompts_tags_check, validated');
select pg_temp.check(
  (select provolatile = 'i' and proconfig = array['search_path=""']
     from pg_proc where oid = 'public.prompt_tags_valid(text[])'::regprocedure),
  'prompt_tags_valid(text[]) is immutable with an empty search_path');

-- The function on its own (no table): every rule of the contract.
select pg_temp.check(public.prompt_tags_valid('{}'), 'empty array valid');
select pg_temp.check(public.prompt_tags_valid(array['debug', 'gỡ lỗi', 'c++', 'a.b-c_d']), 'normal tags valid');
select pg_temp.check(public.prompt_tags_valid(array(select 't' || g from generate_series(1, 10) g)), '10 tags valid');
select pg_temp.check(public.prompt_tags_valid(array[repeat('x', 32)]), '32-char tag valid');
select pg_temp.check(public.prompt_tags_valid(array[repeat('ỡ', 32)]), '32 Vietnamese chars valid (chars, not bytes)');
select pg_temp.check(public.prompt_tags_valid(null) is not true, 'null array invalid');
select pg_temp.check(not public.prompt_tags_valid(array(select 't' || g from generate_series(1, 11) g)), '11 tags invalid');
select pg_temp.check(not public.prompt_tags_valid(array[repeat('x', 33)]), '33-char tag invalid');
select pg_temp.check(not public.prompt_tags_valid(array['']), 'empty tag invalid');
select pg_temp.check(not public.prompt_tags_valid(array['debug', null]), 'null element invalid');
select pg_temp.check(not public.prompt_tags_valid(array['Debug']), 'uppercase ascii invalid');
select pg_temp.check(not public.prompt_tags_valid(array['ĐỖ']), 'uppercase Vietnamese invalid (lower() is Unicode-aware)');
select pg_temp.check(not public.prompt_tags_valid(array[normalize('gỡ', NFD)]), 'NFD form invalid');
select pg_temp.check(not public.prompt_tags_valid(array[' debug']), 'leading space invalid');
select pg_temp.check(not public.prompt_tags_valid(array['debug ']), 'trailing space invalid');
select pg_temp.check(not public.prompt_tags_valid(array['gỡ  lỗi']), 'double inner space invalid');
select pg_temp.check(not public.prompt_tags_valid(array[E'a\tb']), 'tab invalid');
select pg_temp.check(not public.prompt_tags_valid(array[E'a\nb']), 'newline invalid');
select pg_temp.check(not public.prompt_tags_valid(array['a,b']), 'comma invalid');
select pg_temp.check(not public.prompt_tags_valid(array['debug', 'debug']), 'duplicate invalid');
select pg_temp.check(not public.prompt_tags_valid('{{a,b},{c,d}}'::text[]), '2-dim array invalid');

-- Fixtures as the table owner. A and B are two users.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b');
insert into public.prompts (id, user_id, title, content) values
  ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-00000000000b', 'b', 'b');

-- As A (authenticated, under RLS).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (id, title, content) values ('00000000-0000-4000-8000-0000000000a0', 'plain', 'x')$q$) = '00000',
  'insert without tags succeeds');
select pg_temp.check(
  (select tags = '{}' from public.prompts where id = '00000000-0000-4000-8000-0000000000a0'),
  'insert without tags reads {}');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (id, title, content, tags, updated_at)
  values ('00000000-0000-4000-8000-0000000000a1', 'tagged', 'v1', array['gỡ lỗi', 'frontend', 'shared'],
          '2000-01-01T00:00:00Z')$q$) = '00000',
  'A inserts normalized tags');
select pg_temp.check(
  (select tags = array['gỡ lỗi', 'frontend', 'shared'] from public.prompts
    where id = '00000000-0000-4000-8000-0000000000a1'),
  'tags stored in user order');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, tags) values ('x', 'x', array['Debug'])$q$) = '23514',
  'insert with an invalid tag rejected with 23514');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, tags) values ('x', 'x', null)$q$) = '23502',
  'insert with null tags rejected with 23502 (not null)');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set tags = array['a', 'a'] where id = '00000000-0000-4000-8000-0000000000a1'$q$) = '23514',
  'update to duplicate tags rejected with 23514');
reset role;

-- As B: A's row is invisible; an update of A's tags changes nothing; B's own row may carry the same tag.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(
  (select count(*) = 0 from public.prompts where id = '00000000-0000-4000-8000-0000000000a1'),
  'B cannot read A tags');
update public.prompts set tags = array['hacked'] where id = '00000000-0000-4000-8000-0000000000a1';
select pg_temp.check(pg_temp.try($q$
  update public.prompts set tags = array['shared'] where id = '00000000-0000-4000-8000-0000000000bb'$q$) = '00000',
  'B tags its own prompt with the same tag as A (no shared vocabulary)');
select pg_temp.check(
  (select array_agg(id) = array['00000000-0000-4000-8000-0000000000bb']::uuid[]
     from public.prompts where tags @> array['shared']),
  'B sees only its own rows with the tag');
reset role;
select pg_temp.check(
  (select tags = array['gỡ lỗi', 'frontend', 'shared'] from public.prompts
    where id = '00000000-0000-4000-8000-0000000000a1'),
  'A tags unchanged after B update attempt');

-- updated_at: tags changes alone keep it; content edits still bump it; star toggle still ignored.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
update public.prompts set tags = array['frontend'] where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select pg_temp.check(
  (select tags = array['frontend'] and updated_at = '2000-01-01T00:00:00Z'
     from public.prompts where id = '00000000-0000-4000-8000-0000000000a1'),
  'tags-only update keeps updated_at');
set local role authenticated;
update public.prompts set tags = '{}', is_favorite = true where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select pg_temp.check(
  (select updated_at = '2000-01-01T00:00:00Z' from public.prompts
    where id = '00000000-0000-4000-8000-0000000000a1'),
  'clearing tags with a star toggle keeps updated_at');
set local role authenticated;
update public.prompts set content = 'v2', tags = array['x'] where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select pg_temp.check(
  (select updated_at = now() from public.prompts where id = '00000000-0000-4000-8000-0000000000a1'),
  'content edit (with tags) still bumps updated_at');

do $$ begin raise notice 'prompt_tags: all checks passed'; end $$;

rollback;
