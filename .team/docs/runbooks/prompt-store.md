# Runbook: Prompt Store

Local-only app (Vite + Hono bridge + Supabase cloud). There is no deploy target: "release" means a git tag, "rollback" means checking out an earlier tag.
Hosted Vercel build (SPA without the bridge): see `deploy-vercel.md` in this folder.
Commands below are for the operator to run. Every statement was checked against the repo files named in it.

## 1. Local setup and run

When: first checkout, new machine, or after changing `.env` or `.data/bridge.json`.

1. Node: the repo pins Node 24 in `.nvmrc`. Run `nvm use` (or `fnm use`). The bridge needs Node >= 20.12 as the absolute floor (`process.loadEnvFile`).
2. `npm ci` (or `npm install`).
3. Supabase project: create it, disable public sign-up, apply the migrations, then create the admin with `npm run admin:create` (steps in `README.md` section 1).
4. Apply the migration `supabase/migrations/0001_init.sql` by one of:
   - Dashboard > SQL Editor: paste the whole file and run it.
   - Supabase CLI: `supabase link --project-ref <project-ref>`, then `supabase db push`. Not for the existing hosted project: its remote history uses timestamp versions that do not match local 0001..0004, so a push refuses, or after a wrong `migration repair` re-runs 0001/0002 and 0002 truncates prompts.
5. Claude CLI (Generator only): install and log in once (`npm install -g @anthropic-ai/claude-code`, then `claude`). The bridge runs `claude` from `PATH` (the default install); check with `claude --version`.
6. Copy `.env.example` to `.env` (git-ignored; never commit it or paste its values anywhere). Variables, by name:
   - Optional defaults: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (used when nothing is saved in the browser; both must be set; also read by `admin:create` and `test:live`; required on Vercel).
   - Only for `npm run admin:create`: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` (server-only, `sb_secret_...`).
   - Only for `npm run test:live`: `LIVE_TEST_USER_A_EMAIL`, `LIVE_TEST_USER_A_PASSWORD`; optional: `LIVE_TEST_USER_B_EMAIL`, `LIVE_TEST_USER_B_PASSWORD`.
   - Gone: `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, `BRIDGE_CLAUDE_TIMEOUT_MS` now live in `.data/bridge.json` (section 1a); `LIBRARY_EXTRA_PLUGIN_DIRS` is gone for good (no extra plugin folders). A leftover in `.env` is ignored; `npm run dev` warns naming it. `.env` may be empty.
7. `npm run dev`. `bridge/src/checkEnv.ts` runs first: it refuses a forbidden `VITE_*` variable, warns about leftover bridge names, and creates `.data/bridge.json` on the first run (exit 1 naming the field if the file is invalid). Then Vite and the bridge start together. No Supabase variable is required.

### First run: connect to Supabase

1. Open the URL Vite prints (`http://localhost:4717`). With no saved connection and no `VITE_SUPABASE_*` default, the sign-in screen shows **Settings** under the card.
2. Settings > Supabase connection: enter the project URL and the publishable key, then **Connect**. The page reloads and the connection is kept in the browser (`localStorage`), not in `.env`.
3. Sign in as the admin. Changing project later: sign out first (the Supabase item is view-only while signed in), use Settings on the sign-in screen, Connect again.
4. The Vercel build pins its CSP `connect-src` to one Supabase host (`deploy-vercel.md`); a different project works only on local dev.

### 1a. Pair the bridge

The bridge listens on `127.0.0.1:<port>` and accepts only the allowed origin plus a bearer token, all stored in `.data/bridge.json` (git-ignored, mode 0600 where the OS supports it). The first `npm run dev` creates it with defaults (port 8787, allowed origin `http://localhost:4717`, timeout 120 s) and a random token. Port 4717 is fixed (`strictPort`), not Vite's shared 5173; an existing file holding exactly `http://localhost:5173` is rewritten to 4717 on bridge start, any other origin is left as is.

1. `npm run bridge:token` prints `Address:` and `Token:` (creates the file if missing). Treat the token as a secret.
2. In the app: Settings > Bridge > **Connect**; paste the address and token. It probes `/api/health`; on success the pairing is saved in the browser. Errors: `Token rejected`, `Address not allowed`, `Unreachable`.
3. Settings that apply **live** (edit in Settings > Bridge, saved to `.data/bridge.json`): Claude timeout (seconds, 1 to 3600; next Claude run). Nothing is stored until **Save**. There is no extra-plugin-folder setting any more: an old `extraPluginDirs` key in the file is ignored (no error, never written back). A bridge process started from an older build still serves the old settings route: restart `npm run dev` after updating.
4. Settings that need a **restart**: `port`, `token`, `allowedOrigin`. They are never editable over HTTP: edit `.data/bridge.json` by hand, then restart `npm run dev` (the port must differ from the one in `allowedOrigin`). After changing the token or port, run `npm run bridge:token` and Connect again.
5. Hosted build: there is no bridge and no Bridge row (ADR-0009).

### 1b. How the Library works (rules)

- The Library is the user's own list in Supabase `library_items`: add and delete (no manual form, no Edit; types Command, Skill; no MCP, ADR-0019; fields name, plugin, description up to 500; a command needs a plugin). No Sync, no "Not found", nothing changes by itself. Cap 500 items, checked in the browser only.
- Identity is type + plugin + name (the same key a prompt ref uses). The browser inserts rows with `marketplace = ''`; dropping an item that already exists updates its description (merge upsert, same row). In the Import dialog, items already in your list carry an icon; green means your ticks.
- **Add item** (both builds; no bridge needed): one dialog, type Plugin | Skill, drop or pick files or a folder. Name and description come from frontmatter (Skill `.md`; Plugin folder: its commands and skills; `.mcp.json` is not read). Nothing is run (no bridge route runs MCP servers, ADR-0016 rejected). Plugin also takes a public GitHub repo URL: every plugin in the repo is listed, 2+ start unticked; only child items are stored. A preview marks New / Update / Unchanged / Not added; dropping again updates the description on the same row, so prompt refs keep working. Caps: 100 KB per file, 500 entries, depth 3; GitHub: no token, public repos only, 60 API requests/hour (2 per fetch, raw files not counted), 50 plugins / 300 files. The hosted CSP `connect-src` includes `https://api.github.com` and `https://raw.githubusercontent.com` (effective on the next Vercel deploy).
- **Import from Claude** (local build only, needs the paired bridge): `GET /api/library/scan` is read-only, fixed roots, no path from the browser. Import sources (ADR-0019, supersedes ADR-0018):
  - user scope: `~/.claude/skills` (not `synced/`);
  - plugins installed at any scope (user, local, project) in `installed_plugins.json`: commands and skills; disabled ones (`enabledPlugins` false) are listed, marked "disabled", still importable.
  - No MCP source: `~/.claude.json`, `.mcp.json`, `plugin.json` and claude.ai connectors are not read (no MCP descriptions are available; Claude Code knows its own MCP servers).
  - Each row shows its origin ("User", "Local: <folder>", "Project: <folder>"); long lists show "+N more", the tooltip has the full list. Origins are never stored.
  - The dialog has one group per plugin with ONE tick that selects all its items not yet in the list (items without a plugin sit under Skills); the user ticks, items are copied once, existing ones are skipped (never updated), a batch that would pass 500 is refused whole. Bridge down: "Bridge unreachable" with Retry, the rest of the Library still works.
- **Collapse**: section headers in the Library list and the Import / Add item tick lists, and plugin-group headers, fold with a chevron (the group checkbox does not fold). Not remembered across reloads; folding changes no selection.
- Hosted build: no Import button; everything else works.
- A prompt ref resolves by type + plugin + name and shows "missing" when no item matches; the prompt is not rewritten. Renaming or deleting an item therefore marks refs missing; adding the same type + plugin + name back fixes them.

### 1c. Migration 0004 and the old Library rows (no operator steps)

Decision 2026-12-09 (user): items can now be dropped from the UI, so no sync script and no operator SQL. The rollback of 0004 and the SQL delete of the old rows are dropped.

State: `supabase/migrations/0004_library_sync_prune.sql` (function only, replaces `public.sync_library(jsonb, boolean, jsonb)`, no table change) is APPLIED on the hosted project (2026-12-09, Supabase connector `apply_migration`, name `library_sync_prune`, remote version `20261209083527`). It stays there, unused and harmless; no build calls `sync_library`. This story adds no migration. Dead but harmless until a later cleanup: `sync_library`, columns `missing`, `last_seen_at`, `details`.

Never `supabase db push` with this repo: the remote history uses timestamp versions that do not match local 0001..0004, so a push refuses, or after a wrong repair re-runs 0001/0002, and 0002 truncates prompts. Use the SQL editor or the connector's `apply_migration`, only on the user's OK.

Removing the old rows: on the Library page, Select all then Delete (irreversible; prompt refs show "missing" until the item is added again, then resolve with no prompt edit).
- Legacy rows have `marketplace <> ''`: delete an old item in the UI before re-adding it with Add item, else a duplicate row appears.
- Legacy `type = 'plugin'` rows are hidden in the UI, so they cannot be deleted there. They do not count toward the 500 cap (checked in the browser against the loaded list, which excludes plugin rows) and are harmless clutter. To remove them anyway, the user may run, by hand and scoped to their own id: `delete from public.library_items where type = 'plugin' and user_id = '<id>';` (the SQL editor bypasses RLS, so the `user_id` filter is mandatory).
- Optional reference only: `supabase/rollback/0004_library_sync_prune.down.sql` restores the 0002 function body (re-apply `0004_library_sync_prune.sql` to undo). Not needed.

Not run: `npm run test:live` (test accounts A/B), which now also covers the Add item merge upsert (same id on re-save; a forged `user_id` fails with 42501) and the import, through real PostgREST. `TODO(verify)`: the import's `upsert ... ignoreDuplicates` with the defaulted `user_id` on the live project.

### 1d. Removing legacy mcp/plugin rows (optional)

Decision 2026-12-10 (user): no MCP in the Library (ADR-0019). The app hides `library_items` rows with type `mcp` (9 on the hosted project) and `plugin` (3); they are harmless. Optional manual delete (backup select, transaction, commit only if the count is 12 = 9 + 3): full steps in `docs/runbook.md`, section "Removing legacy mcp/plugin rows". Never `supabase db push`; `library_refs_valid` keeps `'mcp'`; no 0006 migration. Old prompt refs of type `mcp` stay and show "missing".

### Upgrading: give the existing admin the role (once)

The admin gate is now the account role `app_metadata.role = "admin"` (ADR-0011), not `ADMIN_EMAIL` in the build. An existing admin has no role yet, so sign-in is refused until you run, once:

1. Set `VITE_SUPABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` in `.env` (the email of the existing admin; the password is not changed).
2. `npm run admin:create`. It creates the account, or sets the role on the existing one, leaving the password untouched. It prints variable names only on a bad config, never values.
3. Sign in again. Remove `ADMIN_PASSWORD` and `SUPABASE_SECRET_KEY` from `.env` if you do not need them again.

Verify: sign in as the admin; Settings > Bridge shows Connected after pairing, and `/api/health` on the bridge address (with the bearer token) returns `{"bridge":"ok", ...}`.

Troubleshooting table: `README.md` section "Xử lý sự cố" (bridge unreachable, token rejected, wrong address, Claude CLI missing, port taken, sign-in refused).

## 2. Local checks

| Command | What it does | Needs |
|---|---|---|
| `npm run check` | `typecheck` + `lint` + `npm test`, in that order, stops at the first failure. CI runs the same three, then `build` and `verify:dist`. | nothing |
| `npm test` | Vitest projects `unit` and `bridge`. Fake env pinned in `vitest.config.ts`; `.env` is not read; no Supabase, no Claude. | nothing |
| `npm run test:live` | Loads its own config `vitest.live.config.ts`, the only one with project `live` (`supabase/tests/**/*.live.test.ts`): RLS isolation on a real Supabase project. Manual only, never in CI. | `.env` (or `.env.local`, `.env.live-test[.local]`) with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `LIVE_TEST_USER_A_*`; migration applied; one existing confirmed throwaway user (a second one, `LIVE_TEST_USER_B_*`, adds the checks between two accounts) |

Run `npm run check` before every push. Run `test:live` for every check that needs the real Supabase, and after changing a migration or any RLS policy (user's rule, 2026-12-24).

## 3. CI

File: `.github/workflows/ci.yml`, workflow name `CI`.

- Triggers: `push`, `pull_request`, `workflow_dispatch` (all unfiltered).
- Permissions: `contents: read`. No secrets are used or needed.
- Concurrency: on `master`, group `ci-<workflow>-<run_id>` (one per run) and `cancel-in-progress: false`, so a newer run never cancels another. On other refs, group `ci-<workflow>-<ref>` and `cancel-in-progress: true`.
- Job `check`: `ubuntu-latest`, 10 minute timeout. Steps: `actions/checkout@v4` (`persist-credentials: false`), `actions/setup-node@v4` (Node from `.nvmrc`, i.e. 24, npm cache), `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run verify:dist`.

Reading a failure:
1. GitHub > Actions > the failed `CI` run > job `check`; the first red step is the cause (later steps are skipped).
2. Reproduce locally with the same Node: `nvm use`, `npm ci`, then the failing command (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, or `npm run verify:dist` after a build), or `npm run check` for the first three.
3. `npm ci` failing usually means `package.json` and `package-lock.json` disagree: run `npm install` locally and commit the lock file.
4. Outside `master`, a run marked "cancelled" may have been superseded by a newer run on the same ref; look at the newer run.

Re-run: Actions > `CI` > Run workflow (pick the branch), or "Re-run jobs" on the failed run. CLI: `gh workflow run CI --ref <branch>`.

### Known CI caveats (accepted or deferred)

- PR branches run CI twice (the `push` and the `pull_request` triggers are both unfiltered). Accepted: the cost is small for a personal repo.
- Actions are pinned by tag (`@v4`), not by commit SHA. Deferred.

## 4. Release and tag (first release v0.1.0)

The repo already has commits and a remote (`origin`, default branch `master`); no tag exists yet. The user runs these steps; nothing here is automated.

1. Secret scan before pushing (history is permanent once pushed): `gitleaks detect --no-git --source .` Fix anything it reports. Confirm `.env` is not staged: `git status` must not list it (`.gitignore` excludes `.env` and `.env.*` except `.env.example`).
2. Local gate: `npm run check` must pass.
3. Merge the release work into `master` and push it:
   ```
   git status
   git push origin master
   ```
   Review `git status` first; stop if anything unexpected is listed.
4. Wait for the `CI` run on `master` to go green (section 3).
5. Tag (from `master`) and push the tag:
   ```
   git tag -a v0.1.0 -m "v0.1.0"
   git push origin v0.1.0
   ```
6. Later releases: `package.json` and `package-lock.json` already read `0.1.0`. Bump with `npm version <x.y.z> --no-git-tag-version` (updates both files), add the `## [<x.y.z>] - <date>` section to `CHANGELOG.md`, and commit.
   Then push, wait for `CI` to go green (section 3), and tag `v<x.y.z>` as in step 5.

Verify: `git tag --list` shows `v0.1.0`; `git ls-remote --tags origin` lists it.

## 5. Rollback

### CI workflow

- Disable without changing history: delete `.github/workflows/ci.yml` in a new commit, or `git revert <commit-that-changed-ci.yml>` and push.
- Verify: the next push shows no `CI` run, or the run uses the reverted file.

### Application

No deploy exists. To go back to an earlier release:
1. `git fetch --tags`
2. `git checkout v0.1.0` (detached HEAD; to keep working, `git switch -c <branch> v0.1.0`).
3. `npm ci`, then `npm run dev`.

A bad commit on `master` is undone with `git revert <sha>` and a push, not by rewriting history.

### Database (migration `0001_init.sql`)

It is the first and only migration, and it targets a greenfield project: all tables were new. There is no down-migration file. The effect of rolling back is that all prompts, categories and generator sessions are lost, so export what you need first (copy the prompts you want to keep; the app no longer exports `.zip`) and do this only on a fresh or disposable Supabase project. Do not run it against data you want to keep.

Objects created by the migration (from the file):
- Tables: `public.categories`, `public.prompts`, `public.generator_sessions`. Dropping a table also removes its indexes, triggers and RLS policies.
- Functions: `public.set_updated_at()`, `public.prompts_set_updated_at()`, `public.protect_system_category()`, `public.reassign_to_other()`, `public.ensure_default_categories()`.

Rollback outline, in the Dashboard SQL Editor, in the order of the `0001_init.sql` header. Every command uses `if exists`, so a re-run after a partial rollback does not fail:
1. `drop function if exists public.ensure_default_categories();`
2. `drop table if exists public.generator_sessions;`
3. `drop table if exists public.prompts;`
4. `drop table if exists public.categories;`
5. `drop function if exists public.reassign_to_other();`
6. `drop function if exists public.protect_system_category();`
7. `drop function if exists public.prompts_set_updated_at();`
8. `drop function if exists public.set_updated_at();`

Triggers still depend on the trigger functions until their tables are dropped, so the trigger functions (steps 5-8) go after the tables.

Verify: Dashboard > Table Editor shows none of the three tables; re-applying `0001_init.sql` (section 1, step 4) succeeds on the clean project.

Migration history (only if you applied with `supabase db push`): the rollback SQL does not touch `supabase_migrations.schema_migrations`, so the row for `0001` stays and a later `supabase db push` would skip the migration and leave the database empty. Before re-applying, run `supabase migration list` and compare it with the database; if `0001` is shown as applied, repair the history first. `TODO(verify)`: the exact repair command (for example `supabase migration repair --status reverted 0001`) was not run here; confirm it against the CLI version in use. If you applied the file through the Dashboard SQL Editor, there is no history row and no repair is needed.
