# app-ui-settings — system design

Status: draft

> Story `.team/stories/UISET.json` (AC1–AC10 = `contract.accept` in order). ADRs: ADR-0010 (bridge paired from the browser), ADR-0011 (runtime Supabase connection, admin role, edit only while signed out), ADR-0009 amended (hosted Library delete). User answers 2026-12-09: Q1 A, Q2 A, Q3 role, Supabase edit only on the sign-in screen, Library Delete also on Vercel.

## Approach
- Connection values move from build/start-time env to runtime: Supabase URL + publishable key in browser `localStorage`; bridge port/token/origin in a bridge-owned file `.data/bridge.json`, generated on first start; the browser pairs with the bridge by URL + token (ADR-0010).
- Supabase is edited only while signed out: the sign-in screen carries a Settings button; signed in, the Supabase item is view-only. Changing project = sign out → Settings on the sign-in screen → Connect.
- The Supabase client is built once at import from the resolved config; saving a new connection reloads the page. Trade-off: a reload, in exchange for no client swap, no auth-listener rewiring, no stale cache. Signed-out-only editing means a reload never drops a live session.
- Admin gate leaves the build: `user.app_metadata.role === 'admin'`, set by `npm run admin:create` with the secret key (ADR-0011).
- Vite no longer proxies `/api` or reads `BRIDGE_*`; the SPA calls the bridge directly (CORS, exact-origin allowlist). Hosted build: `__BRIDGE_ENABLED__ = false` (ADR-0009) drops every bridge module, including the Bridge settings row; CSP stays pinned to the current project host.
- Small parts (bulk delete, detail dialog, heart, colours, ripple) are frontend-only on existing RLS; no migration. Library Delete also ships on hosted (ADR-0009 amended).

## Components and files
| Area | Files | Change |
|---|---|---|
| Supabase config | `src/lib/connection/supabaseConfig.ts` (new), `src/lib/env.ts` | Zod schema, storage, resolve, probe, hosted host rule (§ Contracts); `env.ts` keeps only build defaults `VITE_SUPABASE_*` |
| Bootstrap | `src/main.tsx`, `src/lib/supabase.ts`, `src/app/ConnectSupabaseScreen.tsx` (new; replaces `ConfigErrorScreen.tsx`, deleted) | No config → pre-router screen in the sign-in frame with a "Connect to Supabase" card, no sign-in form (no `supabase` import); else import App; `supabase.ts` reads `resolveSupabaseConfig()` at import |
| Sign-in Settings | `src/features/auth/LoginPage.tsx`, `src/app/PublicLayout.tsx`, `src/features/settings/{LoginSettingsButton,SupabaseConnectDialog,SupabaseConnectForm}.tsx` | Settings button on the sign-in screen: Supabase row only, editable; probe on mount, attention badge on failure |
| Admin gate | `src/features/auth/{AuthProvider.tsx,schema.ts,fakeSupabase.ts}`, `scripts/{adminBootstrap.ts,createAdmin.ts}`, `vite.config.ts`, `vitest.config.ts`, `src/vite-env.d.ts` | `isAdminUser(user)` replaces `isAdminEmail`; script sets `app_metadata.role='admin'` on create and on an existing user (password untouched); `adminEmailSha256` define and `VITE_ADMIN_EMAIL_SHA256` removed |
| Bridge config | `bridge/src/config.ts` (new; replaces `env.ts`), `bridge/src/index.ts`, `bridge/src/checkEnv.ts`, `scripts/bridgeToken.ts` (new), `package.json`, `shared/constants.ts` | File schema, load-or-create, atomic write, live settings store; `npm run bridge:token` prints URL + token |
| Bridge guard | `bridge/src/guard.ts`, `shared/allowedOrigin.ts`, `bridge/src/app.ts` | Host = bridge's own port; CORS preflight + headers for the allowlisted origin; order § Contracts |
| Bridge settings API | `bridge/src/routes/settings.ts` (new), `shared/bridgeSettings.ts` (new), `bridge/src/routes/{generator,inbox,library}.ts`, `bridge/src/app.ts` | `GET/PUT /api/settings`; timeout and extra dirs read per run/scan from the store |
| Vite + scripts | `vite.config.ts`, `src/lib/viteConfig.test.ts`, `scripts/promptSend.ts` | `server` = `localhost:DEV_SERVER_PORT`, `strictPort`, no proxy; `promptSend` reads `.data/bridge.json`, calls the bridge directly |
| Browser bridge client | `src/lib/connection/bridgeConfig.ts` (new), `src/lib/bridge.ts`, `src/lib/queryKeys.ts` | Stored `{url, token}`; `bridgeFetch` prefixes URL, adds `Authorization`; `not_configured`; `getSettings`/`putSettings` |
| Shell Settings | `src/features/settings/{SettingsMenu,ConnectionStatus,SupabaseConnectionView,BridgeConnectDialog,index}.tsx`, `src/app/Layout.tsx`, `src/components/HealthBadge.tsx` | Footer "Settings": Supabase (view-only) + Bridge (dev only); HealthBadge popover gets "Open bridge settings" |
| Hosted gate | `scripts/verifyDist.ts`, `src/app/hosted.test.tsx` | Leftovers + `/api/settings`, bridge storage key; admin-hash check removed; Vercel: `VITE_SUPABASE_*` required and its host must be in the CSP `connect-src` |
| Prompts | `src/features/prompts/{api.ts,hooks.ts,PromptListPage.tsx,PromptCard.tsx}`, new `DeletePromptsDialog.tsx`, `PromptDetailDialog.tsx` | Selection + bulk delete; card click opens detail |
| Library | `src/features/library/{api.ts,hooks.ts,LibraryList.tsx,LibraryPage.tsx,LibraryDetail.tsx}`, new `DeleteLibraryItemsDialog.tsx` | Row Delete + multi-select, both builds; missing-item delete loses its `__BRIDGE_ENABLED__` gate (`LibraryDetail.tsx:144`) |
| Visual | `src/components/FavoriteToggle.tsx`, `src/app/navigation.ts`, `src/index.css`, card/row/nav class names | Heart icon; per-icon colour tokens; CSS ripple, off under `prefers-reduced-motion` |
| Docs (writer) | `.env.example`, `.team/docs/runbooks/prompt-store.md`, `README.md` | New env list, pairing, one-time `npm run admin:create`, changing project |

## Contracts

### Supabase connection (browser)
- Storage `localStorage['promptstore.supabase']` = `{ url, publishableKey }`, read through Zod; invalid JSON = absent.
- `SupabaseConfig`: `url` = absolute `https://` origin (no path/query, trailing `/` stripped), or `http://localhost|127.0.0.1:<port>` in the dev build only. `publishableKey` trimmed, 1–512 chars; rejected if it starts with `sb_secret_` or is a JWT with payload `role` = `service_role` (`secret_key`). Never stored on reject.
- Hosted rule: when `!__BRIDGE_ENABLED__` and a build default exists, `url` host must equal the build default host (the CSP-pinned project, Q2 A) → else `host_not_allowed`, no request.
- `resolveSupabaseConfig()` = stored value, else build defaults if both valid, else `null`. Source shown in view-only: `saved` | `default`.
- `probeSupabase(config, signal)`: `GET <url>/auth/v1/settings`, header `apikey`, 10 s → 200 `connected`; 401/403 `invalid_key`; abort by timeout `timeout`; network/CORS/CSP `unreachable`; other `unexpected`. `unverified`: an invalid `sb_publishable_` key gets 401 here; S2 starts with a one-call spike, fallback `GET /rest/v1/`.
- Edit is reachable only signed out (sign-in screen, or the pre-router screen when no config). Connect: validate → probe → save → `location.reload()`; failure keeps the old value. "Forget saved connection" (only when `source = saved`) clears storage and reloads.
- Signed in: view-only `SupabaseConnectionView`: status chip (probe), Project URL, publishable key in full (public by design), source, the note "To change the project, sign out and use Settings on the sign-in screen." No inputs, no Edit, no Disconnect.
- Probe query `queryKeys.supabaseProbe`: on sign-in screen mount and when either Settings opens; `staleTime` 5 min; no polling.

### Admin gate
- `isAdminUser(user) = user?.app_metadata?.role === 'admin'` (pure, `schema.ts`); `AuthProvider` flow otherwise unchanged. Still UX only; isolation stays RLS + sign-up disabled (PROM-AC8).
- `adminBootstrap`: create with `app_metadata: { role: 'admin' }`; existing user → `auth.admin.updateUserById(id, { app_metadata: { role: 'admin' } })`, password never sent (merge of other keys `unverified`; test asserts `role` only).

### Bridge config file `.data/bridge.json` (git-ignored via `.data/`)
- Path `config.ts:defaultConfigPath`: env `BRIDGE_CONFIG_PATH` (trimmed, non-empty) if set, else `<project>/.data/bridge.json`. The override exists for tests and tools; not documented for users.
- `{ version: 1, port, token, allowedOrigin, claudeTimeoutMs, extraPluginDirs }` (strict). Defaults: `port` `shared/constants.ts:BRIDGE_DEFAULT_PORT` (8787), `token` 32 random bytes hex, `allowedOrigin` `http://localhost:<DEV_SERVER_PORT>` (4717), `claudeTimeoutMs` 120000, `extraPluginDirs` [].
- Rules: `port` 1–65535 and ≠ the port of `allowedOrigin` (else issue on `port`); `token` ≥ `BRIDGE_TOKEN_MIN_LENGTH`; `allowedOrigin` passes `parseAllowedOrigin`; `claudeTimeoutMs` integer 1000–3,600,000; dirs ≤ 20, each absolute (`path.isAbsolute` on the bridge OS), ≤ 1024 chars, no NUL.
- Missing → created (mode 0600; ignored on Windows). Existing → `chmod 0600` on every load, best effort (F3). Invalid → exit 1 naming field and file, never a value. Writes: temp file + rename. Bridge start log names `npm run bridge:token`, never prints the token.
- Migration on load: `allowedOrigin` exactly `http://localhost:<LEGACY_DEV_SERVER_PORT>` (5173, trailing `/` ignored) → rewritten to the 4717 default and saved before use; any other origin untouched (F1, ADR-0010).

### Dev server origin
- Vite serves only on `localhost:DEV_SERVER_PORT` (4717) with `strictPort` (`vite.config.ts:buildServerConfig`): 5173 is every Vite project's origin, and that origin's `localStorage` holds the bridge token and the Supabase connection (F1). Threat, migration and residual risk: ADR-0010, ADR-0011.
- Restart needed: `port`, `token`, `allowedOrigin` (file only, never over HTTP). Live: `claudeTimeoutMs` (next run), `extraPluginDirs` (next scan).

### Bridge HTTP (changes to ARCHITECTURE § Bridge API)
| Check (in order) | Failure |
|---|---|
| `Host` ∈ `127.0.0.1:<port>`, `localhost:<port>` (bridge's own port) | 403 `forbidden_host` |
| `Origin` absent or ∈ `parseAllowedOrigin(allowedOrigin).origins`; `OPTIONS` with allowed Origin → 204, `Access-Control-Allow-Origin: <origin>` (echoed, never `*`), `-Methods: GET, POST, PUT, DELETE`, `-Headers: Authorization, Content-Type`, `-Max-Age: 600`, `Vary: Origin`; never `-Allow-Credentials` | 403 `forbidden_origin`, no CORS headers |
| `Sec-Fetch-Site` `cross-site`/`same-site` only with an allowed Origin present | 403 `forbidden_origin` |
| Bearer (`bearerGuard`, unchanged) | 401 `unauthorized` (with CORS headers) |
| POST/PUT JSON + Zod body | 415 / 400 |
- `GET /api/settings` → 200 `BridgeSettingsView` = `{ claudeTimeoutMs, extraPluginDirs, port, allowedOrigin }`; never the token.
- `PUT /api/settings` body `BridgeSettingsPatch` = `{ claudeTimeoutMs?, extraPluginDirs? }` (strict; rules above; `shared/bridgeSettings.ts`) → 200 view. Errors: 400 `invalid_request` (message names the field; for dirs `extraPluginDirs.<index>`), 415, 401, 403, 500 `config_write_failed` (store unchanged).
- `GET /api/health` unchanged; it is the Connect test.

### Bridge pairing (browser, dev build only, signed in only)
- Storage `localStorage['promptstore.bridge']` = `{ url, token }`; `url` = `http://127.0.0.1|localhost:<port>`, no path; `token` ≥ 32 chars.
- Blank token on Connect reuses the stored token only when the entered URL's origin equals the stored URL's origin; another origin needs the token typed (else `invalid_token`), so a saved token is never sent to a new address (F2, `bridgeConfig.ts:connectBridge`).
- Connect: validate → `GET <url>/api/health` with bearer, 10 s → 200 save, invalidate `queryKeys.health`; 401 `unauthorized`; 403 `forbidden`; timeout `timeout`; `TypeError`/CORS `unreachable`; other `unexpected`. Failure never saves; a stored pairing stays live until a new one succeeds. Disconnect clears storage.
- Not on the sign-in screen: bridge features are behind `RequireAdmin`; one fewer pre-auth surface.
- No stored value → `bridgeFetch` throws `BridgeError('not_configured')` without a request; `HealthState` gains `not_configured`, no retry.

### Dialog fields and states (designer reconciliation)
- Sign-in Settings: Supabase row only (both builds). Shell Settings: Supabase (view-only) + Bridge (dev build). Row chips: Supabase `checking` · `connected` · `error`; Bridge `not_configured` · `checking` · `connected` · `claude_missing` (warning) · `error`.
- Supabase edit dialog (signed out): Project URL (mono text, prefilled from resolved config), Publishable key (plain mono text, prefilled, not masked: confirms designer assumption). Buttons Cancel, Connect; Forget saved connection when `source = saved`. Errors: `invalid_url`, `secret_key` ("This is a secret key. Use the publishable key."), `host_not_allowed` (hosted: "This deployment only connects to <host>."), `invalid_key`, `timeout` (10 s), `unreachable`, `unexpected`. Connected → reload to the sign-in screen.
- Supabase signed in: view per § Supabase connection; replaces designer S8 connected/Edit/Disconnect and the "managed" row. Copy "Connecting to a different project signs you out." and the Supabase Disconnect AlertDialog are dropped.
- Bridge dialog: Address (mono, default `http://127.0.0.1:8787`), Access token (`type="password"`, Show/Hide, never prefilled; placeholder "Saved — leave blank to keep" when paired; hint "Run `npm run bridge:token` in the project folder.", replacing "Printed by the bridge when it starts."). Blank token on reconnect = keep the stored one, same origin only (§ Bridge pairing). Errors: `unreachable`, `unauthorized`, `forbidden` (shows `window.location.origin`), `timeout`, `unexpected`.
- Bridge settings (paired only): Claude timeout in whole seconds 1–3600 (API ms = s × 1000; a stored value shows `ceil(ms / 1000)`); Extra plugin folders, one per line, blank lines ignored, ≤ 20, each ≤ 1024 chars; client check = starts with `/`, `X:\` or `\\` (bridge is authoritative). Save states: saving · saved toast · `invalid_request` mapped to the field/line · `config_write_failed` ("Couldn't save the bridge settings.") · connection errors as above. Read-only port and allowed origin with "Edit `.data/bridge.json`, then restart `npm run dev`."
- First run (no Supabase config): `ConnectSupabaseScreen` renders the sign-in frame (`PublicLayout` look) with a "Connect to Supabase" card and no sign-in form, as the designer spec has it. It stays a separate pre-router component because `LoginPage` imports `@/lib/supabase`, which needs a config at import. Connected → reload → sign-in screen.
- FL11 (saved connection unreachable) lives on the sign-in screen: probe failure → attention badge on Settings + Alert "Can't reach your Supabase project" with Open settings.
- Designer points settled (2026-12-09):
  - Sign-in screen probes Supabase on open (mount) and shows the chip; the shell probes on mount and when Settings opens; `staleTime` 5 min, no polling.
  - Hosted error copy host = host of build-time `VITE_SUPABASE_URL`, which is the CSP-pinned host (verify:dist checks they match).
  - First run inside the sign-in frame: agreed (above).
  - Bridge paired state shows only "Token saved", never any characters of the token.
  - Publishable key is NOT masked (plain mono input, full value in the view-only state); the designer's password field with Show should revert. Only the bridge token is masked.

### Bulk delete and detail
- One helper `src/lib/chunkedDelete.ts:deleteInChunks(ids, run, check)` (F9): chunks of `DELETE_CHUNK` (100; URL limit `unverified`), sequential; `run` = `delete().in('id', chunk).select('id')`. Returns `{ deleted, failed }`.
  - An id counts as deleted when the delete returned it. A chunk error → whole chunk `failed`, next chunk still runs.
  - Ids not returned → one `check` per chunk = `select('id').in('id', missing)`: still present → `failed` (RLS kept it, 0 rows, no error); absent → already gone, counts as `deleted`; check error → `failed` (F13). No check when every id came back.
- `prompts.api.removeMany(ids)` = `deleteInChunks` on `prompts`. Hook follows `hooks.ts:useDeletePrompt`: drop deleted ids from `promptKeys.lists` caches, no refetch.
- `library.api.removeItems(ids, plugins)` = `deleteInChunks` on `library_items`; a selected plugin is expanded to its children's ids from `buildLibraryView`, `plugins` maps plugin id → child ids. Row Delete = the same call for one row.
  - Order (F12): non-plugin rows first; a plugin row goes in a second pass only when every child was requested and deleted, else it stays and is `failed`, so no child is orphaned. Client-side order, no transaction, no migration.
- RLS: owner-only delete policies `0001_init.sql:prompts_delete`, `0002_library_catalog.sql:library_items_delete`, `grant delete` to `authenticated`; no delete trigger on `library_items`. No migration. Hosted delete works the same (Supabase only); nothing re-adds a deleted item there until a local Sync.
- Selection state lives in the page (`Set<id>`), cleared on filter/search change. Card click → `PromptDetailDialog`; template with variables → "Fill and copy" opens `QuickUseDialog` (unchanged).

## Data and migrations
none (owner-only RLS delete policies exist; `app_metadata` set through the Auth Admin API).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Existing admin lacks `app_metadata.role` | Locked out after deploy | Runbook: `npm run admin:create` once before using the new build |
| Bridge token readable by scripts in the dev page | Same reach as today's auto-authorising proxy; now persisted in the profile | ADR-0010; exact-origin CORS, Host check, loopback bind; no bridge code in hosted (verify:dist) |
| CORS misconfiguration | Foreign sites read responses | Guard tests: foreign Origin → 403 without ACAO; never `Allow-Credentials` |
| Client-set `extraPluginDirs` | Token holder points the read-only scan elsewhere (amends ADR-0006) | Absolute only, ≤ 20; scan limits unchanged |
| Probe semantics | Wrong status for a bad key | S2 spike; fallback endpoint |
| Hosted delete without Sync | Deleted Library items stay gone on hosted until a local Sync | S5 copy says so; user decision |
| Saved Supabase config unreachable at start | App loads, sign-in fails | Sign-in Settings badge + Alert; edit there |
| Shared dev origin (F1) | Another local app on the dev origin reads the bridge token or rewrites the Supabase connection | Fixed port 4717 + `strictPort`; old-origin migration; residual (another process on 4717 while dev is down) accepted in ADR-0010 |
| Bulk delete partly blocked (F12, F13) | UI claims a delete that did not happen; orphaned plugin children | Returned-id check + follow-up `select`; plugin deleted after its children only |

## Rejected alternatives
- Keep the Vite proxy (ADR-0002) — no input to connect; user chose A.
- Edit Supabase while signed in — reload would drop the session mid-work; user chose sign-in-only edit.
- Bridge pairing on the sign-in screen — no use before `RequireAdmin`; extra pre-auth surface.
- Runtime Supabase client swap — rewires 5 `api.ts`, auth listener, cache; reload is equivalent.
- Widen hosted CSP to `*.supabase.co` — wider exfiltration target; user chose the pin.
- Token in a pairing URL; port/token/origin editable over HTTP — history leak; self-widening allowlist.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| S1 | Admin role gate; drop email hash from build | auth `AuthProvider.tsx`, `schema.ts`, `fakeSupabase.ts` + tests; `scripts/adminBootstrap.ts`, `createAdmin.ts`, `bridge/src/createAdmin.test.ts`; `vite.config.ts`, `src/lib/viteConfig.test.ts`, `vitest.config.ts`, `src/vite-env.d.ts`, `src/lib/env.ts`; `scripts/verifyDist.ts` + test | – | AC8, AC10 |
| S2 | Supabase config lib, hosted host rule, probe (spike first) | `src/lib/connection/supabaseConfig.ts` + test, `src/lib/env.ts` + test | S1 | AC7, AC8 |
| S3 | Bootstrap + pre-router screen, client from resolved config | `src/main.tsx`, `src/lib/supabase.ts` + test, `src/app/ConnectSupabaseScreen.tsx`, `src/features/settings/{SupabaseConnectForm,SupabaseConnectDialog,ConnectionStatus}.tsx` + tests; delete `ConfigErrorScreen.tsx` | S2 | AC7, AC8 |
| S4 | Sign-in screen Settings (Supabase edit, probe badge, FL11 Alert) | `src/features/auth/LoginPage.tsx` + test, `src/app/PublicLayout.tsx`, `src/features/settings/LoginSettingsButton.tsx` + test | S3 | AC7, AC8 |
| B1 | Bridge config file + `bridge:token` + dev script | `bridge/src/config.ts` + test (replaces `env.ts`, `env.test.ts`, `env-isolation.test.ts`), `index.ts`, `checkEnv.ts`, `scripts/bridgeToken.ts`, `package.json`, `shared/constants.ts` | – | AC8 |
| B2 | Guard: own-port Host, CORS, Sec-Fetch rule | `bridge/src/guard.ts` + test, `shared/allowedOrigin.ts` + test, `bridge/src/app.ts`, `integration*.test.ts` | B1 | AC7, AC8 |
| B3 | Settings API, live timeout/dirs | `bridge/src/routes/settings.ts` + test, `shared/bridgeSettings.ts` + test, `routes/{generator,inbox,library}.ts` + tests, `app.ts` | B2 | AC7 |
| B4 | Vite without proxy; promptSend direct | `vite.config.ts`, `src/lib/viteConfig.test.ts`, `scripts/promptSend.ts` | B1, S1 | AC8, AC10 |
| B5 | Browser bridge client | `src/lib/connection/bridgeConfig.ts` + test, `src/lib/bridge.ts` + test, `src/lib/queryKeys.ts` | B3 | AC7 |
| U1 | Shell Settings: menu, Supabase view, Bridge dialog, HealthBadge link | `src/features/settings/{SettingsMenu,SupabaseConnectionView,BridgeConnectDialog,index}.tsx` + tests, `src/app/Layout.tsx` + test, `src/components/HealthBadge.tsx` | S4, B5 | AC7, AC9 |
| U2 | Hosted gate | `scripts/verifyDist.ts` + test, `src/app/hosted.test.tsx` | U1 | AC9, AC10 |
| P1 | Prompts bulk delete | `prompts/api.ts` + test, `hooks.ts`, `PromptListPage.tsx` + test, `PromptCard.tsx`, `DeletePromptsDialog.tsx` + test, `src/components/ui/checkbox.tsx` | – | AC1 |
| P2 | Prompt detail dialog | `PromptCard.tsx`, `PromptDetailDialog.tsx` + test, `QuickUse.test.tsx`, `PromptListPage.test.tsx` | P1 | AC3 |
| P3 | Library row delete + multi-select, both builds | `library/api.ts` + test, `hooks.ts`, `LibraryList.tsx` + test, `LibraryPage.tsx` + test, `LibraryDetail.tsx` + test, `DeleteLibraryItemsDialog.tsx` + test | P1 (checkbox kit file) | AC2 |
| P4 | Heart, colour tokens, ripple | `FavoriteToggle.tsx`, `navigation.ts`, `src/index.css`, `Layout.tsx`, `PromptCard.tsx`, `LibraryList.tsx` | U1, P2, P3 | AC4, AC5, AC6 |
| W1 | Env example, runbook, README | `.env.example`, `.team/docs/runbooks/prompt-store.md`, `README.md` | S4, B4 | AC8 |
- Parallel groups: {S1, B1, P1} → {S2, B2, P2, P3} → {S3, B3, B4} → {S4, B5} → {U1} → {U2, P4, W1}. S1 and B4 both edit `vite.config.ts`; S1 and U2 both edit `verifyDist.ts` (sequential).
- Final: `npm run check`, `npm run build`, `npm run verify:dist` (AC9, AC10); qa E2E with an `.env` holding no `VITE_SUPABASE_*`/`BRIDGE_*` (AC8), plus a hosted-build Library delete.
- `.env` after: optional `VITE_SUPABASE_URL`/`_PUBLISHABLE_KEY` (default; also `admin:create`, `test:live`); `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` (only `admin:create`); `LIVE_TEST_*`. Removed: `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, `BRIDGE_CLAUDE_TIMEOUT_MS`, `LIBRARY_EXTRA_PLUGIN_DIRS` (`checkEnv.ts` warns naming leftovers). Vercel env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (required by verify:dist); `ADMIN_EMAIL` no longer needed.
- `npm run dev` = `tsx bridge/src/checkEnv.ts` (forbidden `VITE_*` guard, legacy-name warning, load-or-create `.data/bridge.json`, exit 1 on an invalid file) `&& concurrently --kill-others-on-fail` vite + bridge. No Supabase var required.
- `ARCHITECTURE.md` rewritten to the UISET shape (diagram, Bridge API, Operations, admin gate, hosted Library; F11).

## Decision log
- 2026-12-09 · Supabase client built once from resolved config; change = save + reload · no client swap across 5 `api.ts` and ~25 test mocks
- 2026-12-09 · Supabase edited only signed out (sign-in Settings); signed in = view-only; change project = sign out first · user decision; reload never drops a session
- 2026-12-09 · Bridge pairing only signed in · bridge features sit behind RequireAdmin
- 2026-12-09 · Build-time `VITE_SUPABASE_*` kept as default; hosted URL must match its host · CSP pinned (user Q2 A)
- 2026-12-09 · Admin gate by `app_metadata.role` · user Q3; ADR-0011
- 2026-12-09 · Bridge config in `.data/bridge.json`; browser pairs by URL + token over CORS · user Q1 A; ADR-0010 supersedes ADR-0002
- 2026-12-09 · Port/token/origin never editable over HTTP; timeout and extra dirs live · security boundary vs convenience
- 2026-12-09 · Library Delete on both builds; Sync stays dev-only · user decision; ADR-0009 amended; RLS delete policies already owner-only
- 2026-12-09 · Bulk deletes `.in('id', …)` in ≤ 100-id chunks; cache update as `useDeletePrompt` · one request in practice, no `.or()`, no migration
- 2026-12-09 · Publishable key shown unmasked; bridge token masked, never prefilled, paired state "Token saved" only · key is public by design; token is a secret, a suffix helps nobody
- 2026-12-09 · First run in the sign-in frame as a separate pre-router component; sign-in screen probes on open · designer spec; `LoginPage` cannot load without a config
- 2026-12-09 · Dev server fixed at 4717 with `strictPort`; 5173 default origin migrated; config file chmod 0600 on load · security F1, F3; ADR-0010
- 2026-12-09 · One `deleteInChunks`; not-returned ids resolved by one follow-up `select` · F9, F13: RLS-kept rows must not count as deleted
- 2026-12-09 · Plugin row deleted only after all its children; client-side order · F12: no transaction or migration needed for a single admin
- 2026-12-09 · Blank bridge token reused only for the same URL origin · F2: a saved token must not go to a new address
