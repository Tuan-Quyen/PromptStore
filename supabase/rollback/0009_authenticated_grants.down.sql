-- 0009_authenticated_grants.down.sql — rollback of 0009: revokes select, insert, update, delete on categories,
-- prompts and generator_sessions from authenticated, but only where 0009 is what granted them.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
--
-- Postgres does not record which statement granted a privilege, so each table is judged by its other grants:
--   - another role (anon, service_role, public...) holds select, insert, update or delete on it, or authenticated holds
--     one of them with grant option: taken for Supabase's old defaults. Left alone, with a notice.
--   - otherwise they are 0009's work and are revoked. truncate, references, trigger and maintain do not count: new
--     Supabase projects (since 2026-05-30) still grant those by default, but not the four.
-- Limit: old defaults with the four removed by hand from both anon and service_role look like 0009's work: revoked.
-- Hosted effect: expected none (old defaults), not checked on hosted. RUN THIS FIRST (read-only):
--   select relname, relacl from pg_class where oid in ('public.categories'::regclass, 'public.prompts'::regclass, 'public.generator_sessions'::regclass);
-- A table is kept if its anon= or service_role= entry has a lowercase a, r, w or d (D is truncate and does not
-- count). If not, this file revokes the app's access to it: do not run it on a project in use.
-- Where it revokes, the app stops working (42501). No data is lost; run 0009 again to restore access.
-- Locks: catalog rows only, ms; reads and writes of the tables are not blocked.

set local lock_timeout = '5s';

do $$
declare
  t regclass;
begin
  foreach t in array array['public.categories', 'public.prompts', 'public.generator_sessions']::regclass[] loop
    if exists (
      select 1
        from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
       where c.oid = t
         and a.grantee <> c.relowner
         and a.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
         and (a.grantee <> 'authenticated'::regrole or a.is_grantable)
    ) then
      raise notice '0009 down: grants on % kept: another role can read or write the table too (or there is a grant option), so they are taken for Supabase defaults that the app needs.', t;
    else
      execute format('revoke select, insert, update, delete on table %s from authenticated', t);
      raise notice '0009 down: grants on % revoked from authenticated; the app cannot use it until 0009 is run again.', t;
    end if;
  end loop;
end;
$$;
