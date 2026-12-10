-- prompt_source_session.sql — SQL tests of prompts.source_session_id (GLINK-T1, story AC3; migration 0006).
-- Design: .team/system-design/generator-session-prompt-link.md § Contracts (Schema), § Data and migrations.
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 with 0001..0006 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with `FAIL`) and aborts the run; success ends with
-- the notice `prompt_source_session: all checks passed`.
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the role `authenticated`, and a superuser/table owner session (fixtures bypass RLS).
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/prompt_source_session.sql
-- Expected before 0006 is applied: FAIL at the first check (column absent).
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
           where table_schema = 'public' and table_name = 'prompts' and column_name = 'source_session_id'),
  'column prompts.source_session_id exists');
select pg_temp.check(
  (select data_type = 'uuid' and is_nullable = 'YES' and column_default is null
     from information_schema.columns
    where table_schema = 'public' and table_name = 'prompts' and column_name = 'source_session_id'),
  'source_session_id is uuid, nullable, no default (expand-only, no table rewrite)');
select pg_temp.check(
  exists (select 1 from pg_constraint
           where conrelid = 'public.generator_sessions'::regclass
             and conname = 'generator_sessions_id_user_id_key' and contype = 'u'),
  'unique (id, user_id) on generator_sessions');
select pg_temp.check(
  exists (select 1 from pg_constraint c
           where c.conrelid = 'public.prompts'::regclass and c.conname = 'prompts_source_session_fkey'
             and c.contype = 'f' and c.convalidated
             and c.confrelid = 'public.generator_sessions'::regclass
             and c.confdeltype = 'n'
             and c.confdelsetcols = array[(select attnum from pg_attribute
                                            where attrelid = 'public.prompts'::regclass
                                              and attname = 'source_session_id')]::int2[]),
  'FK prompts_source_session_fkey -> generator_sessions, on delete set null (source_session_id) only');
select pg_temp.check(
  exists (select 1 from pg_index i
           where i.indexrelid = 'public.prompts_source_session_id_key'::regclass
             and i.indisunique and i.indpred is not null
             and i.indkey::int2[] = array[
               (select attnum from pg_attribute where attrelid = 'public.prompts'::regclass and attname = 'user_id'),
               (select attnum from pg_attribute where attrelid = 'public.prompts'::regclass and attname = 'source_session_id')
             ]::int2[]),
  'unique partial index prompts_source_session_id_key on (user_id, source_session_id)');

-- Fixtures as the table owner. A = owner of the sessions, B = another user.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b');
insert into public.generator_sessions (id, user_id, intent) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000a', 'link'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a', 'relink'),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000000b', 'b own');
-- B's own unlinked prompt, for the update case.
insert into public.prompts (id, user_id, title, content) values
  ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-00000000000b', 'b', 'b');

-- As A (authenticated, under RLS): first Save links, a second link to the same session is 23505.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (id, title, content, source_session_id, updated_at)
  values ('00000000-0000-4000-8000-0000000000c1', 'linked', 'v1',
          '00000000-0000-4000-8000-0000000000a1', '2000-01-01T00:00:00Z')$q$) = '00000',
  'A links a prompt to its own session (user_id from auth.uid())');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, source_session_id)
  values ('dup', 'v1', '00000000-0000-4000-8000-0000000000a1')$q$) = '23505',
  'second prompt for the same session rejected with 23505');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content) values ('free 1', 'x'), ('free 2', 'x')$q$) = '00000',
  'many unlinked prompts (null source_session_id) allowed');
reset role;

-- As B: linking to A's session is 23503 on insert and on update (FK checks bypass RLS; composite FK holds).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
-- A's session a1 is already linked (c1): B still gets 23503, never 23505, so B cannot learn it is linked.
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, source_session_id)
  values ('probe', 'x', '00000000-0000-4000-8000-0000000000a1')$q$) = '23503',
  'B insert onto A linked session rejected with 23503, not 23505 (no existence leak)');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set source_session_id = '00000000-0000-4000-8000-0000000000a1'
   where id = '00000000-0000-4000-8000-0000000000bb'$q$) = '23503',
  'B update onto A linked session rejected with 23503, not 23505 (no existence leak)');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, source_session_id)
  values ('steal', 'x', '00000000-0000-4000-8000-0000000000a2')$q$) = '23503',
  'B insert linked to A session rejected with 23503');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set source_session_id = '00000000-0000-4000-8000-0000000000a2'
   where id = '00000000-0000-4000-8000-0000000000bb'$q$) = '23503',
  'B update onto A session rejected with 23503');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set source_session_id = '00000000-0000-4000-8000-0000000000b1'
   where id = '00000000-0000-4000-8000-0000000000bb'$q$) = '00000',
  'B links its own prompt to its own session');
reset role;

-- updated_at: link changes alone keep it; content edits still bump it.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
update public.prompts set source_session_id = null where id = '00000000-0000-4000-8000-0000000000c1';
reset role;
select pg_temp.check(
  (select source_session_id is null and updated_at = '2000-01-01T00:00:00Z'
     from public.prompts where id = '00000000-0000-4000-8000-0000000000c1'),
  'unlink (source_session_id -> null) keeps updated_at');
set local role authenticated;
update public.prompts set source_session_id = '00000000-0000-4000-8000-0000000000a1'
 where id = '00000000-0000-4000-8000-0000000000c1';
reset role;
select pg_temp.check(
  (select source_session_id = '00000000-0000-4000-8000-0000000000a1' and updated_at = '2000-01-01T00:00:00Z'
     from public.prompts where id = '00000000-0000-4000-8000-0000000000c1'),
  'relink keeps updated_at');

-- Session delete (as A, the app path): FK sets the link null, prompt and owner kept, updated_at kept.
set local role authenticated;
delete from public.generator_sessions where id = '00000000-0000-4000-8000-0000000000a1';
reset role;
select pg_temp.check(
  (select source_session_id is null and user_id = '00000000-0000-4000-8000-00000000000a'
          and content = 'v1' and updated_at = '2000-01-01T00:00:00Z'
     from public.prompts where id = '00000000-0000-4000-8000-0000000000c1'),
  'session delete nulls source_session_id only; prompt kept, updated_at not bumped');

-- Deleted linked prompt frees the session: a new prompt can link to it (dialog fallback "create and relink").
set local role authenticated;
insert into public.prompts (id, title, content, source_session_id)
values ('00000000-0000-4000-8000-0000000000c2', 'first', 'v1', '00000000-0000-4000-8000-0000000000a2');
delete from public.prompts where id = '00000000-0000-4000-8000-0000000000c2';
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, source_session_id)
  values ('relinked', 'v2', '00000000-0000-4000-8000-0000000000a2')$q$) = '00000',
  'after the linked prompt is deleted, a new prompt links to the same session');
reset role;

-- Control: the trigger still bumps on a content edit and still ignores a star toggle.
update public.prompts set is_favorite = true where id = '00000000-0000-4000-8000-0000000000c1';
select pg_temp.check(
  (select updated_at = '2000-01-01T00:00:00Z' from public.prompts
    where id = '00000000-0000-4000-8000-0000000000c1'),
  'star toggle still keeps updated_at');
update public.prompts set content = 'v2' where id = '00000000-0000-4000-8000-0000000000c1';
select pg_temp.check(
  (select updated_at = now() from public.prompts where id = '00000000-0000-4000-8000-0000000000c1'),
  'content edit still bumps updated_at');

do $$ begin raise notice 'prompt_source_session: all checks passed'; end $$;

rollback;
