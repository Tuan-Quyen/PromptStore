-- dictionary.sql — SQL tests of the dictionary tables and replace_dictionary (DICT-T7, AC7; migration 0008).
-- Design: .team/system-design/dictionary-generator.md § Data and migrations; ADR-0023.
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 (UTF8) with 0008 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row or object is left behind.
-- Any failed check raises an exception (message starts with FAIL) and aborts the run; success ends with
-- the notice "dictionary: all checks passed".
--
-- Needs: the roles anon, authenticated and service_role (BYPASSRLS, as on Supabase), a superuser/table owner
-- session, and the seed document in a session temp table dictionary_seed(doc jsonb), loaded by the caller.
-- Run ONLY on a local or throwaway database, never on the hosted project (from the repo root):
--   supabase start && printf '%s\n' '\set seed `cat supabase/seed/dictionary.json`' \
--     "create temp table dictionary_seed as select :'seed'::jsonb as doc;" '\i supabase/tests/dictionary.sql' \
--     | psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1
-- Expected before 0008 is applied: FAIL at the first check (tables absent).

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

-- Runs one statement as the current role; returns the SQLSTATE ('00000' on success). A failed statement is
-- rolled back to the start of the call, like a failed single-statement transaction.
create function pg_temp.try(stmt text) returns text
language plpgsql as $$
begin
  execute stmt;
  return '00000';
exception when others then
  return sqlstate;
end;
$$;

-- Same, but returns the error message.
create function pg_temp.try_message(stmt text) returns text
language plpgsql as $$
begin
  execute stmt;
  return 'no error';
exception when others then
  return sqlerrm;
end;
$$;

-- Schema shape.
select pg_temp.check(
  (select count(*) = 4 from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r'
      and relname in ('dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords')),
  'the four dictionary tables exist');
select pg_temp.check(
  (select bool_and(relrowsecurity) from pg_class
    where relnamespace = 'public'::regnamespace and relname like 'dictionary\_%' and relkind = 'r'),
  'RLS is on for every dictionary table');
select pg_temp.check(
  (select count(*) = 4 and bool_and(cmd = 'SELECT' and roles = '{authenticated}') from pg_policies
    where schemaname = 'public' and tablename like 'dictionary\_%'),
  'one policy per table: select, authenticated only');
select pg_temp.check(
  not exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name like 'dictionary\_%' and is_nullable = 'YES'),
  'every column is not null');
select pg_temp.check(
  (select not prosecdef and proconfig = array['search_path=""'] from pg_proc
    where oid = 'public.replace_dictionary(jsonb)'::regprocedure),
  'replace_dictionary is security invoker with an empty search_path');

-- Privileges: every table privilege of every role, so a default grant that slipped through is caught.
select pg_temp.check(
  (select bool_and(has_table_privilege(r, 'public.' || t, p) = (p = 'SELECT' and r = 'authenticated'))
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p),
  'anon has no table privilege; authenticated has select only');
select pg_temp.check(
  (select bool_and(has_table_privilege('service_role', 'public.' || t, p) = (p in ('SELECT', 'INSERT', 'DELETE')))
     from unnest(array['dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p),
  'service_role has select, insert and delete only');
select pg_temp.check(
  not has_function_privilege('anon', 'public.replace_dictionary(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.replace_dictionary(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.replace_dictionary(jsonb)', 'execute'),
  'only service_role may execute replace_dictionary');

-- The seed document comes from the caller (header).
select pg_temp.check(to_regclass('pg_temp.dictionary_seed') is not null, 'seed document loaded by the caller');
grant select on pg_temp.dictionary_seed to service_role;

-- Content fingerprint, to prove "same rows" and "nothing changed".
create function pg_temp.fingerprint() returns text
language sql as $$
  select md5(concat_ws('#',
    (select string_agg(d::text, '|' order by slug) from public.dictionary_domains d),
    (select string_agg(s::text, '|' order by domain_slug, name) from public.dictionary_sections s),
    (select string_agg(c::text, '|' order by domain_slug, section_name) from public.dictionary_core_links c),
    (select string_agg(k::text, '|' order by domain_slug, keyword) from public.dictionary_keywords k)))
$$;
create temp table runs (n int, result jsonb, print text);
grant select, insert on pg_temp.runs to service_role;

-- Seed twice as service_role.
set local role service_role;
insert into runs select 1, public.replace_dictionary(doc), null from dictionary_seed;
reset role;
update runs set print = pg_temp.fingerprint() where n = 1;
set local role service_role;
insert into runs select 2, public.replace_dictionary(doc), null from dictionary_seed;
reset role;
update runs set print = pg_temp.fingerprint() where n = 2;

select pg_temp.check(
  (select bool_and(result = '{"domains": 32, "sections": 167, "coreLinks": 121, "keywords": 1299}') from runs),
  'both runs return 32 domains, 167 sections, 121 core links, 1,299 keywords');
select pg_temp.check(
  (select count(*) from public.dictionary_domains) = 32 and (select count(*) from public.dictionary_sections) = 167
  and (select count(*) from public.dictionary_core_links) = 121 and (select count(*) from public.dictionary_keywords) = 1299,
  'after seeding twice the tables hold 32 / 167 / 121 / 1,299 rows');
select pg_temp.check((select count(distinct print) = 1 from runs), 'the second run gives exactly the same rows');
select pg_temp.check(
  (select array_agg(slug order by position) from public.dictionary_domains)
    = (select array_agg(d ->> 'slug' order by o) from dictionary_seed, jsonb_array_elements(doc -> 'domains') with ordinality x (d, o)),
  'domain order is the document order');
select pg_temp.check(
  not exists (
    (select d ->> 'slug', s ->> 'name', k ->> 'keyword', k ->> 'meaning', k ->> 'note', ko
       from dictionary_seed, jsonb_array_elements(doc -> 'domains') d, jsonb_array_elements(d -> 'sections') s,
            jsonb_array_elements(s -> 'keywords') with ordinality x (k, ko))
    except
    (select domain_slug, section_name, keyword, meaning, note, position from public.dictionary_keywords)),
  'every keyword is stored with its section, meaning, note and order');

-- A bad document changes nothing: a failed call leaves the first dictionary in place.
set local role service_role;
select pg_temp.check(pg_temp.try_message($q$
  select public.replace_dictionary(jsonb_set(doc, '{counts,keywords}', '1298')) from dictionary_seed$q$)
  = 'dictionary_count_mismatch', 'a bad count raises dictionary_count_mismatch');
select pg_temp.check(pg_temp.try_message($q$
  select public.replace_dictionary(doc - 'counts') from dictionary_seed$q$)
  = 'dictionary_count_mismatch', 'missing counts raise dictionary_count_mismatch');
select pg_temp.check(pg_temp.try_message($q$select public.replace_dictionary('{}')$q$)
  = 'dictionary_count_mismatch', 'an empty object raises dictionary_count_mismatch');
select pg_temp.check(pg_temp.try_message($q$select public.replace_dictionary(null)$q$)
  = 'dictionary_count_mismatch', 'a null document raises dictionary_count_mismatch');
select pg_temp.check(pg_temp.try_message($q$select public.replace_dictionary(
  '{"counts":{"domains":0,"sections":0,"coreLinks":0,"keywords":0},"domains":[]}')$q$)
  = 'dictionary_count_mismatch', 'a document with no domains raises even when its counts agree');
select pg_temp.check(pg_temp.try($q$
  select public.replace_dictionary(jsonb_set(doc, '{domains,1,sections,0,keywords,0,keyword}', '"Thư viện"')) from dictionary_seed$q$)
  = '23514', 'a non-ASCII keyword is rejected with 23514');
select pg_temp.check(pg_temp.try($q$
  select public.replace_dictionary(jsonb_set(doc, '{domains,1,core}', '["No such section"]')) from dictionary_seed$q$)
  = '23503', 'a core link to an unknown section is rejected with 23503');
-- Counts agree in the next two, so only the empty parent is wrong. The app refuses the whole dictionary over one.
select pg_temp.check(pg_temp.try_message($q$
  select public.replace_dictionary(jsonb_set(
    jsonb_insert(doc, '{domains,1,sections,-1}', '{"name":"Empty","keywords":[]}', true), '{counts,sections}', '168')) from dictionary_seed$q$)
  = 'dictionary_empty_section', 'a section with no keywords raises dictionary_empty_section');
select pg_temp.check(pg_temp.try_message($q$
  select public.replace_dictionary(jsonb_set(
    jsonb_insert(doc, '{domains,-1}', '{"slug":"empty","name":"Empty","group":"Business","core":[],"sections":[]}', true),
    '{counts,domains}', '33')) from dictionary_seed$q$)
  = 'dictionary_empty_section', 'a domain with no sections raises dictionary_empty_section');
reset role;
select pg_temp.check(pg_temp.fingerprint() = (select print from runs where n = 2),
  'after every failed call the old dictionary is unchanged');

-- Table rules, as the owner.
select pg_temp.check(pg_temp.try($q$
  insert into public.dictionary_keywords (domain_slug, section_name, keyword, position, meaning, note)
  select domain_slug, section_name, upper(keyword), 999, 'x', 'x' from public.dictionary_keywords
   where keyword = 'Thread' and domain_slug = 'core-technical'$q$) = '23505',
  'a keyword differing only in case is a duplicate in its domain');
select pg_temp.check(pg_temp.try($q$
  insert into public.dictionary_core_links (domain_slug, section_name, position) values ('core-technical', 'Threading', 999)$q$) = '23514',
  'Core technical cannot link to itself');
select pg_temp.check(pg_temp.try(format($q$
  update public.dictionary_keywords set keyword = %L
   where domain_slug = 'core-technical' and section_name = 'Threading' and position = 1$q$, v)) = c, l)
  from (values ('', '23514', 'empty keyword rejected'), (' Thread', '23514', 'leading space rejected'),
               ('Thread ', '23514', 'trailing space rejected'), (repeat('x', 65), '23514', '65-character keyword rejected'),
               (E'a\nb', '23514', 'newline in a keyword rejected'), (repeat('x', 64), '00000', '64-character keyword accepted'),
               ('x', '00000', '1-character keyword accepted')) t (v, c, l);
-- Meaning and note, one column at a time: exactly what shared/dictionary.ts accepts (JavaScript trim and length).
create function pg_temp.try_text(col text, v text) returns text
language sql as $$
  select pg_temp.try(format(
    'update public.dictionary_keywords set %I = %L where keyword = ''Process'' and domain_slug = ''core-technical''', col, v))
$$;
select pg_temp.check(pg_temp.try_text(col, v) = c, col || ': ' || l)
  from unnest(array['meaning', 'note']) col,
       (values ('', '23514', 'empty rejected'), ('   ', '23514', 'blank rejected'),
               (repeat('ỡ', 501), '23514', '501 characters rejected'),
               (repeat('ỡ', 500), '00000', '500 Vietnamese characters accepted (characters, not bytes)'),
               (repeat(chr(128512), 251), '23514', '251 emoji rejected (502 in JavaScript length)'),
               (repeat(chr(128512), 250), '00000', '250 emoji accepted (500 in JavaScript length)'),
               (E'a\n b' || chr(160) || 'c', '00000', 'whitespace inside accepted'),
               (chr(8203) || 'a' || chr(133), '00000', 'U+200B and U+0085 at the ends accepted (JavaScript does not trim them)')) t (v, c, l);
-- Every character JavaScript's trim() removes.
select pg_temp.check(
  bool_and(pg_temp.try_text(col, chr(ws) || 'a') = '23514' and pg_temp.try_text(col, 'a' || chr(ws)) = '23514'),
  col || ': leading or trailing whitespace rejected, all 25 characters')
  from unnest(array['meaning', 'note']) col,
       unnest(array[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
                    8232, 8233, 8239, 8287, 12288, 65279]) ws
 group by col order by col;
select pg_temp.check(pg_temp.try($q$
  update public.dictionary_domains set group_name = 'Other' where slug = 'core-technical'$q$) = '23514', 'unknown group rejected');

-- As a signed-in user: reads everything, changes nothing. Filters match no row on purpose: the privilege is
-- checked first, so 42501 proves the missing grant and not an empty match.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.check(
  (select count(*) from public.dictionary_domains) = 32 and (select count(*) from public.dictionary_sections) = 167
  and (select count(*) from public.dictionary_core_links) = 121 and (select count(*) from public.dictionary_keywords) = 1299,
  'authenticated reads every row');
reset role;

create function pg_temp.check_no_write(who text) returns void
language plpgsql as $$
declare t text;
begin
  foreach t in array array['dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords'] loop
    perform pg_temp.check(pg_temp.try(format('insert into public.%I select * from public.%I where false', t, t)) = '42501', who || ' cannot insert into ' || t);
    perform pg_temp.check(pg_temp.try(format('update public.%I set position = 1 where false', t)) = '42501', who || ' cannot update ' || t);
    perform pg_temp.check(pg_temp.try(format('delete from public.%I where false', t)) = '42501', who || ' cannot delete from ' || t);
    perform pg_temp.check(pg_temp.try(format('truncate public.%I cascade', t)) = '42501', who || ' cannot truncate ' || t);
  end loop;
  perform pg_temp.check(pg_temp.try($q$select public.replace_dictionary('{}')$q$) = '42501', who || ' cannot run replace_dictionary');
end;
$$;

set local role authenticated;
select pg_temp.check_no_write('authenticated');
reset role;

-- As anon: nothing at all.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.check(pg_temp.try('select 1 from public.' || t) = '42501', 'anon cannot read ' || t)
  from unnest(array['dictionary_domains', 'dictionary_sections', 'dictionary_core_links', 'dictionary_keywords']) t;
select pg_temp.check_no_write('anon');
reset role;

do $$ begin raise notice 'dictionary: all checks passed'; end $$;

rollback;
