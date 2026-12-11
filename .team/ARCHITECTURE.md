# Architecture

> Owner: **team-architect**. The system as it is now; decisions and reasons live in `.team/adr/`, linked by number, never copied.
> **Budget:** ≤ 200 lines. Change → rewrite the section; cite `file:symbol`, never copy constants.
> State: MVP built (milestones M1–M5, tickets PROM-T1..T25 done and passed); DEPLOY and UISET (runtime connections, bridge pairing, admin role) built; LMAN (hand-kept Library with a one-shot user-scope import, ADR-0015) built; LFOLD and LPROJ dropped; GLINK, GVIET, UIMF (prompt tags, motion, ADR-0021), GSPLIT (three-call generate, ADR-0020), PTAG (bulk tags, generator tag suggestions), TAGU (tags by use, tag-only filter), PAGE (server-side paging of both lists) built.

## Purpose and context
- Web app for one admin to store, categorise, template and generate prompts, Claude Code skills, plugins and MCP configs (`.team/PRODUCT.md`).
- Two run modes, one Supabase project: local dev (full app with the bridge) and a hosted Vercel build with bridge features off (ADR-0009).
- Browser talks to Supabase cloud (Auth, Postgres + RLS) and, in local dev only, directly to a local Hono bridge running the Claude Code CLI headless (CORS, URL + bearer token paired in Settings; ADR-0010).
- Connection values are runtime, not env: Supabase URL + publishable key in browser `localStorage` (build `VITE_SUPABASE_*` as default; ADR-0011); bridge port/token/origin in `.data/bridge.json`. Stack: ADR-0001.

```
Local dev (vite serve on localhost:DEV_SERVER_PORT, strictPort, __BRIDGE_ENABLED__ = true)
Browser (React SPA)  localStorage: promptstore.supabase {url, publishableKey}, promptstore.bridge {url, token}
  ├─ supabase-js (publishable key + user JWT) ───────► Supabase cloud project (Auth, Postgres, RLS)
  └─ fetch <bridge url>/api/* + Authorization: Bearer (CORS, one allowed origin)
          └─► Bridge (Hono, 127.0.0.1:<port>; config .data/bridge.json; ADR-0003, ADR-0010)
                 └─ spawn claude -p … (no tools, temp cwd, timeout/kill)
Hosted (vite build → Vercel static, Production only, __BRIDGE_ENABLED__ = false; ADR-0009)
Browser (Vercel origin) ── supabase-js ──────────────► pinned Supabase project only (CSP connect-src); no bridge code
```

## Building blocks
| Component | Responsibility | Tech | Code location |
|---|---|---|---|
| App shell | Router, providers (Query, Theme, Auth), layout, 404, error boundary; pre-router `ConnectSupabaseScreen` when no Supabase config | React Router, TanStack Query | `src/app/` |
| Lib | `env.ts` (build defaults `VITE_SUPABASE_*` only), `connection/supabaseConfig.ts` (stored config, hosted host rule, probe), `connection/bridgeConfig.ts` (stored pairing, probe, connect), `supabase.ts` (client from resolved config), `bridge.ts` (URL + bearer, error mapping), `chunkedDelete.ts`, `errors.ts`, `queryKeys.ts` | supabase-js, Zod | `src/lib/` |
| settings | Sign-in Settings (Supabase edit, signed out only); shell Settings (Supabase view-only, Bridge connect + live settings, dev build only) | TanStack Query, RHF | `src/features/settings/` |
| UI kit | shadcn/ui components, `ThemeToggle`, `MarkdownPreview`, `CopyButton`, `FavoriteToggle`, `SelectionBar`, `HealthBadge`, empty/error states | shadcn/ui, Tailwind v4 (OKLCH tokens, motion tokens), Lucide, react-markdown + remark-gfm | `src/components/ui/`, `src/components/`, `src/styles/motion.css` |
| auth | Login form, `AuthProvider` (session, admin gate), `RequireAdmin` guard, remembered path | Supabase Auth, RHF + Zod | `src/features/auth/` |
| prompts | List (search, filters and `tag=` in URL, `FacetBar` = tag chips), card, detail dialog, editor (`editorModel.ts`, refs, `VariablePanel`, `TagInput`), tags (`tags.ts`), bulk tags (`bulkTags.ts`, `BulkTagsDialog`), Quick use, star, copy, delete / bulk delete | TanStack Query, RHF + Zod | `src/features/prompts/` |
| prompts/template | `template.ts:parseTemplate` / `renderTemplate` pure functions, `variableMeta.ts` (Hint/Example), preview, variable form (ADR-0008) | pure TS | `src/features/prompts/template/` |
| categories | Sidebar, CRUD dialogs, `ensure_default_categories` call after login | TanStack Query | `src/features/categories/` |
| generator | Idea form, Library picker, clarify rounds, result view/preview, refine chat, save to store, history page | TanStack Query | `src/features/generator/` |
| inbox | Drafts from `npm run prompt:send` or an intent (bridge), saved to prompts or discarded; dev build only, polled every 15 s | TanStack Query | `src/features/inbox/` |
| Shared | `shared/generator/`: Zod schemas, safe-path rule, single-file `checkFiles` / `mainContent`, JSON Schema; `tags.ts` (tag normal form, `TAG_TASKS` / `TAG_DOMAINS` vocabulary); `library.ts`, `inbox.ts`, `bridgeSettings.ts`, `allowedOrigin.ts`, `constants.ts` | Zod 4 | `shared/` |
| Bridge | Config file, guard chain + CORS, `/api/health`, generator, inbox, library scan, settings, Claude runner, prompt templates | Hono, `@hono/node-server`, `child_process` | `bridge/src/` |
| library | Hand-kept list page, Add item and Import dialogs, bulk delete, picker + ref chips (§ Library) | TanStack Query | `src/features/library/` |
| Database | Tables, RLS, triggers, RPC | Postgres (Supabase) | `supabase/migrations/` |

Bridge files under `bridge/src/`:
- `index.ts` (`config.ts:loadBridgeConfigOrExit`, `app.ts:createApp`, `server.ts:startServer`), `checkEnv.ts` (run by `npm run dev` first: forbidden `VITE_*`, legacy env names warned, load-or-create the config file), `guard.ts:guardChain` (Host/Origin + CORS/Sec-Fetch-Site/bearer/content-type).
- `config.ts` (`.data/bridge.json` schema, load-or-create, migration, atomic write; `defaultConfigPath` honours `BRIDGE_CONFIG_PATH` for tests and tools; an old `extraPluginDirs` key is ignored on load and never written back), `routes/settings.ts:createSettingsStore` (live Claude timeout).
- `routes/{health,generator,inbox,library,settings}.ts`, `runs.ts:createRunRegistry` (in-memory run registry), `prompts/{generate,refine,shared}.ts` (prompt templates; generate = three step builders, ADR-0020).
- `claude/args.ts:buildClaudeArgs`, `claude/run.ts:runClaude`, `claude/killTree.ts:killTree`, `claude/health.ts:createHealthChecker`, `claude/childEnv.ts:childEnv` (ADR-0003 §7).

## Key flows
- **Supabase connection** (ADR-0011): `resolveSupabaseConfig()` = stored value, else build defaults, else `ConnectSupabaseScreen`; the client is built once at import, a change saves and reloads. Edited only signed out (Settings on the sign-in screen); hosted accepts only the CSP-pinned host.
- **Bridge pairing** (ADR-0010, dev build, signed in): Settings → URL + token (`npm run bridge:token`) → `GET /api/health` → saved; no pairing → `bridgeFetch` fails `not_configured` without a request. A blank token reuses the saved one only for the same URL origin.
- **Admin gate**: `AuthProvider` reads the session; if `schema.ts:isAdminUser` is false (`app_metadata.role !== 'admin'`, set only by `npm run admin:create` with the secret key; ADR-0011) it calls `signOut()` and shows "This account is not allowed".
  - Data queries are `enabled` only when `isAdmin`, so no data request is sent first (PROM-AC4).
  - `RequireAdmin` wraps every route except `/login` and 404; unauthenticated → `/login?next=<path>` (PROM-AC1, AC2; `next` must start with `/` and not `//`).
  - Refresh failure (`SIGNED_OUT` event or 401 from PostgREST) → toast "Session expired" + redirect (PROM-AC7). The gate is UX; data isolation is RLS plus sign-up disabled in Supabase (PROM-AC8).
- **Default categories**: after the gate passes, call RPC `ensure_default_categories()` once per session, then load categories (ADR-0005, PROM-AC19); RPC failure → Categories group error + Retry; creating a category is disabled until the RPC succeeded, so every app-made category set holds "Other".
- **Prompt list** (PAGE): URL holds the view: `category=<id>` or `view=favorites`, `q`, repeated `tag=`, `page=` (PROM-AC18, D1); `api.ts:listPage` = one page by `.range` + exact count, every filter server-side; order `is_favorite desc, updated_at desc, id`.
  - Search = one ilike on the generated search_text column, % _ \ escaped (src/lib/searchPattern.ts). Never build .or() strings by hand; the one exception is the Library list, where user text goes through library/api.ts:orSearch only (toIlike pattern, double-quoted per PostgREST, backslash and double quote backslash-escaped, tested) (PROM-AC17, E9).
  - Tags (UIMF, TAGU) AND via `.contains('tags', api.ts:tagsLiteral(tags))`; chip counts from `api.ts:listViewTags` (view filters, no tags, no range); past the end → last page, written back to `page=`; filter change → page 1; old `kind`/`source`/`refs`/`fav` params dropped (`withFacets`).
- **Star**: optimistic update with rollback (PROM-AC15); per-prompt mutation, last click wins (PROM-E6); DB keeps `updated_at` on star-only updates (PROM-AC16).
- **Generator turn** (ADR-0004): frontend writes the user message + status in one `appendMessage` (a trailing user message is replaced, not doubled) → `POST /api/generator/turn` → bridge runs Claude, validates `structured_output`.
  - Step `generate` = up to three calls (P1 choose Library item, P2 write the body, P3 package); only P1 resumes, and its session id is returned (ADR-0020). Refine = one call. P3 and refine get the `existing_tags` block (`shared.ts:tagsBlock`) and `TAGS_RULE`: one task + 0–2 domain tags from `shared/tags.ts`.
  - On 200 the frontend appends the assistant message with `claude_session_id` and status (PROM-AC32); on failure it writes only status `error` | `canceled` (`machine.ts`).
  - The view (clarify / result) is derived from the last valid assistant message in `messages` (longest valid prefix); a trailing user message loads as an `interrupted` error with Retry; `status` is only a badge and Retry hint (PROM-AC61).
  - `status`: `clarifying` after a clarify reply; `generating` while a generate/refine turn runs; `ready` after a result; `error` / `canceled` after a failed / canceled turn.
  - Round count = assistant clarify messages; round 3 answered or "Generate now" → step `generate`, unanswered = recommended (PROM-AC33, AC34). Zero questions → generate directly (PROM-E12). Refine sends current file contents (PROM-AC37).
- **Cancel / timeout**: frontend aborts its fetch, shows `canceling` (submit disabled) and awaits `POST /api/generator/cancel` (either outcome), then returns to the previous step; bridge also aborts on client disconnect; all kill the tree (PROM-AC40, AC45).
  - `/cancel` answers only after the run has settled (child closed, registry entry gone, at most `runs.ts:SETTLE_TIMEOUT_MS`), so a following `/turn` never gets 409.
- **Save result** (PROM-AC38, LIB-AC23): `SaveToStoreDialog` runs `checkFiles` (exactly 1 file), then inserts one `prompts` row through the editor's create path: `content` = `mainContent` (the single file), `refs` = selected Library items the text uses, `tags`, `source_session_id`; `kind` is the DB default `prompt`. A session already linked to a prompt updates that prompt instead (GLINK; `api.ts:update` guarded by `source_session_id`).
- **Editor save**: `editorModel.ts:toCreateInput` / `toUpdatePatch` send title, description, category, `is_template`, content, `refs`, `variables` (`toStoredVariables`), `tags` (`tags.ts` normal form, Zod `schema.ts`); never `is_favorite`, `kind` or files. A DB check refusal (23514) shows `tags.ts:TAGS_SAVE_REFUSED`. No export anywhere (ADR-0007).
- **Bulk delete** (prompts, Library; both builds): `chunkedDelete.ts:deleteInChunks`, ≤ 100 ids per request; an id is deleted only if returned or confirmed absent by one follow-up `select`. Detail: `.team/archive/app-ui-settings/system-design/app-ui-settings.md`.
- **Bulk tags** (PTAG): `BulkTagsDialog` from the selection bar → `api.ts:editTagsMany` = fresh `select id, tags` per 100 ids, then one `update({ tags })` per changed prompt (`bulkTags.ts:applyTagEdit`; over `TAGS_MAX` → prompt untouched); not atomic, outcome per prompt; order kept.
- **Generator history** (PROM-AC60–AC64): `/generator/history` lists the newest 100 sessions (`updated_at desc`); open → `/generator/:sessionId`; delete = one RLS delete, 0 rows treated as success (E22). Unknown or malformed `:sessionId` (Zod uuid check first) → "Session not found", no bridge call (AC64).

## Bridge API
All routes under `/api`, behind `guard.ts:guardChain` (ADR-0003, amended by ADR-0010). Error body `guard.ts:errorBody` = `{ "error": { "code", "message" } }`; never the token or raw stderr (PROM-E13). The browser calls the bridge directly; no proxy.

| Check (in order) | Failure |
|---|---|
| `Host` ∈ `127.0.0.1:<port>`, `localhost:<port>` (the bridge's own port, `guard.ts:hostGuard`) | 403 `forbidden_host` |
| `Origin` absent or = the one `allowedOrigin` of `.data/bridge.json`; allowed Origin gets `Access-Control-Allow-Origin` echoed (never `*`, never `-Allow-Credentials`), `OPTIONS` → 204; `Sec-Fetch-Site` cross/same-site only with the allowed Origin | 403 `forbidden_origin` |
| `Authorization: Bearer <token from .data/bridge.json>` (own constant-time check `guard.ts:bearerGuard`; missing, malformed or wrong all → 401) | 401 `unauthorized` |
| POST/PUT: `Content-Type: application/json`, body parses with the route's Zod schema | 415 `unsupported_media_type` / 400 `invalid_request` |

- `GET /api/settings` → `{ claudeTimeoutMs, port, allowedOrigin }` (never the token); `PUT /api/settings` `{ claudeTimeoutMs? }` (strict: any other key is 400) → written to the file, applied live; 500 `config_write_failed`. Port, token, origin change only by file edit + restart. Contract: `.team/archive/app-ui-settings/system-design/app-ui-settings.md`.
- `GET /api/health` → 200 `{ bridge: "ok", claude: { available: boolean, version: string | null } }` (PROM-AC46). Runs `claude --version` (`claude/health.ts:VERSION_TIMEOUT_MS`); only `available: true` is cached (`HEALTH_CACHE_MS`), a failure never, so "Check again" after installing sees it. Network/proxy failure on the client = "bridge unreachable".
- `POST /api/generator/turn` request `{ sessionId: uuid, claudeSessionId: uuid | null, step: "clarify" | "generate" | "refine", libraryItems (default []), intent }`; a non-uuid `claudeSessionId` → 400 before any spawn (N1); unknown keys are stripped.
  - Optional `answers`, `files`, `message`, `history` (only to restart after PROM-E14), `tags` (the user's tag names by count, ≤ `MAX_TURN_TAGS`). Bounds: `shared/generator/schemas.ts:TurnRequest` (N7); no raw body-size 413 (backlog).
- Response 200 `{ claudeSessionId: string, data }`; `data` is `ClarifyResponse` for step `clarify`, else `PromptResult`.
- Turn errors: 409 `session_busy` (run active for `sessionId`, PROM-E15); 422 `schema_violation` only when `structured_output` is present but fails Zod ("Unexpected response from Claude", PROM-AC35).
  - 410 `session_expired` (unknown `--resume` id, PROM-E14); 502 `claude_failed` (non-zero exit, non-JSON, empty, `is_error`, or exit 0 with no `structured_output`, N2); 503 `claude_unavailable` (binary missing); 504 `timeout` (PROM-AC45); 499 `canceled`.
- `POST /api/generator/cancel` request `{ sessionId: uuid }` → 200 `{ canceled: boolean }`; 400 `invalid_request`. Entry found → abort it (repeat aborts harmless), await its settle (child `close` + entry release; dropped anyway after `runs.ts:SETTLE_TIMEOUT_MS`), `{ canceled: true }`. No entry → `{ canceled: false }` (D5).

## Generator model
Schemas in `shared/generator/schemas.ts`; `--json-schema` comes from `jsonSchema.ts` (`z.toJSONSchema`); refinements are not in JSON Schema, so the bridge re-validates with Zod. Bounds live in the schemas, not here.
- `ClarifyResponse` = `{ summary, assumptions[], questions: Question[] }` (0 questions allowed). `Question` = `{ id, text, options: { id, label }[], recommendedOptionId }`; refine: `recommendedOptionId` ∈ option ids (one recommended by construction).
- Free-text answers are UI-only. `Answer` = `{ questionId, optionId: string | null, freeText: string | null }`.
- `GenerationResult` = `{ name: kebab-case, summary, files: GeneratedFile[], tags? }`; `GeneratedFile` = `{ path: SafePath, content }`; `tags` normalized, deduped, cut to `MAX_RESULT_TAGS` (never 422), prefill Save to store. A generator result is `PromptResult`: exactly 1 file (`PromptResultShape` feeds `--json-schema`).
- `name` (PROM-D11) drives the result H1 and the default prompt title on save. `PromptResult` refine (`files.ts:checkFiles`): 1 file, safe path, body not blank, `.json` parses.
- `SafePath` (`safePath.ts:isSafePath`): relative POSIX path, segments `[A-Za-z0-9._-]+` and never exactly `.` or `..`, no leading `/`, no `\`, no drive letter (PROM-E16, N3).
- `Message` (in `generator_sessions.messages`) = `{ role: "user" | "assistant", step, payload, at }`. Max 3 clarify rounds is enforced by the frontend state machine `src/features/generator/machine.ts`, not by Claude.

## Data
Supabase Postgres; schema in `supabase/migrations/` (0001–0007 on the remote; 0007 applied 2026-12-10 as version 20261210170005; down files in `supabase/rollback/` for 0004–0007). 0004 = function-only `sync_library` replacement, applied 2026-12-09 through the Supabase connector's `apply_migration` as `library_sync_prune` (remote version 20261209083527); no build calls `sync_library` any more (ADR-0015). Pending, user's own OK each, after the new build runs: roll back 0004 (`supabase/rollback/0004_library_sync_prune.down.sql`) and delete the old Library rows (runbook § 1c). Apply by MCP `apply_migration` or SQL editor after user OK, never `supabase db push` (remote history uses timestamp versions; a push would re-run 0001/0002, and 0002 truncates prompts) (ADR-0009).
- Every table: `user_id uuid not null default auth.uid() references auth.users on delete cascade`, RLS on, `created_at`, `updated_at` (trigger).
- Policies per table for select/insert/update/delete, `to authenticated`, `using (user_id = auth.uid())`, `with check (user_id = auth.uid())` (PROM-AC8).
- `categories`: `id`, `user_id`, `name` (trimmed, length check), `is_system bool` ("Other"); unique `(user_id, lower(btrim(name)))`; partial unique `(user_id) where is_system`; protect + reassign triggers and RPC `ensure_default_categories()` (ADR-0005).
- `prompts`: `id`, `user_id`, `category_id` → categories (nullable, PROM-E11), `title`, `description` (default ''), `content` (length checks mirror the Zod schemas).
  - `kind` check = `prompt` only (0002, ADR-0007; `files` column dropped), `is_template bool`, `is_favorite bool`, `refs jsonb` (§ Library).
  - `source_template_id` → prompts `on delete set null` (PROM-AC13); generated `search_text = lower(title || ' ' || content)`.
  - `variables jsonb not null default '{}'` (object check; template Hint/Example per name, shape owned by `template/variableMeta.ts`; migration 0003, ADR-0008); defaults stay inline in `content`.
  - `source_session_id` → generator_sessions, same-owner composite FK `on delete set null (source_session_id)`, unique per user (one prompt per session; 0006, GLINK).
  - `tags text[] not null default '{}'`, check `prompts_tags_check` = `prompt_tags_valid(tags)` (≤ 10, each 1–32 chars, lowercase, NFC, single inner spaces, no comma, no duplicates; mirrors `tags.ts`); no index (0007, ADR-0021). `api.ts:LIST_COLUMNS` (`listPage` and get) include `tags` and `source_session_id`; `api.ts:listTags` = one `select('tags')` counted client-side (tag suggestions).
  - Index `(user_id, is_favorite desc, updated_at desc)`; `prompts_set_updated_at` keeps `updated_at` when only organising/linking columns change: `is_favorite`, `category_id`, `source_session_id`, `tags`.
- `generator_sessions`: `id`, `user_id`, `intent`, `output_type` = `prompt` (default), `library_items jsonb` (§ Library), `messages jsonb not null default '[]'`, `claude_session_id text null`; `status` ∈ `clarifying | generating | ready | error | canceled`; index `(user_id, updated_at desc)`.
- Seed: the default category list lives in `ensure_default_categories()`; no per-user seed rows (user decision Q3).

## Operations
- Node pinned to 24 by `.nvmrc` (local and CI); the bridge's floor stays Node ≥ 20.12 (`process.loadEnvFile`). Runbook: `.team/docs/runbooks/prompt-store.md`.
- `npm run dev` → `bridge/src/checkEnv.ts` first (forbidden `VITE_*`, legacy `BRIDGE_*` names warned, load-or-create `.data/bridge.json`, exit 1 naming the field on an invalid file), then `concurrently --kill-others-on-fail` runs `vite` and `tsx watch bridge/src/index.ts` (PROM-AC51). No Supabase or bridge env needed.
  - `.data/bridge.json` (git-ignored, mode 0600, re-tightened on load): port, token, allowed origin, Claude timeout; bridge port must differ from the allowed origin's port. `npm run bridge:token` prints URL + token for pairing.
  - Vite serves only on `localhost:shared/constants.ts:DEV_SERVER_PORT` with `strictPort` and no proxy: a fixed, uncommon port keeps this app's `localStorage` off Vite's shared default origin; a file still on the old default origin is migrated on load (ADR-0010).
  - First use of a new build: `npm run admin:create` once, so the admin account has `app_metadata.role = 'admin'` (ADR-0011).
- `npm test` → Vitest projects `unit` (jsdom, `src/` + `shared/`) and `bridge` (node); no `.env*` file loaded, fake `VITE_*` pinned (`vitest.config.ts`).
- `npm run test:live` → Vitest project `live`: RLS live test reading `LIVE_TEST_*` from `.env`; excluded from `npm test`. `npm run lint` (ESLint), `npm run typecheck` (`tsc --noEmit`); `npm run check` = typecheck && lint && `npm test`.
- CI `.github/workflows/ci.yml`: on push, pull_request, workflow_dispatch; `ubuntu-latest`, `permissions: contents: read`, Node from `.nvmrc`. Steps: `npm ci` → typecheck → lint → `npm test`; no secrets, never `test:live`.
- Env names (in `.env.example`), all optional for `npm run dev`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (build default connection; also `admin:create`, `test:live`); `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` (only `npm run admin:create`); `LIVE_TEST_USER_{A,B}_{EMAIL,PASSWORD}`. `BRIDGE_*` and `LIBRARY_EXTRA_PLUGIN_DIRS` moved to `.data/bridge.json`.
- Hosted build (ADR-0009): `vite build` → Vercel static, Production only; `vite.config.ts` sets `server` only for `command === 'serve'` and defines `__BRIDGE_ENABLED__`, so the bundle carries no bridge code (checked by `npm run verify:dist`).
  - Bridge off: Generator, Inbox, `HealthBadge`, Library Import from Claude, Bridge settings hidden; the rest of the Library (Add item, delete) stays (Supabase only); `/generator*`, `/inbox` redirect to `/prompts`. SPA rewrites and security headers in `vercel.json`.
  - CSP `connect-src` pinned to the Supabase project of the build-time `VITE_SUPABASE_URL`; the runtime connection may only use that host (ADR-0011); `verify:dist` checks they match.
  - Vercel env (build-time): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; never `SUPABASE_SECRET_KEY` or `BRIDGE_*`. Creating the project, env and pushes are user actions.

## Conventions
- Feature folders own their components, hooks, queries and tests; cross-feature imports go through the feature's `index.ts`. Pure logic (template parser, generator schemas, arg builder, path rule, Library scan) is framework-free and unit-tested.
- Supabase access lives in each feature's `api.ts`; tests mock `api.ts`; generator tests mock `src/lib/bridge.ts` (no live bridge in `npm test`).
- Validation limits are declared once in Zod schemas and mirrored by DB checks.
- Only the two public `VITE_SUPABASE_*` values reach the bundle (`vite.config.ts:assertNoForbiddenViteVars`); the bridge token reaches the browser only through pairing (ADR-0010); `.gitignore` has `.env`, `.env.*` except `.env.example`, `.data/`, and `.history/`.
- Tailwind v4: theme tokens are shadcn CSS variables in OKLCH on `:root` / `.dark` in `src/index.css` (no `tailwind.config`; glass on warm paper, elevation shadows); values from `.team/frontend-design/DESIGN.md`.
- Motion: tokens (durations, easings, shifts) in `src/styles/motion.css`, imported by `index.css`; components use `duration-(--motion-duration-*)`, never literal ms; only transform/opacity animate; route change = View Transition on `main-view`; `prefers-reduced-motion` zeroes every token in that one file.
- Markdown preview (`src/components/MarkdownPreview.tsx`): react-markdown + remark-gfm with `skipHtml`, default `urlTransform`; never `rehype-raw` (generated content is untrusted).
- The bridge never gives Claude tools; any change to `buildClaudeArgs` updates its unit test (PROM-AC44).
- No Claude child inherits the bridge env: every spawn/execFile passes `env: childEnv(process.env)` (case-insensitive allowlist; `CLAUDE_CODE_*` only an explicit list; ADR-0003 §7); bridge secrets never use `CLAUDE_` / `ANTHROPIC_` prefixes.

## Library
The admin's own list of Commands and Skills (no MCP type, ADR-0019) in Supabase `library_items`, filled by Add item (dropped files, folder or a public GitHub repo; no form, no Edit); prompts reference its items. A one-shot "Import from Claude" copies commands and skills of plugins installed at any scope, plus `~/.claude/skills`, from the local Claude install. No sync state. ADR-0015 (decision), ADR-0006 (scan route), ADR-0007 (schema, refs); design `.team/system-design/library-manual-list.md`, requirements `.team/requirements/library-manual-list.md`.
- Building blocks:
  - Bridge: `routes/library.ts:libraryRoute` (`GET /api/library/scan`, reads nothing from the request, 404 `claude_dir_not_found`, 500 fixed text); `library/scan.ts` (read-only user-scope reader, fixed roots, field-by-field projection, caps), `library/frontmatter.ts` (own `name`/`description` reader).
  - Shared: `shared/library.ts` (`LibraryItemDraft` for Add item and import, `libraryFiles.ts` frontmatter parsers and item builders shared with the bridge, strict `ScannedItem` and `ScanResponse`, `PromptRef`, `refKey`, limits, `LIBRARY_NAME`, `referenceText`).
  - Frontend `src/features/library/`: `api.ts` (`list`, `listPage`, `orSearch`, `saveItems`, `importItems`, `removeItems`), `hooks.ts`, `model.ts` (`refStatus`, `splitPage`, `LibraryFullError`), `LibraryPage`/`LibraryList`/`LibraryDetail`, `AddItemDialog` (+ `dropFiles.ts`, `addSources.ts`, `github.ts`), `ImportDialog`, `LibraryPicker` + `RefChip`.
  - Data (`0002_library_catalog.sql`; 0005 adds `argument_hint`): `library_items` (identity `(user_id, marketplace, plugin, type, name)`, RLS, no `search_text` column), `prompts.refs`, `generator_sessions.library_items` (jsonb, `library_refs_valid`). `sync_library`, `missing`, `last_seen_at`, `details` are dead.
- **List paging** (PAGE): `api.ts:listPage` pages by `.range` + exact count, type / plugin / `orSearch` search server-side, order `type, name, plugin, id`; one merged `Pager`, section totals from counts; page in local state. The full `useLibrary()` list stays for refs, picker, plugin chips, detail.
- **Add item** (both builds, no bridge): `AddItemDialog` reads dropped/picked files (`dropFiles.ts`: ≤ 100 KB per file, `LIBRARY_MAX_DROP_ENTRIES` 500, depth 3) or a public GitHub repo (`github.ts`: browser `fetch`, no credentials, 2 API calls + raw files, ≤ 50 plugins / 300 files, 60 API requests/hour unauthenticated), builds items with `shared/libraryFiles.ts` (name/description from frontmatter; `.mcp.json` not read; no bridge route runs MCP servers, ADR-0016 rejected), previews each as New / Update / Unchanged / Not added (2+ repo plugins start unticked), then `api.ts:saveItems` = one `upsert(..., { onConflict: user_id,marketplace,plugin,type,name })` (insert on conflict do update: atomic, same `id` kept so refs survive). Rows carry `marketplace: ''`, so the stored identity equals `refKey`. A command needs a plugin; legacy `plugin` and `mcp` rows are filtered out of `list` (`.in('type', ['command','skill'])`). Cap `LIBRARY_MAX_ITEMS` (500) is client-only (`useSaveItems`). Hosted CSP `connect-src` allows `api.github.com` and `raw.githubusercontent.com` (`vercel.json`).
- **Import from Claude** (dev build only, `__BRIDGE_ENABLED__`): `ImportDialog` → `GET /api/library/scan` via `src/lib/bridge.ts` → the user ticks (one tick per plugin group selects all its items not yet in the list; items without a plugin under Skills and Connectors) → `api.ts:importItems` = one `upsert(..., { onConflict: user_id,marketplace,plugin,type,name; ignoreDuplicates })` (insert on conflict do nothing: atomic, existing items skipped, never updated). The bridge never writes to Supabase (ADR-0004 pattern).
- **Scan sources** (`scan.ts`, ADR-0019): `~/.claude/plugins/installed_plugins.json` entries of any scope (commands and skills; origins user/local/project and `disabled` from `enabledPlugins`; one plugin name offered once), `~/.claude/skills` (not `synced/`). Not read: `~/.claude.json`, `.mcp.json`, `plugin.json` (no MCP source), synced plugins, blocklist. An unreadable source goes to `skipped`; the strict `ScannedItem` rejects url, command, args, env, headers, `transport`. Data: old `mcp` rows stay in the table (hidden); `library_refs_valid` keeps `'mcp'` so stored refs parse (`RefType`), no migration (`.team/system-design/library-drop-mcp.md`).
- **Hosted build**: the Import button and `ImportDialog` are behind `__BRIDGE_ENABLED__`, so `npm run verify:dist` (which now forbids the string `/api/library/scan` in the hosted dist) finds no scan code; the HealthBadge copy says "Connect the bridge to use Import, the Generator and the Inbox"; add, edit and delete work.
- **Delete** (both builds): `api.ts:removeItems` → `chunkedDelete.ts:deleteInChunks` by id, plain chunks, no transaction. Prompts keep refs to deleted items and show them missing (`model.ts:refStatus`: present iff a row has the ref's `refKey`).

## Decision index
| ADR | Title | Status |
|---|---|---|
| 0001 | Stack fixed by the user | accepted |
| 0002, 0012–0014, 0016, 0018 | Vite-proxy token (→ 0010); extra plugin folders, plugin identity/prune, project-row removal (→ 0015); MCP tool-name run (rejected); every-scope import (→ 0019) | superseded / rejected |
| 0003 | Bridge guard chain and locked-down Claude CLI invocation | accepted |
| 0004 | Generator session state written by the frontend; bridge stateless | accepted |
| 0005 | Category invariants enforced in Postgres | accepted |
| 0006 | Read-only Library scan route on the bridge | accepted |
| 0007 | Fresh-start schema, Library table and prompt refs as jsonb | accepted |
| 0008 | Template variable metadata in prompts.variables jsonb; defaults stay in the text | accepted |
| 0009 | Hosted Vercel build of the SPA without the bridge | accepted |
| 0010 | Bridge config in a generated local file; the browser pairs by URL + token | accepted |
| 0011 | Supabase connection chosen at runtime while signed out; admin gate by app_metadata role | accepted |
| 0015 | Library is a hand-kept list with a one-shot user-scope import; no sync | accepted |
| 0017 | Generator turns read the Library only through the bridge-hosted prompt-store MCP, authorised by the user's JWT per turn (amends 0003, 0004, 0006) | proposed |
| 0019 | The Library has no MCP item type; Import reads plugins (any scope) and skills only; stored refs keep a legacy `mcp` (supersedes 0018) | accepted |
| 0020 | Step generate runs three Claude calls; only the first owns the Claude session | accepted |
| 0021 | Prompt tags are a checked text[] column on prompts; tags only organise | accepted |

## Decision log
- 2026-12-02 · Stack recorded from the user request · ADR-0001
- 2026-12-02 · History page in the generator feature · user added it to MVP
- 2026-12-02 · Kinds skill/plugin/mcp/set and zip export removed; one body per prompt; fresh-start wipe · user decision; ADR-0007
- 2026-12-02 · Generator view derived from `messages`; `status` = last turn outcome · cancel returns to previous step (AC40) while history shows a status (AC60)
- 2026-12-02 · Claude binary = `claude` from PATH only (`CLAUDE_BIN` removed: users run the default install), no `.cmd` shim resolution · ADR-0003
- 2026-12-02 · Markdown preview = react-markdown + remark-gfm, `skipHtml`, no rehype-raw; Tailwind v4 with OKLCH tokens · generated content untrusted (DESIGN.md); ADR-0001, designer request
- 2026-12-02 · Unit tests load no `.env*` file; Health caches only a found CLI, no `?fresh` param · Vitest mode `test` would load the real env file; Check again must see a fresh install
- 2026-12-02 · Bearer check is own code, not `hono/bearer-auth` · that middleware answers 400 to malformed headers, AC42 requires 401; ADR-0003
- 2026-12-02 · `npm run dev` runs `checkEnv.ts` before `concurrently` · `tsx watch` stays up after a config exit, so kill-others-on-fail never fired
- 2026-12-02 · Claude children get allowlisted env via `childEnv` (drops `CLAUDE_CODE_*` except a list, case-insensitive) · user decision; `.env` secrets in the bridge env; host session token leaked via `CLAUDE_` prefix; ADR-0003 §7
- 2026-12-02 · Category create gated on successful seed RPC · qa finding; app-side only
- 2026-12-02 · Turn write order, messages-only derive, `/cancel` waits for settle, uuid `claudeSessionId`, missing `structured_output` = 502, bounds in `TurnRequest`, `.`/`..` segments rejected · qa pre-check D3, D5, N1–N3, N7
- 2026-12-02 · Builder feature removed; template pieces move into prompts; Hint/Example in `prompts.variables` · user decision; ADR-0008, `.team/system-design/prompts-template-editor.md`
- 2026-12-09 · SPA also deployed to Vercel with bridge features off, keyed on Vite command; shared Supabase project; no tunnel, no server-side generator · user decision; ADR-0009
- 2026-12-09 · Vite proxy dropped; browser pairs with the bridge by URL + token, config in `.data/bridge.json` · user Q1 A; ADR-0010
- 2026-12-09 · Supabase connection at runtime with build defaults, edited signed out; admin gate by `app_metadata.role` · user decisions; ADR-0011
- 2026-12-09 · Dev server fixed at 4717 with `strictPort` · UISET F1: 5173 shared with every Vite project's storage; ADR-0010
- 2026-12-09 · ADR-0006, ADR-0007 accepted as built; drift logged in each ADR · Library shipped (UISET)
- 2026-12-09 · Library = hand-kept list + one-shot user-scope import; Sync, "Not found", prune, extra folders, folder picker, project scope removed (LFOLD and LPROJ dropped) · user "chốt B"; ADR-0015
- 2026-12-10 · Step generate split into P1 → P2 → P3; only P1 resumes and its session id is returned · user-agreed split (GSPLIT); ADR-0020
- 2026-12-11 · Prompt tags = checked `prompts.tags text[]` (0007, organising: no `updated_at` bump), client-side facets with AND across tags; motion tokens in one file; ADR-0021 accepted as built (drift: client also refuses `\p{Cf}`) · UIMF built, 0007 applied 2026-12-10, live 24/24
- 2026-12-11 · Tags by use from shared `TAG_TASKS` / `TAG_DOMAINS` (generator rule, `TagInput`); only `tag=` filters stay, derived facets and their params dropped; PTAG bulk tags and result tag suggestions built; GSPLIT closed · user: derived facets mean nothing to users (TAGU)
- 2026-12-11 · Both lists page server-side (range + exact count); prompt tag filter in the DB; Library search via the tested `library/api.ts:orSearch`, no migration, the one PROM-E9 exception · user decisions (PAGE); `.team/archive/list-pagination/system-design.md`
