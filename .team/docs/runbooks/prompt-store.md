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
   - Supabase CLI: `supabase link --project-ref <project-ref>`, then `supabase db push`.
5. Claude CLI (Generator only): install and log in once (`npm install -g @anthropic-ai/claude-code`, then `claude`). The bridge runs `claude` from `PATH` (the default install); check with `claude --version`.
6. Copy `.env.example` to `.env` (git-ignored; never commit it or paste its values anywhere). Variables, by name:
   - Optional defaults: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (used when nothing is saved in the browser; both must be set; also read by `admin:create` and `test:live`; required on Vercel).
   - Only for `npm run admin:create`: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` (server-only, `sb_secret_...`).
   - Only for `npm run test:live`: `LIVE_TEST_USER_A_EMAIL`, `LIVE_TEST_USER_A_PASSWORD`, `LIVE_TEST_USER_B_EMAIL`, `LIVE_TEST_USER_B_PASSWORD`.
   - Gone: `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, `BRIDGE_CLAUDE_TIMEOUT_MS`, `LIBRARY_EXTRA_PLUGIN_DIRS` now live in `.data/bridge.json` (section 1a). A leftover in `.env` is ignored; `npm run dev` warns naming it. `.env` may be empty.
7. `npm run dev`. `bridge/src/checkEnv.ts` runs first: it refuses a forbidden `VITE_*` variable, warns about leftover bridge names, and creates `.data/bridge.json` on the first run (exit 1 naming the field if the file is invalid). Then Vite and the bridge start together. No Supabase variable is required.

### First run: connect to Supabase

1. Open the URL Vite prints (`http://localhost:4717`). With no saved connection and no `VITE_SUPABASE_*` default, the sign-in screen shows **Settings** under the card.
2. Settings > Supabase connection: enter the project URL and the publishable key, then **Connect**. The page reloads and the connection is kept in the browser (`localStorage`), not in `.env`.
3. Sign in as the admin. Changing project later: sign out first (the Supabase item is view-only while signed in), use Settings on the sign-in screen, Connect again.
4. The Vercel build pins its CSP `connect-src` to one Supabase host (`deploy-vercel.md`); a different project works only on local dev.

### 1a. Pair the bridge

The bridge listens on `127.0.0.1:<port>` and accepts only the allowed origin plus a bearer token, all stored in `.data/bridge.json` (git-ignored, mode 0600 where the OS supports it). The first `npm run dev` creates it with defaults (port 8787, allowed origin `http://localhost:4717`, timeout 120 s, no extra folders) and a random token. Port 4717 is fixed (`strictPort`), not Vite's shared 5173; an existing file holding exactly `http://localhost:5173` is rewritten to 4717 on bridge start, any other origin is left as is.

1. `npm run bridge:token` prints `Address:` and `Token:` (creates the file if missing). Treat the token as a secret.
2. In the app: Settings > Bridge > **Connect**; paste the address and token. It probes `/api/health`; on success the pairing is saved in the browser. Errors: `Token rejected`, `Address not allowed`, `Unreachable`.
3. Settings that apply **live** (edit in Settings > Bridge, saved to `.data/bridge.json`): Claude timeout (seconds, 1 to 3600; next Claude run) and Extra plugin folders (absolute paths, one per line, at most 20; next Library scan).
4. Settings that need a **restart**: `port`, `token`, `allowedOrigin`. They are never editable over HTTP: edit `.data/bridge.json` by hand, then restart `npm run dev` (the port must differ from the one in `allowedOrigin`). After changing the token or port, run `npm run bridge:token` and Connect again.
5. Hosted build: there is no bridge and no Bridge row (ADR-0009).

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
| `npm run check` | `typecheck` + `lint` + `npm test`, in that order, stops at the first failure. Same gate as CI. | nothing |
| `npm test` | Vitest projects `unit` and `bridge`. Fake env pinned in `vitest.config.ts`; `.env` is not read; no Supabase, no Claude. | nothing |
| `npm run test:live` | Vitest project `live` (`supabase/tests/**/*.live.test.ts`): RLS isolation on a real Supabase project. Manual only, never in CI. | `.env` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, four `LIVE_TEST_*` values; migration applied; two existing confirmed throwaway users |

Run `npm run check` before every push. Run `test:live` after changing the migration or any RLS policy.

## 3. CI

File: `.github/workflows/ci.yml`, workflow name `CI`.

- Triggers: `push`, `pull_request`, `workflow_dispatch` (all unfiltered).
- Permissions: `contents: read`. No secrets are used or needed.
- Concurrency: group `ci-<workflow>-<ref>`, `cancel-in-progress: true`.
- Job `check`: `ubuntu-latest`, 10 minute timeout. Steps: `actions/checkout@v4`, `actions/setup-node@v4` (Node from `.nvmrc`, i.e. 24, npm cache), `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`.

Reading a failure:
1. GitHub > Actions > the failed `CI` run > job `check`; the first red step is the cause (later steps are skipped).
2. Reproduce locally with the same Node: `nvm use`, `npm ci`, then the failing command (`npm run typecheck`, `npm run lint` or `npm test`), or `npm run check` for all three.
3. `npm ci` failing usually means `package.json` and `package-lock.json` disagree: run `npm install` locally and commit the lock file.
4. A run marked "cancelled" was superseded by a newer push to the same ref; look at the newer run.

Re-run: Actions > `CI` > Run workflow (pick the branch), or "Re-run jobs" on the failed run. CLI: `gh workflow run CI --ref <branch>`.

### Known CI caveats (accepted or deferred)

- PR branches run CI twice (the `push` and the `pull_request` triggers are both unfiltered). Accepted: the cost is small for a personal repo.
- `cancel-in-progress: true` also applies to `main`, so a quick second push can cancel the run of the first. Accepted.
- Actions are pinned by tag (`@v4`), not by commit SHA. Deferred.
- `actions/checkout` keeps its default `persist-credentials`. Deferred; the token is read-only (`contents: read`).

## 4. Release and tag (first release v0.1.0)

The repo has no commits yet. The user runs these steps; nothing here is automated. Replace the placeholders.

1. Secret scan before the first commit (history is permanent once pushed): `gitleaks detect --no-git --source .` Fix anything it reports. Confirm `.env` is not staged: `git status` must not list it (`.gitignore` excludes `.env` and `.env.*` except `.env.example`).
2. Local gate: `npm run check` must pass.
3. First commit, on the default branch name `main`:
   ```
   git branch -M main
   git add .
   git status
   git commit -m "chore: initial commit"
   ```
   Review `git status` before committing; stop if anything unexpected is listed.
4. Remote and push (create the empty GitHub repo first):
   ```
   git remote add origin <repo-url>
   git push -u origin main
   ```
5. Wait for the `CI` run on `main` to go green (section 3).
6. Tag and push:
   ```
   git tag -a v0.1.0 -m "v0.1.0"
   git push origin v0.1.0
   ```
7. Later releases: `package.json` and `package-lock.json` already read `0.1.0`. Bump with `npm version <x.y.z> --no-git-tag-version` (updates both files), add the `## [<x.y.z>] - <date>` section to `CHANGELOG.md`, and commit.
   Then push, wait for `CI` to go green (section 3), and tag `v<x.y.z>` as in step 6.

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

A bad commit on `main` is undone with `git revert <sha>` and a push, not by rewriting history.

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
