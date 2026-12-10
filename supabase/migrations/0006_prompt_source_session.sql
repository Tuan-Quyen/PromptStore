-- 0006_prompt_source_session.sql — prompts.source_session_id links a prompt to the generator session that
-- saved it (story GLINK, AC3). Design: .team/system-design/generator-session-prompt-link.md § Contracts, § Data
-- and migrations. User decision 2026-12-10 "Duyệt, build đi".
--
-- EXPAND ONLY: one nullable column, no default, no backfill (contract.out). Existing rows read null.
--   - Same-owner composite FK (source_session_id, user_id) -> generator_sessions (id, user_id), the pattern of
--     prompts_category_fkey (0001): FK checks bypass RLS, so a one-column FK would let user B link to A's id.
--     Needs unique (id, user_id) on generator_sessions. `set null (source_session_id)` clears the link only,
--     never user_id; the prompt survives a session delete.
--   - One prompt per session: unique partial index on (user_id, source_session_id), 23505 on a second link.
--     Per user, not global: a global index let user B learn that A's session is linked (23505 before the
--     FK's 23503). The FK pins user_id to the session owner, so per-user unique = one prompt per session.
--     Serves the FK's on-delete lookup (both columns) and the dialog lookup (`source_session_id = $1` plus
--     the RLS `user_id = auth.uid()`).
--   - prompts_set_updated_at: `source_session_id` joins the ignored columns, so an unlink, relink or the
--     FK's set-null on session delete keeps updated_at (list order unchanged). Body otherwise identical to
--     0001, the only definition so far (0002/0003 did not redefine it; matches the hosted body, read-only
--     check 2026-12-10).
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004/0005). Never `supabase db push`: the remote history uses timestamp versions
-- that do not match 0001..0006 (see 0004's header). One transaction either way: an error leaves nothing changed.
-- Release order: apply BEFORE the build that sends source_session_id (GLINK-T2); that build's insert and
-- lookup name the column and fail with 42703/PGRST204 without it. Builds before T2 never name it and keep
-- working after 0006.
--
-- Target: Supabase Postgres >= 15 (`on delete set null (col)`), 0001..0005 applied. Hosted is 17.
--
-- Locks and duration (real size, hosted read-only count 2026-12-10: 27 prompts, 27 generator_sessions; one user):
--   1. generator_sessions add unique (id, user_id): ACCESS EXCLUSIVE on generator_sessions while the index
--      builds, ms. Blocks session reads/writes (History, generator) for those ms.
--   2. prompts add column uuid null, no default: ACCESS EXCLUSIVE on prompts, catalog-only, no rewrite, ms.
--   3. add FK: SHARE ROW EXCLUSIVE on prompts and generator_sessions; validation scans prompts whose
--      values are all null, ms. Blocks writes (not reads) of both tables.
--   4. create unique index (not CONCURRENTLY: inside the transaction; fine at this size): SHARE on prompts,
--      ms. Blocks prompt writes.
--   5. create or replace function: pg_proc row only, no table lock.
--   Locks from 1-4 are held until commit (whole file: well under 1 s). lock_timeout 5 s: if a long
--   transaction holds a table, the migration fails fast instead of queueing every read behind it; rerun.
--
-- Rollback: supabase/rollback/0006_prompt_source_session.down.sql (drops the column, index, FK and
-- generator_sessions constraint; restores the 0001 trigger body; every stored link is lost).
--
-- Tests: supabase/tests/prompt_source_session.sql (local/throwaway DB only); after apply, `npm run test:live`
-- ('schema: migration 0006 applied' and the prompts.source_session_id case in supabase/tests/rls.live.test.ts).

set local lock_timeout = '5s';

-- 1. Target of the same-owner composite FK.
alter table public.generator_sessions
  add constraint generator_sessions_id_user_id_key unique (id, user_id);

-- 2. The link column.
alter table public.prompts
  add column source_session_id uuid null;

-- 3. Same-owner FK; a session delete clears only the link.
alter table public.prompts
  add constraint prompts_source_session_fkey foreign key (source_session_id, user_id)
    references public.generator_sessions (id, user_id) on delete set null (source_session_id);

-- 4. One prompt per session, scoped to the owner (no cross-user existence leak); lookup and FK index.
create unique index prompts_source_session_id_key
  on public.prompts (user_id, source_session_id) where source_session_id is not null;

-- 5. updated_at for prompts: organising (is_favorite, category_id) and linking (source_session_id) keep the
-- old value; any other changed column bumps it (spec-8). search_text is generated after BEFORE triggers.
create or replace function public.prompts_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['is_favorite', 'category_id', 'source_session_id', 'updated_at', 'search_text'];
begin
  if (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;
