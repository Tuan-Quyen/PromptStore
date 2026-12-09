# ADR 0010 — Bridge config in a generated local file; the browser pairs by URL + token

Status: accepted (user Q1 "A: nhập URL + token", 2026-12-09) · Date: 2026-12-09 · Story: UISET

> Owner: **team-architect**. File: `.team/adr/ADR-0010-bridge-paired-from-browser.md`. Supersedes ADR-0002. Amends ADR-0003 §2 (guard order, Host = bridge port, CORS) and §5 (timeout from the settings store), ADR-0006 (extra plugin dirs settable by a token holder). Detail: `.team/archive/app-ui-settings/system-design/app-ui-settings.md`.

## Context
- User decision 2026-12-09, verbatim: "Toàn bộ thông số config trong .env sẽ được chuyển thành dạng dynamic settings connection (ngoại trừ phần test). Lưu ý: Brigde local ko hiện trên vecel." and a Bridge item whose dialog takes user input and a Connect button.
- Today `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN` are read at startup by both `vite.config.ts:buildServerConfig` and `bridge/src/env.ts:loadEnv`; the proxy injects the token (ADR-0002), so the page is authorised automatically.
- Without `.env`, both processes need another source, and a Connect dialog needs something to enter.

## Decision
- The bridge owns `.data/bridge.json` (git-ignored): created on first start with a random token, default port and allowed origin; invalid file → exit naming the field. Port, token, allowed origin change only by file edit + restart; `claudeTimeoutMs` and `extraPluginDirs` also via token-guarded `PUT /api/settings`, applied live.
- Vite has no proxy and reads no `BRIDGE_*`. The dev SPA, signed in only (not on the sign-in screen), stores `{url, token}` in `localStorage` after a successful `GET /api/health`, and calls the bridge directly; the bridge answers CORS only for the exact allowed origin, checks Host against its own port, keeps bearer + loopback bind.
- Hosted build: no bridge code (`__BRIDGE_ENABLED__`, ADR-0009), checked by `npm run verify:dist`.
- The dev origin is private to this app: Vite serves only on `localhost:shared/constants.ts:DEV_SERVER_PORT` (4717, not Vite's shared default 5173) with `strictPort`; the bridge port must differ from the allowed origin's port. A file holding exactly the old default origin `http://localhost:5173` is migrated on load (UISET F1).

## Alternatives
| Option | Why not |
|---|---|
| Keep the proxy; Vite reads the token from `.data/bridge.json` | Safer (token never in the browser) but the dialog has nothing to enter; user chose A over it (Q1) |
| Token in a pairing URL (`#bridge=…`) | Lands in browser history |
| Allowlist/port/token editable over HTTP | A token holder could widen its own allowlist |
| `Access-Control-Allow-Origin: *` | Any site's requests become readable once a token leaks |

## Consequences
- Bad: the token sits in the dev origin's `localStorage`; any script in that page can read and reuse it. Today the same script can already call `/api` through the auto-authorising proxy, and a stolen token is only usable from the same machine (loopback bind + Host check), where `.data/bridge.json` is readable anyway. Net new exposure: persistence in the browser profile.
- Bad: CORS becomes load-bearing; guard tests must prove a foreign Origin gets 403 without CORS headers and no `Allow-Credentials` is ever sent.
- Bad: a token holder can point the read-only scan at other absolute folders (≤ 20); scan limits of ADR-0006 unchanged.
- Good: Vite and the bridge no longer share config; `npm run dev` needs no `BRIDGE_*`; `promptSend.ts` reads the file directly.
- Security (F1): browser storage is per origin, and `localhost:5173` is every Vite project's default, so any other local project served there could read `promptstore.bridge` (URL + token) or rewrite `promptstore.supabase`. Mitigation: the fixed, uncommon port 4717 with `strictPort` (no silent drift to a neighbour's port).
- Migration (F1): `config.ts:loadBridgeConfig` rewrites `allowedOrigin` only when it equals the old default `http://localhost:5173` (trailing `/` ignored); any other origin is the user's choice and stays. Existing pairings were stored under the old origin, so the user pairs once more (and re-enters a saved Supabase connection) on 4717.
- Residual risk (F1): any other local process that serves on 4717 while the dev server is down gets the same origin and its storage; `strictPort` only stops Vite from moving, not others from binding. Accepted for a single-admin dev machine.
- File mode (F3): new files are written 0600; an existing file is `chmod 0600` on every load (best effort, a failure never stops the bridge).
- `unverified`: file mode 0600 on Windows (ignored); Chrome Local Network Access on `localhost` → `127.0.0.1` (both loopback, expected no prompt).

## Decision log
- 2026-12-09 · Dev server pinned to port 4717 with `strictPort`; old default origin 5173 migrated on load; config file chmod 0600 on load · security F1, F3: 5173 is shared by every Vite project and its localStorage with it
