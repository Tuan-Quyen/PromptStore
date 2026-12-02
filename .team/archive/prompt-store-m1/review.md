# prompt-store-m1 — Code review

> Owner: **team-code-reviewer**. Step 4, M1 (PROM-T1..T6), tier T2. Verdict: PASS (no blocking finding).

## Evidence
- `npm run lint`: clean. `npm run typecheck`: clean. `npm test`: 21 files, 288 tests passed (also with real-looking `BRIDGE_*` / `VITE_*` exported in the shell: still 288 passed, isolation holds).
- `npx tsx bridge/src/checkEnv.ts`: fake valid env exits 0 (`@shared/*` alias works under tsx); a 5-char token exits 1 naming `BRIDGE_TOKEN`.
- Real bridge (8811) + Vite (5811), fake token: `/api/health` through Vite 200 with Claude 2.1.333; a spoofed `Authorization` from the client is overridden by the proxy; direct call without token 401; `Host: evil.com` 403 `forbidden_host`; `Sec-Fetch-Site: cross-site` 403 `forbidden_origin`. Servers stopped afterwards.
- `app.request()` probe: `/api`, `/api/`, `/api//health`, `/%61pi/health` all guarded (401); `/API/health` 404; cross-origin preflight 403 with no CORS headers.
- Not run: `npm run test:live` and the migration (cloud, forbidden); R2 Dashboard steps; browser E2E (qa).

## Findings
- F-new-1 (minor, non-blocking): `BRIDGE_PORT` equal to the Vite port is accepted. Repro: `BRIDGE_PORT=5811 BRIDGE_ALLOWED_ORIGIN=http://localhost:5811 BRIDGE_TOKEN=<32+ chars> npx tsx bridge/src/checkEnv.ts` exits 0. File `bridge/src/env.ts:loadEnv`.
- Nit: `.gitignore` ignores `.env*.local` only (matches AC52) but not a plain `.env`.
- Nit: Vite warns that `vite.config.ts` uses extensionless relative imports (`configLoader: 'native'`).
- Nit: HealthBadge `ok` shows an icon, DESIGN says a dot (icon + text kept; not a defect).

## Credit
Own bearer check with digest compare, strict Host/Origin/Sec-Fetch-Site chain, health cache only for success, env isolation canaries, safeNext hardening, six-state HealthBadge with announce-on-change, and the T1 spike report answering (a)-(f) with evidence.
