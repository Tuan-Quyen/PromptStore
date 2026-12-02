-- 0001_init.sql — Prompt Store initial schema (PROM-AC54).
-- Design: .team/system-design/prompt-store.md § Data and migrations, ADR-0005.
--
-- Target: Supabase Postgres >= 15 (uses `on delete set null (column)` on composite foreign keys).
-- Apply: Supabase SQL editor (paste the whole file, Run) or `supabase db push`. The user applies it; it
-- runs as one transaction (one multi-statement query / one CLI migration), so a failure leaves nothing.
--
-- Edited in place before first apply (fix-i3-i5 / I5): categories_protect_system now also fires on
-- INSERT and rejects a client-inserted is_system row; ensure_default_categories() became SECURITY
-- DEFINER so it is the only path that creates "Other". Never applied anywhere, so no new migration.
--
-- Locks and duration: greenfield project, all tables are new and empty. CREATE TABLE / INDEX / POLICY
-- take locks only on the new objects; nothing existing is blocked. Runs in well under a second.
-- Only existing object touched: auth.users is referenced by foreign keys (SHARE ROW EXCLUSIVE on
-- auth.users for the instant each FK is added; blocks concurrent writes to auth.users for milliseconds).
--
-- Rollback (manual, SQL editor; DESTROYS all prompt store data, so only on a project with no real data):
--   drop function if exists public.ensure_default_categories();
--   drop table if exists public.generator_sessions;
--   drop table if exists public.prompts;
--   drop table if exists public.categories;
--   drop function if exists public.reassign_to_other();
--   drop function if exists public.protect_system_category();
--   drop function if exists public.prompts_set_updated_at();
--   drop function if exists public.set_updated_at();
-- (Policies, triggers and indexes go with their tables.)
--
-- R2 — manual check that the category triggers do not block deleting a user (no service-role key in
-- the repo, so `npm run test:live` cannot do this):
--   1. Dashboard > Authentication > Users > Add user: a throwaway user (not the admin, not a live-test user).
--   2. Sign in once as that user (e.g. the app login, or set it as LIVE_TEST_USER_B temporarily) so
--      ensure_default_categories() creates its 6 categories incl. "Other"; optionally add a prompt.
--   3. SQL editor: select count(*) from public.categories where user_id = '<uuid>';  -- expect 6
--   4. Dashboard > Authentication > Users > the user > Delete user. Expect success (no
--      `system_category_protected` error).
--   5. SQL editor: repeat step 3 and the same for public.prompts / public.generator_sessions; expect 0.
--   If step 4 fails with `system_category_protected`, auth.uid() is not null in the cascade: report it.

-- ---------------------------------------------------------------------------------------------------
-- Shared trigger function: bump updated_at on every update.
-- ---------------------------------------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target of the same-owner composite foreign key from prompts.
  constraint categories_id_user_id_key unique (id, user_id)
);

-- Duplicate names rejected case-insensitively after trim (PROM-AC20, PROM-E10): error 23505.
create unique index categories_user_name_key on public.categories (user_id, lower(btrim(name)));
-- One system ("Other") row per user (ADR-0005).
create unique index categories_one_system_per_user on public.categories (user_id) where is_system;

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------------
-- prompts
-- ---------------------------------------------------------------------------------------------------
create table public.prompts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid null,
  kind text not null default 'prompt' check (kind in ('prompt', 'set', 'skill', 'plugin', 'mcp')),
  title text not null check (char_length(btrim(title)) >= 1 and char_length(title) <= 200),
  description text not null default '' check (char_length(description) <= 500),
  content text not null check (char_length(btrim(content)) >= 1 and char_length(content) <= 100000),
  files jsonb not null default '{}'::jsonb check (jsonb_typeof(files) = 'object'),
  is_template boolean not null default false,
  is_favorite boolean not null default false,
  source_template_id uuid null,
  search_text text generated always as (lower(title || ' ' || content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prompts_id_user_id_key unique (id, user_id),
  -- Same-owner FKs: a prompt can only point at its own user's category / template. FK checks bypass
  -- RLS, so a plain FK would let user B attach rows to user A's ids (error 23503 instead).
  -- `set null (col)` clears only the reference, never user_id (backstop for PROM-E11, PROM-AC13).
  constraint prompts_category_fkey foreign key (category_id, user_id)
    references public.categories (id, user_id) on delete set null (category_id),
  constraint prompts_source_template_fkey foreign key (source_template_id, user_id)
    references public.prompts (id, user_id) on delete set null (source_template_id)
);

-- List order: starred first, then newest edit (PROM-AC16).
create index prompts_user_favorite_updated_idx
  on public.prompts (user_id, is_favorite desc, updated_at desc);
-- FK lookups: category reassign/delete and template delete.
create index prompts_category_id_idx on public.prompts (category_id);
create index prompts_source_template_id_idx on public.prompts (source_template_id);

-- updated_at for prompts: organising (is_favorite and/or category_id only) keeps the old value, so a
-- star toggle (PROM-AC16) or a category-delete move (PROM-AC22) does not reorder the list; any other
-- changed column bumps it (spec-8). search_text is generated after BEFORE triggers, so it is ignored.
create function public.prompts_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['is_favorite', 'category_id', 'updated_at', 'search_text'];
begin
  if (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger prompts_set_updated_at
  before update on public.prompts
  for each row execute function public.prompts_set_updated_at();

-- ---------------------------------------------------------------------------------------------------
-- Category invariants (ADR-0005). Both triggers skip when auth.uid() is null: the cascade from
-- auth.users (Dashboard user delete) runs without a user JWT and must not be blocked (R2).
-- Trigger order is alphabetical: categories_protect_system fires before categories_reassign_to_other.
-- INSERT (I5): a client (role anon/authenticated) may never create a system row. The only creator is
-- ensure_default_categories(), SECURITY DEFINER, whose statements run as the function owner, so
-- current_user is not a client role there. A client cannot switch to that role (no membership), so the
-- exemption cannot be forged; a session GUC flag could be set by any role, so it is not used.
-- ---------------------------------------------------------------------------------------------------
create function public.protect_system_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.is_system and current_user in ('anon', 'authenticated') then
        raise exception 'system_category_protected'
          using errcode = 'P0001', hint = 'Only ensure_default_categories() creates the system category.';
      end if;
    elsif tg_op = 'DELETE' then
      if old.is_system then
        raise exception 'system_category_protected'
          using errcode = 'P0001', hint = 'The system category "Other" cannot be deleted.';
      end if;
    elsif new.is_system is distinct from old.is_system
       or (old.is_system and new.name is distinct from old.name) then
      raise exception 'system_category_protected'
        using errcode = 'P0001', hint = 'The system category "Other" cannot be renamed or changed.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger categories_protect_system
  before insert or update or delete on public.categories
  for each row execute function public.protect_system_category();

-- Deleting a non-system category moves its prompts to the user's "Other" in the same transaction
-- (PROM-AC22). Runs as the caller, under RLS. If the user has no "Other", the subquery is null and the
-- prompts end without a category (PROM-E11), same as the FK backstop.
create function public.reassign_to_other()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not old.is_system then
    update public.prompts
       set category_id = (
             select c.id
               from public.categories c
              where c.user_id = old.user_id
                and c.is_system
           )
     where category_id = old.id
       and user_id = old.user_id;
  end if;
  return old;
end;
$$;

create trigger categories_reassign_to_other
  before delete on public.categories
  for each row execute function public.reassign_to_other();

-- ---------------------------------------------------------------------------------------------------
-- generator_sessions
-- ---------------------------------------------------------------------------------------------------
create table public.generator_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  intent text not null check (char_length(btrim(intent)) >= 1 and char_length(intent) <= 4000),
  output_type text not null check (output_type in ('prompt', 'set', 'skill', 'plugin', 'mcp')),
  status text not null default 'clarifying'
    check (status in ('clarifying', 'generating', 'ready', 'error', 'canceled')),
  messages jsonb not null default '[]'::jsonb check (jsonb_typeof(messages) = 'array'),
  claude_session_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- History page order (PROM-AC60).
create index generator_sessions_user_updated_idx
  on public.generator_sessions (user_id, updated_at desc);

create trigger generator_sessions_set_updated_at
  before update on public.generator_sessions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------------
-- Row level security (PROM-AC8): owner-only, authenticated only, no anon policy.
-- ---------------------------------------------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.prompts enable row level security;
alter table public.generator_sessions enable row level security;

create policy categories_select on public.categories
  for select to authenticated using ((select auth.uid()) = user_id);
create policy categories_insert on public.categories
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy categories_update on public.categories
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy categories_delete on public.categories
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy prompts_select on public.prompts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy prompts_insert on public.prompts
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy prompts_update on public.prompts
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy prompts_delete on public.prompts
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy generator_sessions_select on public.generator_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy generator_sessions_insert on public.generator_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy generator_sessions_update on public.generator_sessions
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy generator_sessions_delete on public.generator_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------------------------------
-- RPC: default categories at login (PROM-AC19, user decision Q3; the "seed" of PROM-AC54).
-- Inserts only when the user has no category. Concurrent calls: both may pass `not exists`, the second
-- then waits on the unique indexes and `on conflict do nothing` skips every row, so each default
-- exists exactly once.
-- SECURITY DEFINER (I5): runs as the owner so protect_system_category() lets it insert "Other" while a
-- client insert with is_system is rejected. It bypasses RLS, so it touches only rows with
-- user_id = auth.uid() (from the caller's JWT) and does nothing when auth.uid() is null.
-- ---------------------------------------------------------------------------------------------------
create function public.ensure_default_categories()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.categories (user_id, name, is_system)
  select (select auth.uid()), d.name, d.is_system
    from (values
      ('Engineer', false),
      ('Research', false),
      ('Marketing', false),
      ('Video', false),
      ('Writing', false),
      ('Other', true)
    ) as d (name, is_system)
   where (select auth.uid()) is not null
     and not exists (
       select 1 from public.categories c where c.user_id = (select auth.uid())
     )
  on conflict do nothing;
$$;

revoke execute on function public.ensure_default_categories() from public, anon;
grant execute on function public.ensure_default_categories() to authenticated;
