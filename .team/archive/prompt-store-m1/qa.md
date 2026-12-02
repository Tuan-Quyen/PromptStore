Verdict: PASS · r0 · execution · 0 blocking · not-run: cloud-only DB (AC8, AC13, AC16 DB, AC19 DB, AC22, AC22a, AC54, R2), real login (AC2 reload, AC3 message, AC4 real user, AC6 real signOut, AC7 real refresh), T1 spike report review

# prompt-store-m1 — QA

> Owner: **team-qa**. Execution run of M1 (PROM-T1..T6), tier T2, after planning approval (pre-check 3).

## Scope and plan
- Tier: T2 — auth gate, token-injecting proxy, RLS/trigger migration.
- ACs: PROM-AC1-8, 13, 16, 19, 22, 22a, 29, 41-54, E14, E19 (M1 slice) · out: M2-M5 UI, README.
- Environments: local only. Dev servers on ports 5911 (Vite) / 8911 (bridge), fake `VITE_*`, temporary `BRIDGE_TOKEN` in the shell env only. `.env.local` and `.env.live-test.local` never read. Zero cloud requests: the only non-localhost-port request seen was to the fake `http://127.0.0.1:9` (blocked by the browser, `ERR_UNSAFE_PORT`).
- Patched data (labelled): a hand-made Supabase session in `localStorage` (`sb-127-auth-token`, admin email, far-future expiry) to reach the signed-in shell without a GoTrue server. Used for shell, HealthBadge states, sign out; never alone a PASS for login.
- Exit: every AC checked or listed cloud-only · no open blocking finding · `npm test`, `lint`, `typecheck` green · no skipped or weakened test: met.

## Results
- `npm run typecheck`: clean. `npm run lint`: clean. `npm test` (unit + bridge): 22 files, 316 tests pass (288 before + 28 new in `bridge/src/integration.test.ts`); same result with a real-looking `BRIDGE_TOKEN` in the shell (canaries hold).
- `npm run dev` chain: `checkEnv` -> `concurrently` -> bridge started and printed `Bridge listening on 127.0.0.1:8911`; Vite refused to start only because another Vite dev process for this project (PID 25664, port 5811, not started by qa) holds Vite's command lock; `--kill-others-on-fail` then stopped the bridge (correct). Servers were then started separately (`vite --bypass-lock`, `tsx bridge/src/index.ts`).
- `npm run dev` bad env: short `BRIDGE_TOKEN` -> exit 1 "BRIDGE_TOKEN must be at least 32 characters"; missing `BRIDGE_PORT` -> exit 1 naming it; Vite on an occupied port with `strictPort` -> exit 1.
- Proxy: `http://localhost:5911/api/health` -> 200 `{"bridge":"ok","claude":{"available":true,"version":"2.1.333"}}` (Vite injected the Authorization header). Token string absent from `/`, `/src/main.tsx`, `/@vite/env`.
- Guards, curl straight to `127.0.0.1:8911` (Host `localhost:5911` unless noted): no token 401; wrong token 401; `Basic` 401; bare `Bearer` 401; valid token 200 (Host `127.0.0.1:5911` also 200); Host `evil.com` + valid token 403 `forbidden_host`; Host `evil.com` + no token 403; Origin `http://evil.com` / `null` 403 `forbidden_origin`; `Sec-Fetch-Site: cross-site` 403; Origin = Vite origin 200; OPTIONS with foreign Origin 403; `/api/nope`, `/API/health`, `/api/health/` 404 JSON; no `access-control-*` header.
- Login page (1024 and 1920 wide, no horizontal scroll): protected routes `/prompts`, `/prompts?view=favorites` redirect to `/login?next=...`; empty submit shows "Enter your email" / "Enter your password"; "notanemail" shows "Enter a valid email"; fake credentials show "Can't reach Supabase..." (network error mapped). Tab order: email (autofocus) -> password -> Show password -> Sign in -> Theme; focus ring visible.
- Theme toggle: Light/Dark/System menu; choice written to `localStorage['prompt-store-theme']`, survives reload (no flash seen); default follows system (dark here).
- Shell (patched session): `/` -> `/prompts`; sidebar links `/prompts`, `/prompts?view=favorites`, `/generator`, `/generator/history` all render placeholders (no 404); unknown path -> "Page not found"; skip link first in tree; sign out -> `/login`, session key cleared, Back returns to `/login?next=...` (no protected content).
- HealthBadge live: "Bridge OK" + popover "Claude CLI 2.1.333" + Check again; bridge killed -> "Bridge unreachable" (+ Check again); bridge restarted with another token -> "Bridge rejected the token" ("BRIDGE_TOKEN doesn't match..."); bridge allowing another origin -> "Wrong address" with "This page: http://localhost:5911" and no Check again; bridge restored -> recovered to "Bridge OK" on the 30 s poll. One `role=status` "Bridge status: <label>" region present.
- New integration tests, `bridge/src/integration.test.ts` (real `node --import tsx` child, real socket, raw `http.request` with forged Host, cwd outside the repo): tsx + `@shared/*` alias (R4, spec-14) via `checkEnv` exit 0; exit 1 naming the variable for 5 bad envs; loopback IPv4 only (nothing on `::1`); Host `evil.com`, `localhost.evil.com`, wrong port, bridge's own port -> 403 even with a valid token; foreign/`null`/other-port Origin and cross-site / same-site -> 403; 6 bad bearer forms -> 401; no CORS headers; token never in stdout or bodies.

## RTM
| Condition | Ticket | Level · owner | Test | Status |
|---|---|---|---|---|
| Spike (a)-(f) | T1 | manual | report review | not run (`spike/` not checked; git-ignored, no repo effect) |
| .gitignore (`.env*.local`, `spike/`), `.env.example` names only | AC52, AC53, AC47 | static | `git check-ignore`; grep | pass; plain `.env` not ignored (F2) |
| Test env isolation | AC53, E19 | unit | `src/test/env-isolation.test.ts`, `bridge/src/env-isolation.test.ts` | pass |
| `parseAllowedOrigin` | AC43, AC51 | unit | `shared/allowedOrigin.test.ts` | pass |
| Bind 127.0.0.1 | AC41 | unit + socket | `server.test.ts`, `integration.test.ts` | pass |
| 401 / 403 guards | AC42, AC43 | unit + socket + curl | `guard.test.ts`, `integration.test.ts`, curl | pass |
| Health body, claude missing, cache | AC46 | unit + curl | `routes/health.test.ts`, curl | pass |
| Missing env names the variable | E19 | unit + exit codes | `env.test.ts`, `env.test.ts` (src), `integration.test.ts`, `npm run dev` | pass |
| Redirect, `next`, `/` | AC1, AC5 | RTL + browser | `RequireAdmin.test.tsx`, `LoginPage.test.tsx`, `router.test.tsx`, preview | pass |
| Validation, wrong password | AC3 | RTL + browser | `LoginPage.test.tsx`, preview | pass (real server message not run) |
| Admin sign-in, reload | AC2 | RTL (mock) | `AuthProvider.test.tsx` | partial: real reload needs Supabase |
| Non-admin signed out | AC4 | RTL | `AuthProvider.test.tsx` | partial: no real second user |
| Sign out, Back | AC6 | RTL + browser (patched) | preview | pass (patched session) |
| Session expiry toast | AC7 | RTL (event) | `AuthProvider.test.tsx` | partial |
| HealthBadge six states, announce | AC46, D14 | RTL + browser | `HealthBadge.test.tsx`, preview | pass (loading/ok/unreachable/unauthorized/forbidden seen live; claude_missing RTL only) |
| Theme | AC47 | RTL + browser | `ThemeToggle.test.tsx`, preview | pass |
| Keyboard, focus, no h-scroll | AC49, AC50 | browser | Tab walk, 1024/1920 | pass |
| `npm run dev` starts both, proxy | AC51 | e2e | dev run, curl | pass (Vite started separately because of the lock) |
| `@shared` in Vite, Vitest, tsx | R4 | e2e | dev run, `integration.test.ts` | pass |
| RLS, triggers, migration | AC8, 13, 16, 19, 22, 22a, 54 | static + live | `0001_init.sql` read; `rls.live.test.ts` not run | static only; live is the user's |

## Non-blocking and separate
- F1 `BRIDGE_PORT` equal to the Vite port is accepted by `checkEnv` (repro: `BRIDGE_PORT=5811 BRIDGE_ALLOWED_ORIGIN=http://localhost:5811 BRIDGE_TOKEN=<32+> npx tsx bridge/src/checkEnv.ts` exits 0). Still present.
- F2 `.gitignore` does not ignore plain `.env` (`git check-ignore .env` exit 1). Still present.
- F3-F7 (migration): re-read `supabase/migrations/0001_init.sql`; F3 (`is_system=true` insert, no insert guard), F4 (`source_template_id` not in the `updated_at` ignored list), F5 (name stored untrimmed), F6 (lock note says "instant" but the FK lock is held until the transaction ends) are present by reading; F7 (explicit grants to `authenticated`) cannot be decided offline. All minor, none breaks an AC for the single admin.
- New N1: `vite.config.ts` imports `./shared/allowedOrigin` and `./shared/constants` without extension; Vite 8 prints a `configLoader: 'native'` deprecation warning on every start (spec-17). Non-blocking now, breaks in a future Vite major.
- Environment note: Vite's command lock blocks a second `npm run dev` while another Vite dev server for this repo runs (PID 25664 on 5811, bridge on 8811 were already running and left alone).
- Placeholder only: the Favorites view heading reads "All prompts" (M2 builds it).

## Residual risk
- Any request reaching the Vite port is authorised by the proxy (ADR-0002); accepted by the user.
- Vite binds `localhost` only (resolves to `::1` here): `http://127.0.0.1:5911` is not served, only `http://localhost:5911`; the bridge allowlist names both, harmless.
- Spike may change `buildClaudeArgs` (R1); M1 only uses `--version`.

## Decision log
- 2026-12-02 · M1 E2E used process-env overrides and a patched localStorage session, no `.env.local` · avoids the cloud and the user's secrets
- 2026-12-02 · Added `bridge/src/integration.test.ts` (real process, forged Host) · the only test that proves Host guard over a real socket and the tsx alias
- 2026-12-02 · Verdict PASS for the local scope; cloud/real-login checks listed as not run
