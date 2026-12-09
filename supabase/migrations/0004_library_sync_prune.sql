-- 0004_library_sync_prune.sql — sync_library prunes superseded "Not found" plugin families (LFOLD-AC24, AC9, AC25).
-- Design: .team/system-design/library-folder-picker.md § Data and migrations, ADR-0013. User decision
-- 2026-12-09 "Q2: B: Sync tự xoá".
--
-- FUNCTION ONLY, no table change. `create or replace` of public.sync_library(jsonb, boolean, jsonb): same
-- signature, same checks, upsert and mark as 0002, plus one prune step and a `deleted` key in the result.
-- The prune DELETES rows; they are catalog rows only, re-created by the next Sync if the item comes back.
--
-- APPLIED on the hosted project on 2026-12-09, at the user's instruction, through the Supabase connector's
-- apply_migration under the name `library_sync_prune` (remote version 20261209083527). Do not apply it again.
-- The remote migration history uses timestamp versions that do not match the local 0001..0004 file names,
-- so `supabase db push` must NOT be used with this repo as it stands: it refuses on the history mismatch,
-- or, after a wrong `migration repair`, re-runs 0001/0002, and 0002 truncates prompts.
-- One statement (+ grants), atomic either way.
-- Release order: apply AFTER the new app build (scan.ts after LFOLD-T4) is running. The RPC arguments are the
-- same before and after (AC25), but an OLD build still sends both same-name copies of a plugin, the enabled
-- one and a disabled one under another marketplace; with 0004 applied the disabled copy's family, once Not
-- found, is pruned as "superseded" on the next complete Sync (a catalog row only, re-created when it is
-- scanned again). New build + 0002 body: twins just stay "Not found" until 0004. The client's result schema
-- (src/features/library/api.ts:syncResultSchema) is a non-strict z.object: the `deleted` key is ignored.
--
-- Target: Supabase Postgres >= 15, 0002_library_catalog.sql applied.
--
-- Locks and duration (real size [assumed]: one user, <= a few thousand library_items rows):
--   1. create or replace function: updates the function's pg_proc row in place (row-level lock on that
--      catalog row, no ACCESS EXCLUSIVE), a few ms. A Sync running at that moment finishes on the old body;
--      no table lock, no library_items row touched by the migration itself.
--   At run time (each Sync call, inside its one transaction): the prune `delete` takes ROW EXCLUSIVE on
--   library_items and row locks on the pruned rows only; it scans the caller's rows via the
--   library_items_identity_key prefix (user_id). Other users are never blocked.
--
-- Rollback: supabase/rollback/0004_library_sync_prune.down.sql (kept out of migrations/ so the CLI never
-- takes it for a migration; restores the 0002 body; deleted rows are
-- NOT restored, the next Sync re-creates any item still on disk).
--
-- Tests: supabase/tests/library_sync_prune.sql (local/throwaway DB only).

-- ---------------------------------------------------------------------------------------------------
-- RPC sync_library(items, mark_missing, keep) -> { upserted, marked_missing, deleted }
-- Unchanged from 0002 (see its header for items / keep / errors) except step "Prune":
-- only when mark_missing is true (complete scan), after marking, delete the caller's rows li where
--   li.missing and li.plugin <> ''                                  (a Not found plugin-family row)
--   and items hold a type 'plugin' row named li.plugin under another marketplace (the superseding copy)
--   and no keep scope covers li, a {kind:'plugin'} scope counting for its plugin name under ANY marketplace.
-- One statement: a family's plugin row and children go together. Standalone rows (plugin = '') never go.
-- marked_missing still counts rows marked in this call, including those then pruned.
-- ---------------------------------------------------------------------------------------------------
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
  n_deleted integer := 0;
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

    -- Prune (LFOLD-AC24): Not found families superseded by the same plugin name under another marketplace.
    -- user_skills / claude_json scopes only cover plugin = '' rows, which are never pruned anyway.
    with pruned as (
      delete from public.library_items as li
       where li.user_id = uid
         and li.missing
         and li.plugin <> ''
         and exists (
           select 1
             from jsonb_to_recordset(items) as x (type text, marketplace text, plugin text)
            where x.type = 'plugin'
              and coalesce(x.plugin, '') = li.plugin
              and coalesce(x.marketplace, '') <> li.marketplace
         )
         and not exists (
           select 1
             from jsonb_array_elements(keep) as s (v)
            where (s.v ->> 'kind' = 'plugin' and li.plugin = s.v ->> 'plugin')
               or (s.v ->> 'kind' = 'installed_plugins' and li.marketplace <> '')
               or (s.v ->> 'kind' = 'extra_dirs' and li.marketplace = '')
         )
      returning 1
    )
    select count(*) into n_deleted from pruned;
  end if;

  return jsonb_build_object('upserted', n_upserted, 'marked_missing', n_marked, 'deleted', n_deleted);
end;
$$;

revoke execute on function public.sync_library(jsonb, boolean, jsonb) from public, anon;
grant execute on function public.sync_library(jsonb, boolean, jsonb) to authenticated;
