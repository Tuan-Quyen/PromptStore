# ADR 0002 — Bridge bearer token is injected by the Vite dev proxy

Status: accepted · Date: 2026-12-02 · Item: prompt-store

> Owner: **team-architect**. File: `.team/adr/ADR-0002-bridge-token-via-vite-proxy.md`.

## Context
- The bridge must require a bearer token read from `.env` (PROM-AC42; file renamed from `.env.local` by user request 2026-12-02) and reject foreign Host/Origin (PROM-AC43).
- The browser reaches the bridge only through the Vite proxy `/api` (PRODUCT Context).
- Vite exposes only `VITE_*` vars to client code; `loadEnv(mode, cwd, '')` reads any var inside `vite.config.ts` (Vite docs: config, loadEnv).
- `server.proxy` options extend `http-proxy-3` `ServerOptions`, which has `headers`: "extra headers to be added to target requests" (Vite docs server-options; http-proxy-3 README Options).
- User decision 2026-12-02: Token "Vite proxy gắn header (Recommended)".

## Decision
- `BRIDGE_TOKEN` (no `VITE_` prefix) lives in `.env` (git-ignored); `vite.config.ts` loads it with `loadEnv` and throws if missing (PROM-E19).
- `server.proxy['/api']`: target `http://127.0.0.1:<BRIDGE_PORT>`, `changeOrigin: false`, `headers: { Authorization: 'Bearer <token>' }`.
- Frontend code never sees the token. The bridge's Host, Origin, `Sec-Fetch-Site` and content-type checks (ADR-0003) are the CSRF / DNS-rebinding defence.

## Alternatives
| Option | Why not |
|---|---|
| `VITE_BRIDGE_TOKEN` sent by frontend fetch | Token compiled into served JS; anything that loads the dev bundle can read it and call the bridge directly |
| No token, Host/Origin checks only | Violates PROM-AC42 (bearer required) |
| Bridge verifies the Supabase JWT | Bridge needs Supabase config + JWT verification; user asked for a token in the env file |

## Consequences
- Good: token never in the browser bundle, devtools or git; one place sets it.
- Bad: any request reaching Vite with an allowed Host/Origin is authorised automatically, so those checks are load-bearing and unit-tested.
- Bad: calling the bridge directly (curl) needs the token and an allowed Host header; README documents it.
- Bridge tests exercise the token check without Vite (Hono `app.request()`); the end-to-end proxy path is checked once in M1 (PROM-AC51).
- `unverified` until M1 runs: the static `headers` value replaces a browser-sent `Authorization` rather than duplicating it; frontend never sends one, so no impact either way.
