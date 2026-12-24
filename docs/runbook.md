# Runbook: release the Library catalog build

Local-only app, no deploy target. This covers the release that adds the Library and applies `supabase/migrations/0002_library_catalog.sql`. For CI, tags and the 0001 rollback see `.team/docs/runbooks/prompt-store.md`.

## When to use

You are moving a database that already has `0001_init.sql` to the Library build. The old build does not run on 0002 (`files` column and kinds are gone) and the new build does not run without it, so this is a stop, migrate, start sequence, not a rolling one.

## Warning: data wipe

0002 runs `truncate table public.generator_sessions, public.prompts` (step 1 of the file). It empties every user's prompts and Generator sessions, ignores RLS, has no backup and cannot be undone by the rollback block. `categories` are kept. Do not apply it without an explicit decision to drop that data. Nobody and nothing applies it for you: no script, CI job or agent runs it.

## Steps

1. **Check `schema_migrations`.** In the Supabase SQL editor (read-only):
   ```sql
   select * from supabase_migrations.schema_migrations;
   select (select count(*) from public.prompts) as prompts,
          (select count(*) from public.generator_sessions) as sessions,
          (select count(*) from public.categories) as categories;
   ```
   Note the counts. If `schema_migrations` lists `0001`, it went in via the CLI; if it has no row (or the schema does not exist), 0001 went in via the SQL editor.
2. **Stop the app.** Stop `npm run dev` (and any other process using this database).
3. **Get the explicit OK**, then **apply 0002 by hand**, the same way 0001 went in:
   - no `0001` row in `schema_migrations`: SQL editor, paste the whole of `supabase/migrations/0002_library_catalog.sql`, Run;
   - `0001` row present: `supabase db push` (TODO(verify): CLI path not exercised in this repo; with no `0001` row it would re-run 0001 and fail, so do not use it then).
   Either way it runs as one transaction: an error leaves nothing changed.
4. **Verify the database** (SQL editor):
   ```sql
   select (select count(*) from public.prompts) as prompts,
          (select count(*) from public.generator_sessions) as sessions,
          (select count(*) from public.categories) as categories,
          (select count(*) from public.library_items) as library_items;
   select has_function_privilege('anon', 'public.sync_library(jsonb,boolean,jsonb)', 'execute');   -- expect false
   select has_table_privilege('authenticated', 'public.library_items', 'select');                  -- expect true
   ```
   Expect prompts 0, sessions 0, categories unchanged from step 1, library_items 0.
5. **Run the new build.** Run `npm install` and `npm run dev`. Bridge settings are in Settings > Bridge (stored in `.data/bridge.json`), not in `.env`; there are no extra plugin folders. If this checkout is being upgraded from the env-based setup, also see "Upgrading" in `.team/docs/runbooks/prompt-store.md` (one-time `npm run admin:create` so the admin account has the role, and pairing the bridge).
6. **Verify the app.** Sign in, then pair the bridge (`npm run bridge:token`, Settings > Bridge > Connect). Open `/library`: add items with **Add item** (drop files, a folder or a GitHub URL; after the old Library rows are deleted, see `.team/docs/runbooks/prompt-store.md` section 1c), or use **Import from Claude** to copy items from your Claude setup (plugins at any scope and `~/.claude/skills`; no MCP) once. Create a prompt, use **Insert from Library**, save, reload: the ref chip persists.
7. Optional, with two throwaway users in `.env`: `npm run test:live` (RLS and RPC checks). Never run it with the admin account as a test user.

## Rollback

Manual, SQL editor, using the commented block in the header of `0002_library_catalog.sql`. It restores the 0001 schema and drops all Library rows and all refs. It never brings back the wiped prompts and sessions. If 0002 was applied with `supabase db push`, also delete its row from `supabase_migrations.schema_migrations`. Then check out the previous build (`git checkout <earlier tag>`, `npm ci`, `npm run dev`).

## Removing legacy mcp/plugin rows (optional)

When: the Library no longer has an MCP type (ADR-0019) and never shows plugin rows, so old `library_items` rows with type `mcp` or `plugin` are hidden by the app. They are harmless (not counted toward the 500 cap, refs to them show "missing"). The owner may delete them; nothing requires it.

Steps, by hand in the Supabase SQL Editor (the editor bypasses RLS, so these see every user's rows):

1. Back up: `select to_jsonb(li) from public.library_items li where li.type in ('mcp','plugin');` and save the output. Expected 12 rows = 9 mcp + 3 plugin.
2. Delete in one transaction that commits only when the count matches 12 (9 + 3); any other count raises and rolls everything back:
   ```sql
   do $$
   declare n int;
   begin
     delete from public.library_items where type in ('mcp','plugin');
     get diagnostics n = row_count;
     if n <> 12 then
       raise exception 'expected 12 rows, deleted %', n;
     end if;
   end $$;
   ```
3. Verify: re-run the step 1 select (0 rows); `/library` lists the same items as before.

Rules:
- Never `supabase db push` with this repo (remote history does not match local; see `.team/docs/runbooks/prompt-store.md` section 1c).
- Do not tighten constraints: `library_refs_valid` must keep `'mcp'` (old prompt and session refs still carry it), and there is no 0006 migration.
- Rollback: re-insert the rows from the step 1 backup by hand. `TODO(verify)`: the restore statement was not run. Prompts keep their refs either way.

## Known gaps

- The 0002 up, down, up sequence was not run on a scratch Postgres, and `npm run test:live` has not run against 0002 (ISSUES I66).
- Scan on the real `~/.claude` and Claude desktop folders not checked live (I68).

## Dictionary: migration 0008 and seed

The dictionary (32 domains, 1,299 keywords) is stored in Supabase, never bundled in the app (ADR-0023). Source of truth: `supabase/seed/dictionary.json`.

- **Warning: a re-seed replaces the whole dictionary.** `replace_dictionary` deletes every dictionary row and inserts the file's content in one transaction. Edits made in the Supabase dashboard (or SQL editor) are lost. Change the JSON in the repo, not the tables, then seed again.
- **If you edit in the dashboard anyway:** the app loads the dictionary whole or not at all, so one bad row hides all of it. The database rejects bad text (whitespace at either end, over 500 characters), but not an empty parent: never leave a section without keywords or a domain without sections. Add or remove the parent and its last child in one SQL editor transaction. To recover, seed again.
- Order: apply 0008, seed, `npm run test:live`, then release the build. Before the seed the Dictionary screen shows its empty or error state; the rest of the app works.
- Apply 0008 only after a separate, explicit OK: Supabase connector `apply_migration` with `supabase/migrations/0008_dictionary.sql`, or the SQL editor. Never `supabase db push` (remote history uses timestamp versions, ADR-0009).
- Seed: `.env` needs `VITE_SUPABASE_URL` and `SUPABASE_SECRET_KEY` (the same variables as `admin:create`).
  1. `npm run dictionary:seed`: dry run. Validates the file and prints the target host and counts; writes nothing. Check the host is the project you mean.
  2. `npm run dictionary:seed -- --apply`: replaces the dictionary, then checks the returned counts against the file. Exit 1 on any error or mismatch (`dictionary_count_mismatch` and `dictionary_empty_section` leave the old dictionary in place).
  3. Running it again gives the same result (idempotent). Two runs at once: the later one fails and rolls back; run it again.
- The script never prints the key. `npm run verify:dist` fails if the built bundle contains the seed path or dictionary meanings.
- Rollback: `supabase/rollback/0008_dictionary.down.sql` drops the function and tables (all dictionary rows are lost); seed again after re-applying 0008.

## Migration 0007 (prompt tags)

- Additive: `prompts.tags text[] not null default '{}'` plus a check. Apply BEFORE deploying the build that selects `tags`; without it every prompt list and read fails (42703).
- Apply: Supabase connector `apply_migration` with `supabase/migrations/0007_prompt_tags.sql` (never `supabase db push`, see 0004's header). Hosted: applied 2026-12-10 as `20261210170005`.
- Verify: `npm run test:live` (case `schema: migration 0007 applied`).
- Rollback: `supabase/rollback/0007_prompt_tags.down.sql` (drops the column; every stored tag is lost). Roll back only after the build that reads `tags` is replaced.

## Migration 0009 (explicit grants to authenticated)

- Applied on the hosted project on 2026-12-24. Grants `authenticated` select, insert, update, delete on `categories`, `prompts` and `generator_sessions`. It changed nothing there: Supabase's old defaults already granted them (checked before applying). A new Supabase project (since 2026-05-30) does not grant them by default and needs it before the first sign-in (else 42501).
- Apply only after a separate, explicit OK: Supabase connector `apply_migration` with `supabase/migrations/0009_authenticated_grants.sql`, or the SQL editor (never `supabase db push`).
- Verify: the app lists prompts, categories and Generator history as before.
- Rollback: `supabase/rollback/0009_authenticated_grants.down.sql`. First run this read-only query:
  ```sql
  select relname, relacl from pg_class where oid in ('public.categories'::regclass, 'public.prompts'::regclass, 'public.generator_sessions'::regclass);
  ```
  - A table whose `anon=` or `service_role=` entry has a lowercase `a`, `r`, `w` or `d` (`D` is truncate and does not count) keeps its grants, with a notice. Expected on hosted.
  - Otherwise the file revokes them and the app stops working until 0009 is run again: do not run it on a project in use.

## Migration 0010 (size cap on prompts.variables)

- Applied on the hosted project on 2026-12-24 (no row was over the cap). Adds check `prompts_variables_size_check`: `variables` printed as text is at most 40,000,000 bytes. The largest value the app can save is 35,993,333 (calculation in the file's header).
- Before applying, list the rows over the cap (read-only). Expect no row:
  ```sql
  select id, user_id, octet_length(variables::text) as bytes from public.prompts where octet_length(variables::text) > 40000000 order by bytes desc;
  ```
  With such a row the migration fails whole (23514) and changes nothing: keep 0010 unapplied and decide what to do with that prompt first.
- Apply: as 0009. Independent of 0009 and of any build.
- Verify: `select convalidated from pg_constraint where conname = 'prompts_variables_size_check';` returns true.
- Rollback: `supabase/rollback/0010_prompt_variables_size.down.sql` (drops the check; no data changes).

## Migration 0011 (trimmed category names, "Other" always there)

- Applied on the hosted project on 2026-12-24 (no name changed, every user already had "Other"). A trigger trims `categories.name` on every insert and update (the whitespace of JavaScript's `trim()`), old names are cleaned, and `ensure_default_categories()` always leaves one system "Other".
- Before applying, list the rows that will change (read-only) and keep the output, as the rollback does not restore old names:
  ```sql
  select id, user_id, to_json(name) as name, is_system from public.categories where name <> btrim(name, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF');
  ```
  - No category or prompt is deleted. A name already taken after the trim gets a number: `Design` and `Design<tab>` become `Design` and `Design (2)`. A name of only whitespace becomes `Untitled`. Rename them in the app if you like.
- Effect at the next sign-in: a user without the system "Other" gets it. An ordinary category named "Other" (any case) becomes it, with its prompts, and can no longer be renamed or deleted. Deleted default categories do not come back.
- Apply: as 0009. Independent of 0009, 0010 and of any build; the app works before and after.
- Verify: the listing above returns no row; after a sign-in, `select user_id, name from public.categories where is_system;` returns one "Other" for that user.
- Rollback: `supabase/rollback/0011_category_invariants.down.sql` (drops the trigger, restores the 0001 functions; cleaned names and added "Other" rows stay).

## Dependency audit

CI has no audit step; run it by hand.

Re-run: `npm audit` (reads `package-lock.json` and queries the registry; changes nothing; exit 1 when anything is found). Never `npm audit fix --force`. Get an explicit OK before a major upgrade. After any fix, check `git diff package-lock.json` holds only the intended packages, then run `npm ci`, `npm run check`, `npm run build`, `npm run verify:dist`.

### 2026-12-24

- `npm audit` before: 1 vulnerability (info 0, low 1, moderate 0, high 0, critical 0).
- [GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m), `hono` <4.13.26, low (CVSS 3.7): the AWS Lambda adapters put the `Host` header into the request URL unchecked (path confusion behind an Application Load Balancer).
  - Exposure: none found. The bridge serves with `@hono/node-server` (`bridge/src/server.ts`) and nothing in `bridge/`, `src/`, `shared/` or `scripts/` imports a Lambda adapter.
  - Fix: applied anyway (same major), `hono` 4.13.23 to 4.13.26 (`^4.13.26`); no other package changed.
- `npm audit` after: 0 vulnerabilities.
