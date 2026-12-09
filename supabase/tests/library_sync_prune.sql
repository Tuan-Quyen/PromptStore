-- library_sync_prune.sql — SQL tests of the sync_library prune step (LFOLD-AC24, AC9, AC25; migration 0004).
-- Design: .team/system-design/library-folder-picker.md § Data and migrations, ADR-0013.
--
-- Plain SQL + plpgsql only (no pgTAP), so it runs on any Postgres >= 15 with 0001 + 0002 (+ 0004) applied.
-- Everything runs in ONE transaction that ends in ROLLBACK: no row, user or object is left behind.
-- Any failed check raises an exception (message starts with `FAIL`) and aborts the run; success ends with
-- the notice `library_sync_prune: all checks passed`.
--
-- Needs: auth.users (insert by id only), auth.uid() reading request.jwt.claims ->> 'sub' (as on Supabase),
-- the role `authenticated`, and a superuser/table owner session (fixtures bypass RLS).
-- Run ONLY on a local or throwaway database, never on the hosted project:
--   supabase start && psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/library_sync_prune.sql
-- Expected before 0004 is applied: FAIL at case 1 (the 0002 function never deletes, AC25 behaviour).

begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b');

-- Fixtures, inserted as the table owner. A = the caller, B = another user.
-- missing = true means "Not found on last sync" already; false rows get marked by this Sync.
insert into public.library_items (user_id, type, marketplace, plugin, name, missing) values
  -- AC24: stale twin family of technical-team under the old key (plugin row already Not found, child not yet).
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  'technical-teams', 'technical-team', 'technical-team', true),
  ('00000000-0000-4000-8000-00000000000a', 'command', 'technical-teams', 'technical-team', 'feature',        false),
  -- Current family of technical-team (in the scan under the new key).
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  'claude-plugins',  'technical-team', 'technical-team', false),
  ('00000000-0000-4000-8000-00000000000a', 'command', 'claude-plugins',  'technical-team', 'feature',        false),
  -- Same key as the scan, command removed from the plugin: stays Not found (no other key).
  ('00000000-0000-4000-8000-00000000000a', 'command', 'claude-plugins',  'technical-team', 'old-cmd',        false),
  -- AC9: extra-folder plugin y whose folder left the list; name absent from the scan.
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  '',                'y',              'y',              false),
  ('00000000-0000-4000-8000-00000000000a', 'command', '',                'y',              'c1',             false),
  -- Stale twin of kp under 'old' (scan holds kp under 'new'); case 3 keeps it by a plugin scope.
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  'old',             'kp',             'kp',             true),
  ('00000000-0000-4000-8000-00000000000a', 'skill',   'old',             'kp',             'kp-skill',       true),
  -- Stale twin of ex under '' (extra folder; scan holds ex under 'mk'); case 4 keeps it by extra_dirs.
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  '',                'ex',             'ex',             true),
  -- Standalone skill and MCP server, Not found: never pruned (plugin = '').
  ('00000000-0000-4000-8000-00000000000a', 'skill',   '',                '',               'technical-team', true),
  ('00000000-0000-4000-8000-00000000000a', 'mcp',     '',                '',               'kp',             true),
  -- Guard cases 6/7 only (names absent from the main scan, so cases 1-5 never prune them):
  -- dup = a present (missing = false) family under m1; case 6 scans dup under m1 AND m2.
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  'm1',              'dup',            'dup',            false),
  ('00000000-0000-4000-8000-00000000000a', 'command', 'm1',              'dup',            'dc',             false),
  -- np = a Not found family under m1; case 7 scans only non-plugin items (skill, mcp) of plugin np under m2.
  ('00000000-0000-4000-8000-00000000000a', 'plugin',  'm1',              'np',             'np',             true),
  ('00000000-0000-4000-8000-00000000000a', 'skill',   'm1',              'np',             'np-skill',       true),
  -- Other user: the same stale twin; A's Sync must never touch it.
  ('00000000-0000-4000-8000-00000000000b', 'plugin',  'technical-teams', 'technical-team', 'technical-team', true),
  ('00000000-0000-4000-8000-00000000000b', 'command', 'technical-teams', 'technical-team', 'feature',        true);

-- The scan every case sends: one family per plugin name (scan.ts after LFOLD-T4).
create temp table scan (items jsonb) on commit drop;
insert into scan values ('[
  {"type":"plugin",  "marketplace":"claude-plugins", "plugin":"technical-team", "name":"technical-team"},
  {"type":"command", "marketplace":"claude-plugins", "plugin":"technical-team", "name":"feature"},
  {"type":"plugin",  "marketplace":"new",            "plugin":"kp",             "name":"kp"},
  {"type":"plugin",  "marketplace":"mk",             "plugin":"ex",             "name":"ex"}
]'::jsonb);
grant select on scan to authenticated;

-- Result of the last Sync, read by the owner-side checks.
create temp table res (r jsonb) on commit drop;
grant insert, select, delete on res to authenticated;

-- One row per (user, marketplace, plugin, type, name) still present, as the owner sees them (no RLS).
create function pg_temp.has(u text, m text, p text, t text, n text) returns boolean
language sql as $$
  select exists (
    select 1 from public.library_items
     where user_id = ('00000000-0000-4000-8000-00000000000' || u)::uuid
       and marketplace = m and plugin = p and type = t and name = n)
$$;

create function pg_temp.check(ok boolean, label text) returns void
language plpgsql as $$
begin
  if ok is not true then
    raise exception 'FAIL %', label;
  end if;
  raise notice 'ok - %', label;
end;
$$;

-- Sync as user A.
create function pg_temp.sync_as_a(mark boolean, keep jsonb) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
  set local role authenticated;
  delete from pg_temp.res;
  insert into pg_temp.res select public.sync_library((select items from pg_temp.scan), mark, keep);
  reset role;
end;
$$;

-- Named tests (contract.accept names, LFOLD.json): each group starts with `test: <name>` and ends with
-- `ok - <name>`, printed only when every check of the group passed (any FAIL aborts the run).
do $$ begin raise notice 'test: prune deletes the superseded Not found family, keeps absent names, kept scopes, partial scans and other users'' rows'; end $$;

-- ---------------------------------------------------------------------------------------------------
-- Case 1 (AC24, RLS): full scan, no keep -> the stale technical-teams family is deleted, all else stays.
-- ---------------------------------------------------------------------------------------------------
savepoint case1;
select pg_temp.sync_as_a(true, '[]'::jsonb);
select pg_temp.check((select r ->> 'deleted' from pg_temp.res) = '5',
  'case 1: result reports deleted = 5 (technical-teams x2, kp x2, ex x1)');
select pg_temp.check(not pg_temp.has('a', 'technical-teams', 'technical-team', 'plugin', 'technical-team'),
  'case 1 AC24: stale plugin row deleted');
select pg_temp.check(not pg_temp.has('a', 'technical-teams', 'technical-team', 'command', 'feature'),
  'case 1 AC24: stale child command deleted with its plugin');
select pg_temp.check(not pg_temp.has('a', 'old', 'kp', 'skill', 'kp-skill')
                     and not pg_temp.has('a', '', 'ex', 'plugin', 'ex'),
  'case 1: other stale twins (old/kp, ""/ex) deleted when no scope keeps them');
select pg_temp.check(
  (select not missing from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a'
      and marketplace = 'claude-plugins' and type = 'plugin' and name = 'technical-team'),
  'case 1 AC24: the scanned family stays and is present');
select pg_temp.check(
  (select missing from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a'
      and marketplace = 'claude-plugins' and type = 'command' and name = 'old-cmd'),
  'case 1: removed command under the scanned key stays Not found (same key, not superseded)');
select pg_temp.check(
  (select bool_and(missing) and count(*) = 2 from public.library_items
    where user_id = '00000000-0000-4000-8000-00000000000a' and plugin = 'y'),
  'case 1 AC9: family of a name absent from the scan stays, Not found');
select pg_temp.check(pg_temp.has('a', '', '', 'skill', 'technical-team') and pg_temp.has('a', '', '', 'mcp', 'kp'),
  'case 1: standalone rows (plugin = "") never pruned');
select pg_temp.check(pg_temp.has('b', 'technical-teams', 'technical-team', 'plugin', 'technical-team')
                     and pg_temp.has('b', 'technical-teams', 'technical-team', 'command', 'feature'),
  'case 1 RLS: the other user''s identical stale rows untouched');
rollback to savepoint case1;

-- ---------------------------------------------------------------------------------------------------
-- Case 2 (partial scan): mark_missing = false -> nothing marked, nothing deleted.
-- ---------------------------------------------------------------------------------------------------
savepoint case2;
select pg_temp.sync_as_a(false, '[]'::jsonb);
select pg_temp.check(coalesce((select r ->> 'deleted' from pg_temp.res), '0') = '0',
  'case 2: truncated scan deletes nothing (deleted = 0)');
select pg_temp.check(pg_temp.has('a', 'technical-teams', 'technical-team', 'plugin', 'technical-team')
                     and pg_temp.has('a', 'technical-teams', 'technical-team', 'command', 'feature')
                     and pg_temp.has('a', 'old', 'kp', 'plugin', 'kp')
                     and pg_temp.has('a', '', 'ex', 'plugin', 'ex'),
  'case 2: every stale twin still stored');
rollback to savepoint case2;

-- ---------------------------------------------------------------------------------------------------
-- Case 3 (LIB-E22): a kept plugin scope protects rows of that plugin name under ANY marketplace.
-- ---------------------------------------------------------------------------------------------------
savepoint case3;
select pg_temp.sync_as_a(true, '[{"kind":"plugin","marketplace":"old","plugin":"kp"}]'::jsonb);
select pg_temp.check(pg_temp.has('a', 'old', 'kp', 'plugin', 'kp') and pg_temp.has('a', 'old', 'kp', 'skill', 'kp-skill'),
  'case 3: plugin scope with the same key keeps the twin family');
rollback to savepoint case3;

savepoint case3b;
select pg_temp.sync_as_a(true, '[{"kind":"plugin","marketplace":"new","plugin":"kp"}]'::jsonb);
select pg_temp.check(pg_temp.has('a', 'old', 'kp', 'plugin', 'kp') and pg_temp.has('a', 'old', 'kp', 'skill', 'kp-skill'),
  'case 3b: plugin scope of the same name under another key also keeps the twin family');
select pg_temp.check(not pg_temp.has('a', 'technical-teams', 'technical-team', 'plugin', 'technical-team'),
  'case 3b: a plugin scope protects only its own name');
rollback to savepoint case3b;

-- ---------------------------------------------------------------------------------------------------
-- Case 4 (LIB-E22): source scopes keep their rows (installed_plugins -> marketplace <> '', extra_dirs -> '').
-- ---------------------------------------------------------------------------------------------------
savepoint case4;
select pg_temp.sync_as_a(true, '[{"kind":"installed_plugins"}]'::jsonb);
select pg_temp.check(pg_temp.has('a', 'technical-teams', 'technical-team', 'plugin', 'technical-team')
                     and pg_temp.has('a', 'technical-teams', 'technical-team', 'command', 'feature')
                     and pg_temp.has('a', 'old', 'kp', 'plugin', 'kp'),
  'case 4: installed_plugins keep protects every marketplace <> "" twin');
select pg_temp.check(not pg_temp.has('a', '', 'ex', 'plugin', 'ex'),
  'case 4: installed_plugins keep does not protect the extra-folder twin');
rollback to savepoint case4;

savepoint case4b;
select pg_temp.sync_as_a(true, '[{"kind":"extra_dirs"}]'::jsonb);
select pg_temp.check(pg_temp.has('a', '', 'ex', 'plugin', 'ex'),
  'case 4b: extra_dirs keep protects the marketplace "" twin');
select pg_temp.check(not pg_temp.has('a', 'technical-teams', 'technical-team', 'plugin', 'technical-team'),
  'case 4b: extra_dirs keep does not protect marketplace twins');
rollback to savepoint case4b;

select pg_temp.check(true,
  'prune deletes the superseded Not found family, keeps absent names, kept scopes, partial scans and other users'' rows');

-- ---------------------------------------------------------------------------------------------------
-- Case 5: a second identical Sync deletes nothing more (idempotent), the 0002 result keys are kept.
-- ---------------------------------------------------------------------------------------------------
do $$ begin raise notice 'test: prune is idempotent and keeps the 0002 result keys'; end $$;
savepoint case5;
select pg_temp.sync_as_a(true, '[]'::jsonb);
select pg_temp.sync_as_a(true, '[]'::jsonb);
select pg_temp.check((select r ->> 'deleted' = '0' and r ->> 'upserted' = '4' and r ? 'marked_missing'
                        from pg_temp.res),
  'case 5: second Sync deletes 0; upserted / marked_missing still returned');
rollback to savepoint case5;
select pg_temp.check(true, 'prune is idempotent and keeps the 0002 result keys');

-- ---------------------------------------------------------------------------------------------------
-- Prune guards (F10): each case fails if its guard in the 0004 prune `delete` is removed.
-- ---------------------------------------------------------------------------------------------------
do $$ begin raise notice 'test: prune guards: a present same-name family and a non-plugin scan item never prune'; end $$;

-- Case 6 (guard `li.missing`): the same plugin name scanned under m1 and m2; the m1 family is present
-- (missing = false after the upsert), so it is not pruned although m2 holds the same name.
savepoint case6;
update pg_temp.scan set items = '[
  {"type":"plugin",  "marketplace":"m1", "plugin":"dup", "name":"dup"},
  {"type":"command", "marketplace":"m1", "plugin":"dup", "name":"dc"},
  {"type":"plugin",  "marketplace":"m2", "plugin":"dup", "name":"dup"}
]'::jsonb;
select pg_temp.sync_as_a(true, '[]'::jsonb);
select pg_temp.check(pg_temp.has('a', 'm1', 'dup', 'plugin', 'dup') and pg_temp.has('a', 'm1', 'dup', 'command', 'dc')
                     and pg_temp.has('a', 'm2', 'dup', 'plugin', 'dup'),
  'case 6 guard li.missing: a present (missing = false) same-name family is not deleted');
select pg_temp.check((select r ->> 'deleted' from pg_temp.res) = '0',
  'case 6 guard li.missing: deleted = 0');
rollback to savepoint case6;

-- Case 7 (guard `x.type = 'plugin'`): the scan holds only a skill and an MCP item of plugin np under m2,
-- no plugin row; a non-plugin item never supersedes, so the Not found np family under m1 stays.
savepoint case7;
update pg_temp.scan set items = '[
  {"type":"skill", "marketplace":"m2", "plugin":"np", "name":"np-skill"},
  {"type":"mcp",   "marketplace":"m2", "plugin":"np", "name":"np-mcp"}
]'::jsonb;
select pg_temp.sync_as_a(true, '[]'::jsonb);
select pg_temp.check(pg_temp.has('a', 'm1', 'np', 'plugin', 'np') and pg_temp.has('a', 'm1', 'np', 'skill', 'np-skill'),
  'case 7 guard x.type = plugin: a skill/mcp scan item of the same plugin name does not prune the family');
select pg_temp.check((select r ->> 'deleted' from pg_temp.res) = '0',
  'case 7 guard x.type = plugin: deleted = 0');
rollback to savepoint case7;

select pg_temp.check(true, 'prune guards: a present same-name family and a non-plugin scan item never prune');

do $$ begin raise notice 'library_sync_prune: all checks passed'; end $$;

rollback;
