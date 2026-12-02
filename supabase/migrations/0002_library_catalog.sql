-- 0002_library_catalog.sql — Library catalog, prompt refs, fresh start (LIB-AC5, AC6, AC26, AC27, AC28, E22).
-- Design: .team/system-design/library-catalog.md § Data and migrations, ADR-0007.
--
-- DESTRUCTIVE: step 1 deletes EVERY row of public.prompts and public.generator_sessions for ALL users
-- (user decision 2026-12-02: fresh start, no backup). Categories are untouched.
-- Apply only after a separate, explicit user OK at release (the design approval is not that OK). No
-- agent applies this file. Apply it the same way 0001 went in: Supabase SQL editor (paste the whole
-- file, Run) or `supabase db push`. No explicit begin/commit: either way runs as one transaction, so any
-- error leaves nothing changed. Release order: stop the app -> apply 0002 -> start the new build (the old
-- build breaks on 0002, the new build breaks without it; not expand/contract on purpose, ADR-0007).
--
-- Target: Supabase Postgres >= 15, 0001_init.sql applied.
--
-- Locks and duration (real size [assumed]: one user, <= hundreds of prompts/sessions):
--   1. truncate prompts, generator_sessions: ACCESS EXCLUSIVE on both until commit (< 1 s).
--   2. create function library_refs_valid: no table lock.
--   3. alter prompts (check, drop files, add refs): ACCESS EXCLUSIVE on prompts; table already empty, ms.
--   4. alter generator_sessions (check, default, add library_items): ACCESS EXCLUSIVE; empty, ms.
--   5. create table library_items: new object; SHARE ROW EXCLUSIVE on auth.users while the FK is added
--      (blocks concurrent writes to auth.users for ms).
--   6. create function sync_library: no table lock.
--   Readers/writers of prompts/generator_sessions wait until commit; the app is stopped anyway.
--
-- Rollback (manual, SQL editor). Restores the 0001 schema, NEVER the wiped rows. Drops all Library rows
-- and all refs. If 0002 went in via `supabase db push`, also delete its schema_migrations row.
--   drop function if exists public.sync_library(jsonb, boolean, jsonb);
--   drop table if exists public.library_items;
--   alter table public.generator_sessions drop column if exists library_items;
--   alter table public.generator_sessions alter column output_type drop default;
--   alter table public.generator_sessions drop constraint generator_sessions_output_type_check;
--   alter table public.generator_sessions add constraint generator_sessions_output_type_check
--     check (output_type in ('prompt', 'set', 'skill', 'plugin', 'mcp'));
--   alter table public.prompts drop column if exists refs;
--   alter table public.prompts add column files jsonb not null default '{}'::jsonb
--     constraint prompts_files_check check (jsonb_typeof(files) = 'object');
--   alter table public.prompts drop constraint prompts_kind_check;
--   alter table public.prompts add constraint prompts_kind_check
--     check (kind in ('prompt', 'set', 'skill', 'plugin', 'mcp'));
--   drop function if exists public.library_refs_valid(jsonb, integer, boolean);
--   -- only after `supabase db push`:
--   -- delete from supabase_migrations.schema_migrations where version = '0002';
--
-- Verification status: up -> down -> up NOT run (no scratch Postgres: no supabase CLI/psql, Docker daemon
-- off). Post-apply checks: .team/system-design/library-catalog.md "Wipe gate" step 4, `npm run test:live`.
--
-- Name rule used below = shared/library.ts:LIBRARY_NAME: ASCII letter/digit first, then [A-Za-z0-9._:@-],
-- at most 128 chars.

-- ---------------------------------------------------------------------------------------------------
-- 1. Wipe (LIB-AC26). TRUNCATE ignores RLS: it empties every user's rows.
-- ---------------------------------------------------------------------------------------------------
truncate table public.generator_sessions, public.prompts;

-- ---------------------------------------------------------------------------------------------------
-- 2. Shape check for prompts.refs and generator_sessions.library_items.
-- An array of at most max_len objects with exactly the keys type, plugin, name (+ description when
-- with_description): type in command/skill/mcp, plugin '' or a Library name, name a Library name,
-- description null or a string <= 500 chars; no two entries with the same identity (type, plugin, name).
-- plpgsql (not sql) so the checks run in a fixed order and never call a jsonb function on the wrong type.
-- ---------------------------------------------------------------------------------------------------
create function public.library_refs_valid(r jsonb, max_len integer, with_description boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  name_re constant text := '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$';
  want_keys text[];
  e jsonb;
  seen text[] := '{}';
  ident text;
begin
  if r is null or jsonb_typeof(r) <> 'array' or jsonb_array_length(r) > max_len then
    return false;
  end if;

  want_keys := case when with_description
                    then array['description', 'name', 'plugin', 'type']
                    else array['name', 'plugin', 'type'] end;

  for e in select v from jsonb_array_elements(r) as t (v) loop
    if jsonb_typeof(e) <> 'object' then
      return false;
    end if;
    if array(select k from jsonb_object_keys(e) as o (k) order by k) <> want_keys then
      return false;
    end if;
    if jsonb_typeof(e -> 'type') <> 'string'
       or jsonb_typeof(e -> 'plugin') <> 'string'
       or jsonb_typeof(e -> 'name') <> 'string' then
      return false;
    end if;
    if e ->> 'type' not in ('command', 'skill', 'mcp')
       or not (e ->> 'name' ~ name_re)
       or not (e ->> 'plugin' = '' or e ->> 'plugin' ~ name_re) then
      return false;
    end if;
    if with_description
       and jsonb_typeof(e -> 'description') <> 'null'
       and (jsonb_typeof(e -> 'description') <> 'string' or char_length(e ->> 'description') > 500) then
      return false;
    end if;
    -- '/' never occurs in a Library name, so the joined key is unambiguous.
    ident := (e ->> 'type') || '/' || (e ->> 'plugin') || '/' || (e ->> 'name');
    if ident = any (seen) then
      return false;
    end if;
    seen := seen || ident;
  end loop;

  return true;
end;
$$;

-- Default EXECUTE grant kept on purpose: the table checks run it as the writing role (authenticated,
-- service_role); it is pure and reads no table, so exposing it as an RPC leaks nothing.

-- ---------------------------------------------------------------------------------------------------
-- 3. prompts: kind fixed to 'prompt', files dropped, refs added (LIB-AC16, AC26).
-- prompts_set_updated_at is unchanged: a refs change bumps updated_at like any content edit.
-- ---------------------------------------------------------------------------------------------------
alter table public.prompts drop constraint prompts_kind_check;
alter table public.prompts add constraint prompts_kind_check check (kind = 'prompt');
alter table public.prompts drop column files;
alter table public.prompts add column refs jsonb not null default '[]'::jsonb
  constraint prompts_refs_check check (public.library_refs_valid(refs, 50, false));

-- ---------------------------------------------------------------------------------------------------
-- 4. generator_sessions: output_type fixed to 'prompt', Library item snapshot added (LIB-AC21, AC26).
-- ---------------------------------------------------------------------------------------------------
alter table public.generator_sessions drop constraint generator_sessions_output_type_check;
alter table public.generator_sessions
  add constraint generator_sessions_output_type_check check (output_type = 'prompt');
alter table public.generator_sessions alter column output_type set default 'prompt';
alter table public.generator_sessions add column library_items jsonb not null default '[]'::jsonb
  constraint generator_sessions_library_items_check
  check (public.library_refs_valid(library_items, 10, true));

-- ---------------------------------------------------------------------------------------------------
-- 5. library_items (BR-2, LIB-AC5, AC6, AC27, AC28).
-- details holds metadata only (origin, source, version, scopes, projects; Zod-checked in the app);
-- the key check is a backstop so secrets-bearing keys never land here (LIB-AC3).
-- ---------------------------------------------------------------------------------------------------
create table public.library_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null check (type in ('plugin', 'command', 'skill', 'mcp')),
  marketplace text not null default ''
    check (marketplace = '' or marketplace ~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$'),
  plugin text not null default ''
    check (plugin = '' or plugin ~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$'),
  name text not null check (name ~ '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$'),
  description text null check (char_length(description) <= 500),
  transport text null check (transport in ('http', 'sse', 'stdio')),
  details jsonb not null default '{}'::jsonb
    check (
      jsonb_typeof(details) = 'object'
      and octet_length(details::text) <= 16384
      and not (details ?| array['url', 'command', 'args', 'env', 'headers'])
    ),
  missing boolean not null default false,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A plugin row names itself; a command always belongs to a plugin.
  constraint library_items_plugin_shape_check check (type <> 'plugin' or plugin = name),
  constraint library_items_command_shape_check check (type <> 'command' or plugin <> ''),
  -- Identity (LIB-AC5). Column order lets this one index serve the user list and the plugin-family
  -- delete `where marketplace = $m and plugin = $p` (LIB-AC28); no other index.
  constraint library_items_identity_key unique (user_id, marketplace, plugin, type, name)
);

create trigger library_items_set_updated_at
  before update on public.library_items
  for each row execute function public.set_updated_at();

alter table public.library_items enable row level security;

create policy library_items_select on public.library_items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy library_items_insert on public.library_items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy library_items_update on public.library_items
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy library_items_delete on public.library_items
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.library_items to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- 6. RPC sync_library(items, mark_missing, keep) -> { upserted, marked_missing } (LIB-AC5, AC6, E14, E22).
-- SECURITY INVOKER: RLS applies; user_id is always auth.uid(), never input. One call = one transaction:
-- any error rolls back every upsert and mark (E14).
-- items: array (<= 500, <= 4 MB) of objects; keys read: type, marketplace, plugin, name, description,
--   transport, details (others ignored; null marketplace/plugin -> '', null details -> {}). Field errors
--   surface from the table checks (23514 / 23502).
-- mark_missing: true -> the caller's rows absent from items and protected by no keep scope get
--   missing = true. The client passes `not truncated`.
-- keep: array (<= 100) of skipped-source scopes; their rows are never marked (S1, E22):
--   {kind:'plugin', marketplace, plugin}  -> marketplace = m and plugin = p
--   {kind:'installed_plugins'}            -> marketplace <> ''
--   {kind:'extra_dirs'}                   -> marketplace = '' and plugin <> ''
--   {kind:'user_skills'}                  -> type = 'skill' and plugin = ''
--   {kind:'claude_json'}                  -> type = 'mcp' and plugin = ''
--   {kind:'none'}                         -> nothing
-- Errors: not_authenticated 42501; invalid_items, too_many_items, payload_too_large, duplicate_item,
--   invalid_keep 22023.
-- ---------------------------------------------------------------------------------------------------
create function public.sync_library(items jsonb, mark_missing boolean, keep jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  name_re constant text := '^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$';
  k jsonb;
  n_upserted integer := 0;
  n_marked integer := 0;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- items
  if items is null or jsonb_typeof(items) <> 'array' or mark_missing is null then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  if jsonb_array_length(items) > 500 then
    raise exception 'too_many_items' using errcode = '22023';
  end if;
  if octet_length(items::text) > 4194304 then
    raise exception 'payload_too_large' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(items) as t (v) where jsonb_typeof(t.v) <> 'object') then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(items) as x (type text, marketplace text, plugin text, name text)
     group by x.type, coalesce(x.marketplace, ''), coalesce(x.plugin, ''), x.name
    having count(*) > 1
  ) then
    raise exception 'duplicate_item' using errcode = '22023';
  end if;

  -- keep (checked on every call, also when mark_missing is false)
  if keep is null or jsonb_typeof(keep) <> 'array' or jsonb_array_length(keep) > 100 then
    raise exception 'invalid_keep' using errcode = '22023';
  end if;
  for k in select v from jsonb_array_elements(keep) as t (v) loop
    if jsonb_typeof(k) <> 'object' or jsonb_typeof(k -> 'kind') is distinct from 'string' then
      raise exception 'invalid_keep' using errcode = '22023';
    end if;
    if k ->> 'kind' = 'plugin' then
      if array(select o.key from jsonb_object_keys(k) as o (key) order by o.key)
           <> array['kind', 'marketplace', 'plugin']
         or jsonb_typeof(k -> 'marketplace') <> 'string'
         or jsonb_typeof(k -> 'plugin') <> 'string'
         or not (k ->> 'marketplace' = '' or k ->> 'marketplace' ~ name_re)
         or not (k ->> 'plugin' ~ name_re) then
        raise exception 'invalid_keep' using errcode = '22023';
      end if;
    elsif k ->> 'kind' not in ('installed_plugins', 'extra_dirs', 'user_skills', 'claude_json', 'none')
          or (select count(*) from jsonb_object_keys(k)) <> 1 then
      raise exception 'invalid_keep' using errcode = '22023';
    end if;
  end loop;

  -- Upsert in identity order: a fixed lock order, so two concurrent syncs (two tabs) cannot deadlock.
  with input as (
    select x.type,
           coalesce(x.marketplace, '') as marketplace,
           coalesce(x.plugin, '') as plugin,
           x.name,
           x.description,
           x.transport,
           coalesce(x.details, '{}'::jsonb) as details
      from jsonb_to_recordset(items) as x (
             type text, marketplace text, plugin text, name text,
             description text, transport text, details jsonb)
  ),
  upserted as (
    insert into public.library_items as li
           (user_id, type, marketplace, plugin, name, description, transport, details, missing, last_seen_at)
    select uid, i.type, i.marketplace, i.plugin, i.name, i.description, i.transport, i.details, false, now()
      from input i
     order by i.marketplace, i.plugin, i.type, i.name
    on conflict on constraint library_items_identity_key do update
       set description = excluded.description,
           transport = excluded.transport,
           details = excluded.details,
           missing = false,
           last_seen_at = now()
    returning 1
  )
  select count(*) into n_upserted from upserted;

  -- Mark missing: own rows not in this scan (anti-join) and outside every skipped scope (AC6, E22).
  if mark_missing then
    with marked as (
      update public.library_items as li
         set missing = true
       where li.user_id = uid
         and not li.missing
         and not exists (
           select 1
             from jsonb_to_recordset(items) as x (type text, marketplace text, plugin text, name text)
            where x.type = li.type
              and coalesce(x.marketplace, '') = li.marketplace
              and coalesce(x.plugin, '') = li.plugin
              and x.name = li.name
         )
         and not exists (
           select 1
             from jsonb_array_elements(keep) as s (v)
            where (s.v ->> 'kind' = 'plugin'
                   and li.marketplace = s.v ->> 'marketplace' and li.plugin = s.v ->> 'plugin')
               or (s.v ->> 'kind' = 'installed_plugins' and li.marketplace <> '')
               or (s.v ->> 'kind' = 'extra_dirs' and li.marketplace = '' and li.plugin <> '')
               or (s.v ->> 'kind' = 'user_skills' and li.type = 'skill' and li.plugin = '')
               or (s.v ->> 'kind' = 'claude_json' and li.type = 'mcp' and li.plugin = '')
         )
      returning 1
    )
    select count(*) into n_marked from marked;
  end if;

  return jsonb_build_object('upserted', n_upserted, 'marked_missing', n_marked);
end;
$$;

revoke execute on function public.sync_library(jsonb, boolean, jsonb) from public, anon;
grant execute on function public.sync_library(jsonb, boolean, jsonb) to authenticated;
