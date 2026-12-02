Result: root cause found (FK hypothesis refuted; rows come from the 0002-only test)

# db-fk-owner — debug

> **T2 only**. Owner: **team-debugger**.

## Symptom
- `npm run test:live` ran once against live `rsetnjrezaelktsptxqt` on 2026-12-02 by accident; afterwards 2 prompts `title='x', content='x'` (test user, 08:55 UTC) existed (since deleted).
- Assumed cause: B's insert in 'isolation: B cannot point its prompt at A category or template (same-owner FK)' (`supabase/tests/rls.live.test.ts:222-234`) was accepted.

## Reproduction
- No live write allowed (user decision 2026-12-02: read-only SELECTs only), so proven from live catalog + test control flow. Live catalog queries:
```
pg_constraint prompts_category_fkey        FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id) ON DELETE SET NULL (category_id)  confmatchtype=s, validated
pg_constraint prompts_source_template_fkey FOREIGN KEY (source_template_id, user_id) REFERENCES prompts(id, user_id) ON DELETE SET NULL (source_template_id)
pg_trigger    RI_FKey_check_ins for both FKs on prompts: tgenabled=O
columns       prompts.user_id NOT NULL DEFAULT auth.uid(); category_id, source_template_id nullable, no default
pg_trigger    prompts has only prompts_set_updated_at (BEFORE UPDATE); no BEFORE INSERT trigger can rewrite user_id/category_id
pg_policies   prompts_insert TO authenticated WITH CHECK ((select auth.uid()) = user_id)
pg_constraint prompts_kind_check CHECK (kind = ANY (ARRAY['prompt','set','skill','plugin','mcp']))   <- 0001 shape, not 0002's (kind = 'prompt')
columns       prompts.files exists; prompts.refs does not exist
schema_migrations  20261202050445 init contains prompts_category_fkey (statements match repo 0001)
```

## Root cause
- The FK is NOT broken: live matches `supabase/migrations/0001_init.sql:98-101`. B's insert has user_id=B (NOT NULL default), so MATCH SIMPLE checks the full pair (A_category, B) -> no match -> 23503. The FK test inserts no row.
- The stray rows come from 'fresh schema: retired kinds ... rejected (LIB-AC26)' (`rls.live.test.ts:333-336`), which needs 0002 (`0002_library_catalog.sql:123-124` narrows kind to 'prompt') but live only has 0001: B's first insert `{title:'x', content:'x', kind:'skill'}` passes live `prompts_kind_check` and is committed; the `expect(...).toBe('23514')` throws, the `it` stops, and the row is never added to `created.prompts`, so afterAll does not delete it.

Evidence (other title 'x' inserts ruled out):
- `:191` AC8 insert sets `user_id: userA` as B -> fails `prompts_insert` WITH CHECK (42501); anon has no policy.
- `:226`/`:231` FK test -> 23503 per catalog above; and `:231` is unreachable if `:226` had failed its expect.
- `:342` (files) unreachable: the loop at `:334-337` throws on its first iteration.
- `:372` (refs) unreachable: `createPrompt(a, { refs })` at `:358` fails first (no `refs` column on live, PostgREST error).
- No public SQL function inserts prompts (pg_proc: only `reassign_to_other` mentions prompts, an UPDATE on category delete).
- So one run leaves exactly 1 row (kind='skill', owner = LIVE_TEST_USER_B). 2 rows => the live suite ran twice at ~08:55 [assumption: not provable read-only; the deleted rows' `kind` would have confirmed it].

## Fix direction
- No DB change needed for same-owner FKs.
- Test file: guard the 0002-only tests (`:333`, `:352`, `:377`, `:396-...` library/sync tests) so they cannot run on a 0001-only database, e.g. a `beforeAll` schema probe (select `refs` from prompts limit 0; on error -> skip/fail fast before any insert), or split them into a separate `library.live.test.ts`.
- Make negative-insert tests self-cleaning: any insert that unexpectedly succeeds pushes its id to `created.prompts` (as B rows, delete with client `b`, since afterAll deletes via `a` and RLS hides B's rows) before asserting. Note: afterAll currently deletes only through `a`, so any B-owned leak is never cleaned.
- Optional: fail fast in `beforeAll` if `list_migrations`-equivalent state does not match the header's "Needs migrations 0001 and 0002" (`rls.live.test.ts:6`).

Risk: low for DB (no schema change); test-only change, but it guards against writes to a shared live project.

## Regression test idea
- Unit-level: none for the FK (it holds). For the test harness: run the live suite against a DB with only 0001 and assert it aborts in beforeAll with zero `prompts` rows titled 'x' afterwards; and for the FK test, additionally assert `byCategory.data` is null (no row returned) so a future regression is visible and cleaned.
