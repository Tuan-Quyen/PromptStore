-- authenticated_grants.sql — SQL tests of the explicit table grants to authenticated (DBTAG-T1, I10; migration 0009).
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 (UTF8) with 0001..0009 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with FAIL) and aborts the run; success ends with
-- the notice "authenticated_grants: all checks passed".
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the roles anon, authenticated and service_role, and a superuser/table owner session (fixtures bypass RLS).
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/authenticated_grants.sql
-- Expected before 0009 is applied: FAIL at the first check on a database without default table grants, and on a new
-- Supabase project (since 2026-05-30: no select, insert, update, delete by default). With Supabase's old default
-- table grants it passes before 0009 too: there 0009 changes nothing.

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

-- Runs one statement as the current role; returns the number of rows it touched, or the SQLSTATE of its error.
create function pg_temp.run(stmt text) returns text
language plpgsql as $$
declare
  n bigint;
begin
  execute stmt;
  get diagnostics n = row_count;
  return n::text;
exception when others then
  return sqlstate;
end;
$$;

-- Privileges.
select pg_temp.check(
  (select bool_and(has_table_privilege('authenticated', 'public.' || t, p))
     from unnest(array['categories', 'prompts', 'generator_sessions', 'library_items']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p),
  'authenticated has select, insert, update and delete on every table the app writes');
-- 0009 must have added the four privileges and no more. Any other grant must be a Supabase default: those go to
-- service_role as well and always include truncate, so service_role must hold the same privilege and truncate.
-- Not seen: extra grants that the defaults of this database make too, or that also went to service_role on a new project.
select pg_temp.check(
  (select bool_and(not a.is_grantable and (
            (a.grantee = 'authenticated'::regrole and a.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE'))
            or array(select s.privilege_type from aclexplode(c.relacl) s where s.grantee = 'service_role'::regrole)
               @> array[a.privilege_type, 'TRUNCATE']))
     from pg_class c, aclexplode(c.relacl) a
    where c.oid in ('public.categories'::regclass, 'public.prompts'::regclass, 'public.generator_sessions'::regclass)
      and a.grantee <> c.relowner),
  'nothing else is granted on the three tables, except Supabase defaults');
select pg_temp.check(
  (select bool_and(has_table_privilege(r, 'public.' || t, p) = (p = 'SELECT' and r = 'authenticated'))
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p),
  'dictionary tables stay select only for authenticated, nothing for anon');
select pg_temp.check(
  (select count(*) = 3 and bool_and(relrowsecurity) from pg_class
    where oid in ('public.categories'::regclass, 'public.prompts'::regclass, 'public.generator_sessions'::regclass)),
  'RLS is on for the three tables');

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b');

-- User A through every statement kind the app sends. The defaults come from the RPC, as at login.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select public.ensure_default_categories();
select pg_temp.check(pg_temp.run($q$select id from public.categories$q$) = '6', 'A reads its default categories');
select pg_temp.check(pg_temp.run($q$
  insert into public.categories (id, name) values ('00000000-0000-4000-8000-0000000000a1', 'mine') returning id$q$) = '1',
  'A inserts a category');
select pg_temp.check(pg_temp.run($q$update public.categories set name = 'renamed' where name = 'mine'$q$) = '1',
  'A updates a category');
select pg_temp.check(pg_temp.run($q$
  insert into public.generator_sessions (id, intent, status) values ('00000000-0000-4000-8000-0000000000a2', 'x', 'generating')
  returning id$q$) = '1', 'A inserts a session');
select pg_temp.check(pg_temp.run($q$update public.generator_sessions set status = 'ready'$q$) = '1', 'A updates a session');
-- tags, refs and variables run their check functions as the writing role.
select pg_temp.check(pg_temp.run($q$
  insert into public.prompts (id, title, content, category_id, source_session_id, tags, refs, variables)
  values ('00000000-0000-4000-8000-0000000000a3', 't', '{{a}}', '00000000-0000-4000-8000-0000000000a1',
          '00000000-0000-4000-8000-0000000000a2', '{x}', '[{"type":"skill","plugin":"","name":"n"}]',
          '{"a":{"hint":"h","example":""}}') returning id$q$) = '1', 'A inserts a prompt');
select pg_temp.check(pg_temp.run($q$update public.prompts set title = 't2'$q$) = '1', 'A updates a prompt');
reset role;

-- User B: the grants open the tables, RLS still hides A's rows.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(
  (select bool_and(pg_temp.run('select id from public.' || t) = '0')
     from unnest(array['categories', 'prompts', 'generator_sessions']) t), 'B reads no row of A');
select pg_temp.check(
  pg_temp.run($q$update public.categories set name = 'b'$q$) = '0'
  and pg_temp.run($q$update public.prompts set title = 'b'$q$) = '0'
  and pg_temp.run($q$update public.generator_sessions set intent = 'b'$q$) = '0', 'B updates no row of A');
select pg_temp.check(
  (select bool_and(pg_temp.run('delete from public.' || t) = '0')
     from unnest(array['categories', 'prompts', 'generator_sessions']) t), 'B deletes no row of A');
select pg_temp.check(
  pg_temp.run($q$insert into public.categories (user_id, name)
    values ('00000000-0000-4000-8000-00000000000a', 'b')$q$) = '42501'
  and pg_temp.run($q$insert into public.prompts (user_id, title, content)
    values ('00000000-0000-4000-8000-00000000000a', 'b', 'b')$q$) = '42501'
  and pg_temp.run($q$insert into public.generator_sessions (user_id, intent)
    values ('00000000-0000-4000-8000-00000000000a', 'b')$q$) = '42501', 'B cannot insert a row owned by A');
reset role;

-- anon: refused (no grant) or zero rows (Supabase default grants, stopped by RLS). Never a row.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.check(
  (select bool_and(pg_temp.run(s || t || w) in ('0', '42501'))
     from unnest(array['categories', 'prompts', 'generator_sessions']) t,
          (values ('select id from public.', ''), ('delete from public.', ''),
                  ('update public.', ' set updated_at = now()')) v (s, w)), 'anon reads, updates and deletes nothing');
select pg_temp.check(
  pg_temp.run($q$insert into public.categories (user_id, name)
    values ('00000000-0000-4000-8000-00000000000a', 'n')$q$) = '42501'
  and pg_temp.run($q$insert into public.prompts (user_id, title, content)
    values ('00000000-0000-4000-8000-00000000000a', 'n', 'n')$q$) = '42501'
  and pg_temp.run($q$insert into public.generator_sessions (user_id, intent)
    values ('00000000-0000-4000-8000-00000000000a', 'n')$q$) = '42501', 'anon cannot insert');
reset role;

-- A again: nothing was touched, and the deletes work (the category trigger moves its prompt to "Other").
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(pg_temp.run($q$delete from public.categories where name = 'renamed'$q$) = '1', 'A deletes a category');
select pg_temp.check(
  (select p.title = 't2' and c.is_system from public.prompts p join public.categories c on c.id = p.category_id),
  'its prompt moved to "Other", untouched by B and anon');
select pg_temp.check(pg_temp.run($q$delete from public.generator_sessions$q$) = '1', 'A deletes a session');
select pg_temp.check(pg_temp.run($q$delete from public.prompts$q$) = '1', 'A deletes a prompt');
reset role;

do $$ begin raise notice 'authenticated_grants: all checks passed'; end $$;

rollback;
