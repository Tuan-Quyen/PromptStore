# Runbook: Hosted build on Vercel

Story DEPLOY, ADR-0009. The hosted site is the same SPA as local dev with the bridge features compiled out, served as static files from Vercel against the existing Supabase project `prompt-store` (ref `rsetnjrezaelktsptxqt`). Vercel holds no data and no secret beyond the two build-time variables below.
Every step marked **[user]** is an outward action: the user does it or gives an explicit OK first. Statements were checked against `vercel.json`, `scripts/verifyDist.ts`, `vite.config.ts`, `package.json`, `.github/workflows/ci.yml`; anything not confirmed from a file is marked `[assumption]`.

## 1. What gets built

- Build command (`vercel.json`): `unset VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG && npm run build && npm run verify:dist` (the `unset` is a POSIX shell builtin, safe if the variable is absent; Vercel injects that variable, see step 3.5); install `npm ci`; output `dist`; framework `vite`. Node `24.x` (`package.json` `engines`; CI reads `.nvmrc`, which holds `24`).
- `vite build` does not need `BRIDGE_*`: `vite.config.ts` builds the `server` block only for `vite` dev (`command === 'serve'`, not preview) and sets `__BRIDGE_ENABLED__` false for builds.
- Build only for `master`: `vercel.json` has `git.deploymentEnabled` = `{"master": true, "**": false}` (minimatch globs; `**` also matches branch names containing `/`, `*` would not; a branch matching any `true` rule deploys, so `master` deploys and every other branch gets no deployment). There is no `ignoreCommand`: it read `VERCEL_GIT_COMMIT_REF`, which is empty when system env exposure is off (step 3.5), so `test` returned 0 and Vercel cancelled every build (dpl_AJjcFYFyfW7EfFsXjFKUVozomKvL, 2026-12-10).
- `vite.config.ts` fails the build if any `VITE_*` variable other than `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` or Vite's own internal names is in the environment. The error names the variable, not its value.
- No admin value is built in: the admin gate is the account role `app_metadata.role = "admin"` (ADR-0011), set by `npm run admin:create` run locally. A hosted sign-in works only for an account that has the role.
- The CSP `connect-src` in `vercel.json` is pinned to one Supabase project host. The hosted site can connect to that project only; a browser-side Supabase connection to another host is blocked by the CSP.

## 2. First-time setup (in order)

### Step 1. Supabase dashboard [user]

Project `prompt-store`, ref `rsetnjrezaelktsptxqt`. Dashboard > Authentication.
1. Confirm "Allow new users to sign up" is **OFF**. Do this before the first deploy (finding F5; the setting is not readable from the repo).
2. Enable leaked password protection (finding F6). It may need a paid plan; if it is unavailable, keep a strong, unique admin password instead.
3. After the Vercel URL exists (step 3): Authentication > URL Configuration: set Site URL to `https://<prod-host>` and add `https://<prod-host>/**` to Redirect URLs. Keep `http://localhost:4717` in the list (local dev, the default allowed origin in `.data/bridge.json`).

Verify: the sign-up toggle reads off; the redirect list shows both origins.

### Step 2. Commit, push, wait for CI [user]

1. Review `git status`, commit, then `git push origin master`.
2. Wait for the `CI` run (`.github/workflows/ci.yml`, job `check`) to go green: `typecheck`, `lint`, `test`, `build`, `verify:dist`. CI runs with no env and no secrets, so `verify:dist` runs in its non-Vercel mode there.
3. Any red step is a real failure: fix it first (the old known flake in `bridge/src/library/synced.test.ts` went with that file). Re-run: Actions > run > Re-run jobs, or `gh workflow run CI --ref master`.

### Step 3. Vercel project [user]

1. Vercel > Add New > Project > import `Tuan-Quyen/PromptStore`. Build, install and output settings come from `vercel.json`; leave the dashboard fields at their defaults.
2. Production Branch: `master`. Node.js version: `24.x`.
3. Environment Variables, scope **Production only**:

| Name | Value | Note |
|---|---|---|
| `VITE_SUPABASE_URL` | `https://rsetnjrezaelktsptxqt.supabase.co` | public; must match the `connect-src` host in `vercel.json` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` key | public, limited by RLS |

4. Never add `SUPABASE_SECRET_KEY`, `ADMIN_PASSWORD`, `ADMIN_EMAIL`, any `BRIDGE_*` or any `LIVE_TEST_*` variable. `ADMIN_EMAIL` is not needed on Vercel any more.
   Before the first hosted sign-in, run `npm run admin:create` once from a local checkout so the admin account has the role (see `prompt-store.md`).
5. Untick "Automatically expose System Environment Variables" (project `autoExposeSystemEnvs: false`); this keeps most `VITE_VERCEL_*` names out of the build. Observed 2026-12-10: Vercel still injects `VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG`, which the `VITE_*` guard in `vite.config.ts` rejects (build failed, dpl_FyzhZNM419CdBQunngQfLNyo4w73). Decision 2026-12-10: the `buildCommand` unsets that one variable; the guard is unchanged. If a build fails on another `VITE_VERCEL_*` name, add it to the `unset` list. Also observed: `VERCEL_GIT_*` variables are empty in the build, so never branch on them in `vercel.json` or build scripts; use `git.deploymentEnabled`.
6. Deploy. Then return to step 1, item 3, with the production host.

## 3. What `verify:dist` checks, and what to do on failure

Runs after `vite build` (locally: `npm run verify:dist [dist-dir]`; it reads `.env` if present). It prints file names, variable names and check names only, never values.

| Check | Where | Fails when |
|---|---|---|
| Required env present | Vercel only (`VERCEL` set) | `VITE_SUPABASE_URL` or `VITE_SUPABASE_PUBLISHABLE_KEY` is blank |
| No secret-shaped value | everywhere | a file matches `sb_secret_[A-Za-z0-9_-]{16,}` (the bare prefix in supabase-js is allowed) |
| No bridge leftovers | everywhere | a file contains `BRIDGE_TOKEN`, `/api/generator/turn`, `/api/generator/cancel`, `/api/inbox` or `/api/health` |
| No plain admin email | when `ADMIN_EMAIL` is set | any file contains it (case-insensitive) |
| CSP hash | everywhere | an inline `<script>` in `dist/*.html` has a `sha256` that is not in `vercel.json` |

When `ADMIN_EMAIL` is unset (Vercel, CI) it prints a note and skips the plain-email check.

On failure:
- **Env blank:** fix the variable in Vercel (Settings > Environment Variables, Production), then redeploy.
- **Secret or bridge leftover:** a bridge-only module is statically imported in a hosted path, or a secret was put in a `VITE_*` or source file. Do not deploy; find the file named in the message and fix the import (`__BRIDGE_ENABLED__` branches must be what drops it).
- **CSP hash:** the inline theme script in `index.html` changed. Copy the `'sha256-...'` value from the error into the `script-src` of the Content-Security-Policy value in `vercel.json` (replace the old hash), commit, push. Without it the browser blocks the script on the live site.
- `/api/broadcast` is deliberately not checked (a supabase-js vendor string); `/api/library/scan` is checked, so the Import code must stay behind `__BRIDGE_ENABLED__`.

## 4. Smoke test on the deployed URL

Run after every production deploy. `<url>` is the production origin.

Headers and routing [user or operator, read-only]:
```
curl -sI <url>/ | grep -i -E "content-security-policy|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|strict-transport-security"
curl -sI <url>/prompts            # deep link: 200, content-type text/html
curl -sI <url>/assets/nope.js     # missing asset: 404, not the SPA shell
```
Expect all six headers from `vercel.json` on `/`, `200 text/html` on the deep link (rewrite to `/index.html`), and `404` on the missing asset (the rewrite excludes `/assets/`).

Browser:
1. Open `<url>`; sign in as the admin. The prompts list loads.
2. Reload on a deep link (for example `/prompts` or a prompt's page): it renders, not a 404.
3. The sidebar has no Generator, no Generator history, no Inbox, and the header has no bridge health badge.
4. Open `/generator` and `/inbox`: both redirect to `/prompts`.
5. Library opens with Add item, Edit and Delete (row and multi-select) and without an Import from Claude button.
6. DevTools > Network: requests go only to the site origin and `rsetnjrezaelktsptxqt.supabase.co`; no CSP violations in the console.
7. Sign out; the login screen shows.

Production data: the database is the real one. Keep the test read-only, or create one clearly labelled throwaway prompt and delete it afterwards.

## 5. Rollback

Vercel Instant Rollback (fastest, no rebuild) [user]:
1. Vercel > project > Deployments > pick the last good production deployment > Promote / Instant Rollback.
2. `[assumption]` Per Vercel's behaviour, a rollback pauses auto-assignment of new pushes to the production domain; promote the new deployment manually after the fix (or re-enable auto-assign in the project's Deployments view).
3. Verify: run section 4.

Code rollback: `git revert <sha>` then `git push origin master` (no history rewrite), wait for CI green; Vercel rebuilds from `master`.

Supabase: if Site URL or redirects were changed for a host that no longer works, restore the previous Site URL and Redirect URLs [user]. Keep `http://localhost:4717`.

First deploy that must be undone: Vercel > Settings > Domains > remove the domain, or Settings > Advanced > delete the project [user]. Vercel holds no data, so nothing needs exporting. Then restore the Supabase Site URL and Redirect URLs as above.

## 6. Operations

- **Migrations:** never `supabase db push` (remote migration names differ from the local `supabase/migrations/` files; the remote schema already has 0001-0003). Apply a new migration with the Supabase MCP `apply_migration` or the dashboard SQL Editor, after the user's explicit OK.
- **One database:** local dev and the hosted site use the same Supabase project, so a dev mistake changes hosted data. RLS and the admin gate still apply.
- **Rotate the publishable key:** rotate in Supabase (Project Settings > API Keys), update `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel (Production), then redeploy (the key is baked in at build time; env edits alone do not change a built deployment) and run section 4. Update the local `.env` too.
- **Change the Supabase URL:** same pattern, update Vercel env and redeploy. A new Supabase host also needs the `connect-src` host in `vercel.json` changed (finding F4: it can drift from `VITE_SUPABASE_URL`).
- **Redeploy without a code change:** Vercel > Deployments > Redeploy.
- **Builds for other branches** get no deployment: `git.deploymentEnabled` in `vercel.json` allows `master` only. To preview another branch, add its name with `true` there (or deploy it with the Vercel CLI).

## 7. Hosted limits

Generator (and its history), Inbox, the bridge health badge, the Bridge settings row and Library Import from Claude are local-only: they need the bridge and the Claude CLI and exist only under `npm run dev`. The hosted site covers prompts, categories, templates and the Library (browse, add, edit, delete).

A Library item deleted on the hosted app stays deleted until you add it again (by hand, or by Import from Claude in the local app). See `.team/adr/ADR-0009-hosted-build-without-bridge.md`.

TODO(verify): Vercel dashboard wording and the Instant Rollback / auto-assign behaviour were not checked against a live project; no Vercel project exists yet.
