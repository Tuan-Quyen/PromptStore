-- 0010_prompt_variables_size.sql — size cap on prompts.variables (story DBTAG, I72).
--
-- WHY: 0003 checks only that the value is a jsonb object, so a direct API call can store far more than the app ever
-- writes. This is a backstop for such calls. The app's own limits stay in src/features/prompts/schema.ts.
--
-- CAP: octet_length(variables::text) <= 40,000,000 bytes, about 11% over the largest value the app can save:
--   - toStoredVariables keeps only names that are in content, and content is at most 100,000 UTF-16 units.
--   - The shortest placeholder, {{a}}, is its name + 4. Names of 1, 2 and 3 characters number 53, 53*63 = 3,339 and
--     53*63*63: 53*5 + 3,339*6 + 11,385*7 = 99,994, so at most 14,777 names; with the 6 units left over, their
--     lengths add up to 100,000 - 4*14,777 = 40,892.
--   - Each entry prints as "name": {"hint": "...", "example": "..."} plus ", ": 33 bytes without the texts (the two
--     braces around the object replace the last ", "). Hint and example are at most 200 UTF-16 units each.
--   - Largest text: a control character prints as a 6-byte \u00XX escape: 14,777 * (33 + 400*6) + 40,892 = 35,993,333.
--     Plain text is at most 3 bytes a unit: 14,777 * (33 + 400*3) + 40,892 = 18,260,933.
--   If CONTENT_MAX or VARIABLE_META_MAX grows, work this out again and raise the cap first.
-- MEASURE: the length of the text form depends only on the value. pg_column_size depends on compression, so it
--   could accept a value on insert and count it differently later. The cap is not tied to the row's content length: the
--   Generator's Save dialog replaces content and keeps variables.
--
-- NOT APPLIED. Apply only after a separate, explicit user OK, through the Supabase connector's
-- apply_migration (as 0004..0008) or the SQL editor. Never supabase db push: the remote history uses timestamp
-- versions that do not match 0001..0010 (ADR-0009). One transaction either way: an error leaves nothing changed.
-- Release order: needs 0003; independent of 0009 and of any build.
--
-- OLD ROWS OVER THE CAP: before applying, run this by hand (read-only). It must return no row:
--   select id, user_id, octet_length(variables::text) as bytes from public.prompts where octet_length(variables::text) > 40000000 order by bytes desc;
-- If one exists, the migration fails whole with 23514: no row is cut, deleted or changed, no check is added, the app
-- works as before, and you decide what to do with the row. NOT VALID is not used on purpose: it would let the
-- migration pass, but Postgres runs every check on every update, so each later edit of that row (a star, a move
-- to another category, a new title) would fail until its variables shrink.
--
-- Locks and duration: ACCESS EXCLUSIVE on prompts until commit; one scan prints every variables value once.
-- Milliseconds at the last known hosted size (28 prompts, 2026-12-10); a value near the cap adds up to about a
-- second. Reads and writes of prompts wait for that time. lock_timeout 5 s: behind a long transaction it fails
-- instead of queueing every read; rerun. Afterwards each prompt insert or update prints its variables once.
--
-- Rollback: supabase/rollback/0010_prompt_variables_size.down.sql (drops the check; no data changes).
--
-- Tests: supabase/tests/prompt_variables_size.sql (local/throwaway DB only).

set local lock_timeout = '5s';

alter table public.prompts
  add constraint prompts_variables_size_check check (octet_length(variables::text) <= 40000000);
