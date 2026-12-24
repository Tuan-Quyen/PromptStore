-- prompt_variables_size.sql — SQL tests of the size cap on prompts.variables (DBTAG-T1, I72; migration 0010).
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 (UTF8) with 0001..0010 applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with FAIL) and aborts the run; success ends with
-- the notice "prompt_variables_size: all checks passed".
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the role authenticated, and a superuser/table owner session. It writes values of up to 40 MB.
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/prompt_variables_size.sql
-- Expected before 0010 is applied: FAIL at the first check (constraint absent).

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

-- Runs one statement as the current role; returns the SQLSTATE ('00000' on success), plus the constraint if one failed.
create function pg_temp.try(stmt text) returns text
language plpgsql as $$
declare
  c text;
begin
  execute stmt;
  return '00000';
exception when others then
  get stacked diagnostics c = constraint_name;
  return rtrim(sqlstate || ' ' || c);
end;
$$;

select pg_temp.check(
  (select count(*) = 1 from pg_constraint
    where conrelid = 'public.prompts'::regclass and conname = 'prompts_variables_size_check' and contype = 'c' and convalidated),
  'check prompts_variables_size_check exists and is validated');

-- The largest values the app can build (calculation in 0010's header): a content of 100,000 characters made only of
-- the shortest distinct placeholders, every hint and example 200 characters. The 6 characters left over go to one name.
create temp table big on commit drop as
with c1 (c, n) as (
  select ch, n from regexp_split_to_table('ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz0123456789', '') with ordinality s (ch, n)
), names as (
  select a.c as name from c1 a where a.n <= 53
  union all
  select a.c || b.c from c1 a, c1 b where a.n <= 53
  union all
  (select a.c || b.c || d.c || case when row_number() over (order by a.n, b.n, d.n) = 1 then '______' else '' end
     from c1 a, c1 b, c1 d where a.n <= 53 order by a.n, b.n, d.n limit 11385)
)
select k.kind, k.ch,
       string_agg('{{' || name || '}}', '') as content,
       jsonb_object_agg(name, jsonb_build_object('hint', repeat(k.ch, 200), 'example', repeat(k.ch, 200))) as variables
  from names, (values ('3-byte', U&'\1EC7'), ('control', U&'\0001')) k (kind, ch)
 group by k.kind, k.ch;
grant select on big to authenticated;

select pg_temp.check(
  (select count(*) = 2 and bool_and(char_length(content) = 100000)
          and bool_and((select count(*) from jsonb_object_keys(variables)) = 14777) from big),
  'fixture: 100,000 characters of content hold 14,777 distinct names');
select pg_temp.check(
  (select octet_length(variables::text) = 18260933 from big where kind = '3-byte'),
  'largest value in 3-byte characters: 18,260,933 bytes');
select pg_temp.check(
  (select octet_length(variables::text) = 35993333 from big where kind = 'control'),
  'largest value of all, control characters: 35,993,333 bytes');

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000000a');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;

select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (id, title, content, variables)
  select '00000000-0000-4000-8000-0000000000a1', kind, content, variables from big where kind = '3-byte'$q$) = '00000',
  'insert of the largest 3-byte value accepted');
select pg_temp.check(pg_temp.try($q$
  update public.prompts p set variables = b.variables from big b where b.kind = 'control'$q$) = '00000',
  'update to the largest value of all accepted');

-- Other columns of that row. A short content with the old variables is the Generator's "Save as new version".
select pg_temp.check(pg_temp.try($q$update public.prompts set is_favorite = true$q$) = '00000', 'star toggle on that row works');
select pg_temp.check(pg_temp.try($q$update public.prompts set content = 'short'$q$) = '00000',
  'content alone can shrink; variables are not tied to its length');
select pg_temp.check(
  (select p.variables = b.variables and p.content = 'short' and p.is_favorite from public.prompts p, big b where b.kind = 'control'),
  'variables stored unchanged');

-- The boundary: {"a": "..."} is 9 bytes around the text.
select pg_temp.check(pg_temp.try($q$
  update public.prompts set variables = jsonb_build_object('a', repeat('x', 40000000 - 9))$q$) = '00000',
  'exactly 40,000,000 bytes accepted');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set variables = jsonb_build_object('a', repeat('x', 40000000 - 8))$q$)
  = '23514 prompts_variables_size_check', 'update to one byte over refused with 23514');
select pg_temp.check(pg_temp.try($q$
  insert into public.prompts (title, content, variables)
  values ('over', 'x', jsonb_build_object('a', repeat('x', 40000000 - 8)))$q$)
  = '23514 prompts_variables_size_check', 'insert of one byte over refused with 23514');
select pg_temp.check(pg_temp.try($q$
  update public.prompts set variables = jsonb_build_object('a', repeat(U&'\1EC7', 13333331))$q$)
  = '23514 prompts_variables_size_check', '40,000,002 bytes in 13,333,340 characters refused: the cap counts bytes');
select pg_temp.check(
  (select count(*) = 1 and bool_and(octet_length(variables::text) = 40000000) from public.prompts),
  'the refused writes left the stored value alone');
select pg_temp.check(pg_temp.try($q$update public.prompts set variables = '[]'$q$) = '23514 prompts_variables_check',
  'the object check of 0003 still holds');
reset role;

-- A row over the cap from before 0010: the listing finds it, adding the check fails, the row keeps its data.
alter table public.prompts drop constraint prompts_variables_size_check;
update public.prompts set variables = jsonb_build_object('a', repeat('x', 40000000 - 8));
select pg_temp.check(
  (select array_agg((id, user_id, bytes)::text) = array['(00000000-0000-4000-8000-0000000000a1,00000000-0000-4000-8000-00000000000a,40000001)']
     from (select id, user_id, octet_length(variables::text) as bytes
             from public.prompts where octet_length(variables::text) > 40000000 order by bytes desc) l),
  'the listing of 0010 finds the row over the cap');
select pg_temp.check(pg_temp.try($q$
  alter table public.prompts add constraint prompts_variables_size_check check (octet_length(variables::text) <= 40000000)$q$)
  = '23514 prompts_variables_size_check', 'adding the check fails while the row is there');
select pg_temp.check(
  (select variables = jsonb_build_object('a', repeat('x', 40000000 - 8)) from public.prompts),
  'the row over the cap is neither cut nor deleted');

do $$ begin raise notice 'prompt_variables_size: all checks passed'; end $$;

rollback;
