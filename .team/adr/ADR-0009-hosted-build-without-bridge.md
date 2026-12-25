# ADR 0009 — Hosted Vercel build of the SPA without the bridge

Status: accepted · Date: 2026-12-09 · Story: DEPLOY

> Owner: **team-architect**. File: `.team/adr/ADR-0009-hosted-build-without-bridge.md`. Extends ADR-0001 (no-deploy assumption lifted for the SPA only); ADR-0002 and ADR-0003 stay in force for local dev, unchanged. Story: DEPLOY, closed (`.team/archive/closed-2026-12-10.jsonl`). Amended by ADR-0022: no Library on hosted.

## Context
- The user wants the SPA reachable on Vercel (static, Production only) against the existing Supabase project `prompt-store` (user decision 2026-12-09, verbatim "OK, làm theo đề xuất").
- The bridge runs the Claude Code CLI and reads `~/.claude` on the admin's machine; it trusts only loopback Host/Origin plus a token the Vite dev proxy injects (ADR-0002, ADR-0003). A static host has no proxy and no CLI.
- `vite.config.ts` default export calls `buildServerConfig(env)` for every command, which throws without `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, so `vite build` on Vercel would fail.
- Generator, Inbox, `HealthBadge` and Library Sync call `/api/*` (`src/app/router.tsx`, `src/components/HealthBadge.tsx`); in a hosted build they could only fail.
- Remote schema already holds migrations 0001–0003 (list_tables 2026-12-09); remote migration names differ from the local files.

## Decision
- Hosted build = same SPA, bridge features off. `vite.config.ts` sets `server` (proxy, token, port checks) only when `command === 'serve'` and defines `__BRIDGE_ENABLED__` = `command === 'serve'`; no new `VITE_*` var.
- When false: Generator, Inbox, `HealthBadge`, Library Sync and the Bridge settings row are not rendered; Library allows Delete (row and multi-select, Supabase-only, owner-only RLS) but no Sync; bridge routes (`/generator*`, `/inbox`) redirect to `/prompts`.
- One Supabase project for local dev and hosted. Vercel env (Production, build-time): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (the CSP-pinned default, ADR-0011); never `SUPABASE_SECRET_KEY`, never `BRIDGE_*`; `ADMIN_EMAIL` no longer needed (admin = account role, ADR-0011). Migrations: MCP `apply_migration` or SQL editor after user OK, never `supabase db push`.

## Alternatives
| Option | Why not |
|---|---|
| (b) Tunnel from the hosted UI to the local bridge | Needs `BRIDGE_TOKEN` in the browser or a non-loopback Host/Origin allowlist; breaks ADR-0002 and ADR-0003 |
| (c) Port the generator to a server function on the Claude API | Per-token cost, a new secret, ~5+ days; Library Sync still impossible (reads `~/.claude`) |
| A `VITE_BRIDGE_ENABLED` env flag | One more public var to set right per environment; the Vite command already says which mode it is |
| A separate Supabase prod project | Single admin, same data wanted in both; doubles migrations and auth setup |

## Consequences
- Good: no new secret, service or dependency; the bridge security model is untouched; the hosted build cannot reach `/api` code paths.
- Good: `__BRIDGE_ENABLED__` is a compile-time constant, so the bundler can drop bridge-only branches (dead code removal `unverified` until `dist` is inspected).
- Bad: hosted users get a subset (prompts, categories, templates, read-only Library); generating and syncing still need local dev.
- Bad: dev and hosted write to the same database, so a dev mistake hits hosted data; RLS and the admin gate still apply.
- Bad: `vite preview` of a build shows the hosted behaviour, not the dev one; `vite build --mode development` still has the bridge off (keyed on command, not mode).
- Needs: a global type declaration for `__BRIDGE_ENABLED__`, and a `define` in the standalone `vitest.config.ts` (it never imports `vite.config.ts`) with tests able to cover both values.
- Supabase Auth Site URL / redirect URLs may need the Vercel origin for email links; `unverified`, a user-side setting.
- Bad (UISET): an item deleted from the Library on hosted comes back only after a local Sync.

## Decision log
- 2026-12-09 · Hosted Library allows Delete (row + multi-select), Sync stays dev-only · user decision "Hiện cả trên Vercel" (UISET); delete is Supabase-only under `library_items_delete` RLS, no migration
- 2026-12-09 · `ADMIN_EMAIL` dropped from Vercel env; Bridge settings row hidden on hosted · ADR-0011, ADR-0010
- 2026-12-19 · Amended by ADR-0022: hosted has no Library (route, nav item, picker, scan code); `/library` redirects to `/prompts`; stored refs show as plain chips (status `unknown`); the Library Delete above no longer applies · LLOCAL, user approved 2026-12-19
