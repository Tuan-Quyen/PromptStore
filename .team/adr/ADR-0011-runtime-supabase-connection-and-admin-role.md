# ADR 0011 — Supabase connection chosen at runtime while signed out; admin gate by app_metadata role

Status: accepted (user decisions 2026-12-09) · Date: 2026-12-09 · Story: UISET

> Owner: **team-architect**. File: `.team/adr/ADR-0011-runtime-supabase-connection-and-admin-role.md`. Amends ADR-0009 (Vercel `VITE_SUPABASE_*` become the pinned default; `ADMIN_EMAIL` no longer a build input). Detail: `.team/archive/app-ui-settings/system-design/app-ui-settings.md`.

## Context
- User decisions 2026-12-09: all `.env` config except tests becomes runtime settings; "lúc ở màn login có hiển thị nút settings để config. Còn khi login rồi thì phần supabase chỉ được view, ko edit được."; admin gate "Role trong tài khoản"; hosted CSP "ghim project hiện tại".
- `src/lib/supabase.ts` builds the client at import from `getEnv()`; five `api.ts` files and ~25 test mocks import that `supabase` export.
- The admin gate compares the session email with `VITE_ADMIN_EMAIL_SHA256`, baked by `vite.config.ts` from `ADMIN_EMAIL`.
- The publishable key is public by design (RLS); the secret key must never reach the browser (contract.out).

## Decision
- URL + publishable key live in `localStorage`, else build defaults `VITE_SUPABASE_*`, else a pre-router connect screen. They are edited only while signed out (Settings on the sign-in screen); signed in, the Supabase item is view-only. Connect = validate (reject secret / service_role keys; hosted: host must equal the pinned default) → probe `GET /auth/v1/settings` → save → reload.
- Admin = `session.user.app_metadata.role === 'admin'`, set only with the secret key by `npm run admin:create` (also on an existing user, password untouched). No admin value in the bundle.

## Alternatives
| Option | Why not |
|---|---|
| Edit while signed in | The reload would drop the working session; user chose sign-in-only edit |
| Swap the client at runtime | Rewires every `api.ts`, auth listener and query cache; a reload is equivalent for a rare action |
| Keep the `ADMIN_EMAIL` hash at build | Leaves a required build input; user chose the account role |
| Admin email typed in Settings | Self-declared admin; gate meaningless |
| Widen hosted CSP to `*.supabase.co` | Wider exfiltration target; user chose the pin |

## Consequences
- Good: `npm run dev` and `vite build` need no admin value; dev needs no Supabase value; hosted works out of the box with its Vercel defaults.
- Good: `app_metadata` is writable only with the secret key; the gate is stronger than a public hash; isolation stays RLS.
- Bad: the existing admin must run `npm run admin:create` once, or is locked out (runbook step).
- Bad: changing project = sign out, edit, reload, sign in again (sessions are per project).
- Bad: hosted can only reach its pinned project; another project needs a `vercel.json` CSP edit and new Vercel env.
- Security (F1): `localStorage['promptstore.supabase']` is readable and writable by anything on the same origin. On Vite's shared default `localhost:5173` another local project could point this app at its own Supabase project (credential capture at sign-in) or read the saved values. Mitigation: dev origin fixed at `localhost:4717` with `strictPort` (ADR-0010). Residual: another process serving on 4717 while the dev server is down; the hosted origin is unaffected. After the port move the dev origin starts with empty storage, so a saved connection is entered once more (build defaults still apply).
- `unverified`: invalid `sb_publishable_` key → 401 on `/auth/v1/settings` (spike first, fallback `/rest/v1/`); `updateUserById` merging other `app_metadata` keys.

## Decision log
- 2026-12-09 · Saved Supabase connection protected by the private dev origin `localhost:4717` (ADR-0010) · security F1: a shared 5173 origin let other projects rewrite `promptstore.supabase`
