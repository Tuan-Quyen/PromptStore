Verdict: PASS · r1

# prompt-store-m1 — security

> **T2 only.** Owner: **team-security**. PASS = no open blocking finding. Never write secret values.

## Scope
- In scope: whole untracked tree for M1 (PROM-T1..T6): `bridge/src`, `shared`, `vite.config.ts`, `vitest.config.ts`, `src/lib`, `src/features/auth`, `index.html`, `supabase/migrations/0001_init.sql`, `.gitignore`, `.env.example`. Not read: `.env.local`, `.env.live-test.local` (hard rule).
- Trust boundaries: browser → Vite dev server (Host check, proxy adds bearer) → bridge on 127.0.0.1 (guard chain) → `claude --version` child process; browser → Supabase (anon key + user JWT, RLS); `.env*.local` at rest.
- Scanners: `npm audit` → 0 vulnerabilities (prod and all deps); secret-pattern grep (JWT, `sb_secret_`, `service_role`, `sk-ant-`, AKIA, PEM, `*.supabase.co`) over the untracked tree → only fake fixture `abc.supabase.co` in `src/lib/env.test.ts`; `git check-ignore` → `.env.local`, `.env.live-test.local`, `spike/` ignored.
- Not run: gitleaks / trufflehog (not installed, install needed).
- Dynamic probes (scratch dir, canary env, ports 5299/8899, real `.env.local` never loaded): Vite build with canary `BRIDGE_TOKEN` → token absent from `dist`, fake `VITE_*` present (positive control).
- Dev probes via Vite: same-origin `/api/health` 200; `Host: evil.com` 403 (Vite allowedHosts); `Origin: http://evil.com` 403 `forbidden_origin`; `Sec-Fetch-Site: cross-site` 403; client `Authorization: Bearer wrong` overridden by proxy (200, ADR-0002 unverified point now verified).
- Direct bridge probes: no token, own Host → 403 `forbidden_host`; spoofed allowed Host, no token → 401; listener `127.0.0.1:8899` only (netstat). `/.env.local` and `/@fs/.../.env.local?import&raw` → 403 (Vite fs.deny).
- Code review: spawn is `execFile(bin, ['--version'], { shell:false, timeout:5000, windowsHide, SIGKILL })`; `.cmd/.bat` `CLAUDE_BIN` refused; bearer via SHA-256 + `timingSafeEqual`; errors never echo the token; `onError` returns a generic 500.
- SQL: no SECURITY DEFINER; every function `set search_path = ''`; RLS on all 3 tables, owner-only policies `to authenticated`, no anon policy; same-owner composite FKs block cross-tenant references; RPC execute revoked from `public, anon`.
- Auth: admin gate fails closed (blank email never matches), wrong account signed out; `safeNext` rejects `//`, backslash, control chars; no `dangerouslySetInnerHTML`/`eval` in `src`.
- Skipped: Claude generation args (`--tools ""`, `buildClaudeArgs`, run timeout/kill) — M4 scope, not in M1 code; live RLS test (hits Supabase cloud, forbidden).

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| none | – | – | – | – | – | – |

## Notes for later milestones (not findings)
- M4: `generator_sessions.claude_session_id` is user-writable; validate it as a UUID in the bridge before `--resume` to prevent flag injection.
- M5 README: Supabase sign-up must be disabled (PROM-AC52); until then any self-signed-up user can store own rows (RLS-isolated, admin gate blocks UI).
