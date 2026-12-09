-- 0004_library_sync_prune.down.sql — rollback of 0004: restores the 0002 body of public.sync_library.
-- Manual only (Supabase SQL editor, whole file, Run), after an explicit user OK; no agent applies it.
-- Lives in supabase/rollback/, not migrations/: the CLI would take a <number>_<name>.sql there as a migration.
-- Same signature, so every app build keeps working (result loses the `deleted` key, which no client reads).
-- Rows already pruned are NOT restored; the next complete Sync re-creates any item still on disk.
-- Locks: create or replace updates the function's pg_proc row in place (row-level lock on that catalog row,
-- no ACCESS EXCLUSIVE), a few ms; no table lock.
-- Body below = supabase/migrations/0002_library_catalog.sql step 6, verbatim except `or replace`.

create or replace function public.sync_library(items jsonb, mark_missing boolean, keep jsonb)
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
