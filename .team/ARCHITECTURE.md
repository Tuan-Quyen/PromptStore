# Architecture

> Owner: **team-architect**. The system as it is now; decisions and reasons live in `.team/adr/`, linked by number, never copied.
> **Budget:** ≤ 200 lines. Change → rewrite the section; cite `file:symbol`, never copy constants.
> State: MVP built (milestones M1–M5, tickets PROM-T1..T25 done and passed).

## Purpose and context
- Web app for one admin to store, categorise, template and generate prompts, Claude Code skills, plugins and MCP configs (`.team/PRODUCT.md`).
- Two run modes, one Supabase project: local dev (full app with the bridge) and a hosted Vercel build with bridge features off (planned, DEPLOY, ADR-0009).
- Browser talks to Supabase cloud (Auth, Postgres + RLS) and, in local dev only, via the Vite proxy to a local Hono bridge running the Claude Code CLI headless.
- Stack: ADR-0001.

```
Local dev (vite serve, __BRIDGE_ENABLED__ = true)
Browser (React SPA, origin from BRIDGE_ALLOWED_ORIGIN)
  ├─ supabase-js (publishable key + user JWT) ───────► Supabase cloud project prompt-store (Auth, Postgres, RLS)
  └─ fetch /api/*  ─► Vite dev proxy (adds Authorization, ADR-0002)
                          └─► Bridge (Hono, server.ts:BIND_HOST:BRIDGE_PORT, ADR-0003)
                                 └─ spawn claude -p … (no tools, temp cwd, timeout/kill)
Hosted (vite build → Vercel static, Production only, __BRIDGE_ENABLED__ = false; ADR-0009)
Browser (Vercel origin) ── supabase-js ──────────────► same Supabase project; no /api, no bridge
```

## Building blocks
| Component | Responsibility | Tech | Code location |
|---|---|---|---|
| App shell | Router, providers (Query, Theme, Auth), layout, 404, error boundary, config-error screen | React Router, TanStack Query | `src/app/` |
| Lib | `env.ts` (Zod-parsed env, PROM-E19), `supabase.ts`, `bridge.ts` (typed fetch, error mapping), `errors.ts`, `queryKeys.ts` | supabase-js, Zod | `src/lib/` |
| UI kit | shadcn/ui components, theme toggle, `MarkdownPreview`, `ExportZipButton` | shadcn/ui, Tailwind v4 (OKLCH tokens), Lucide, react-markdown + remark-gfm | `src/components/ui/`, `src/components/` |
| auth | Login form, `AuthProvider` (session, admin gate), `RequireAdmin` guard, remembered path | Supabase Auth, RHF + Zod | `src/features/auth/` |
| prompts | List (search, filters in URL), card, editor (`editorModel.ts`), star (optimistic), copy, delete, kind badge | TanStack Query, RHF + Zod | `src/features/prompts/` |
| categories | Sidebar, CRUD dialogs, `ensure_default_categories` call after login | TanStack Query | `src/features/categories/` |
| builder | `parseTemplate` / `renderTemplate` pure functions, form + live preview, save-as-new. Planned (prompts-template-editor): feature removed, kept pieces move to `src/features/prompts/template/` | pure TS | `src/features/builder/` |
| generator | Idea form, clarify rounds, result view/preview, refine chat, save, export, history page | TanStack Query | `src/features/generator/` |
| Export | Pure zip layout + file checks (`layout.ts`), fflate `zipSync` + download (`zip.ts`); used by generator result and prompt editor | fflate | `src/lib/export/` |
| Shared | Kinds + `MAIN_FILE`, Zod schemas, safe-path rule, `checkFiles`, `mainContent`, JSON Schema; `allowedOrigin.ts`, `constants.ts` | Zod 4 | `shared/generator/`, `shared/` |
| Bridge | Guard chain, `/api/health`, generator turn + cancel, Claude runner, prompt templates | Hono, `@hono/node-server`, `child_process` | `bridge/src/` |
| Database | Tables, RLS, triggers, RPC | Postgres (Supabase) | `supabase/migrations/` |

Bridge files under `bridge/src/`:
- `index.ts` (`env.ts:loadEnvOrExit`, `app.ts:createApp`, `server.ts:startServer`), `checkEnv.ts` (env check only, run by `npm run dev` first), `guard.ts:guardChain` (Host/Origin/Sec-Fetch-Site/bearer/content-type).
- `routes/health.ts:healthRoute`, `routes/generator.ts:generatorRoute`, `runs.ts:createRunRegistry` (in-memory run registry).
- `claude/args.ts:buildClaudeArgs`, `claude/run.ts:runClaude`, `claude/killTree.ts:killTree`, `claude/health.ts:createHealthChecker`, `claude/childEnv.ts:childEnv` (ADR-0003 §7).
- `prompts/{clarify,generate,refine}.ts` (prompt templates).

## Key flows
- **Admin gate**: `AuthProvider` reads the session; if `sha256(lower(trim(email))) ≠ VITE_ADMIN_EMAIL_SHA256` (injected by vite.config.ts from the server-side `ADMIN_EMAIL`) it calls `signOut()` and shows "This account is not allowed".
  - Data queries are `enabled` only when `isAdmin`, so no data request is sent first (PROM-AC4).
  - `RequireAdmin` wraps every route except `/login` and 404; unauthenticated → `/login?next=<path>` (PROM-AC1, AC2; `next` must start with `/` and not `//`).
  - Refresh failure (`SIGNED_OUT` event or 401 from PostgREST) → toast "Session expired" + redirect (PROM-AC7).
  - The gate is UX; data isolation is RLS plus sign-up disabled in Supabase (PROM-AC8).
- **Default categories**: after the gate passes, call RPC `ensure_default_categories()` once per session, then load categories (ADR-0005, PROM-AC19).
  - RPC failure → Categories group error + Retry; creating a category is disabled until the RPC succeeded, so every app-made category set holds "Other".
- **Prompt list**: URL params `category=<id>` or `view=favorites`, plus `q`, hold the filter state (PROM-AC18, PROM-D1); order `is_favorite desc, updated_at desc`.
  - Search = one `ilike` on the generated `search_text` column, `%` `_` `\` escaped (`searchPattern.ts`); never build `.or()` strings (PROM-AC17, E9).
- **Star**: optimistic update with rollback (PROM-AC15); per-prompt mutation, last click wins (PROM-E6); DB keeps `updated_at` on star-only updates (PROM-AC16).
- **Generator turn** (ADR-0004): frontend writes the user message + status in one `appendMessage` (a trailing user message is replaced, not doubled) → `POST /api/generator/turn` → bridge runs Claude, validates `structured_output`.
  - On 200 the frontend appends the assistant message with `claude_session_id` and status (PROM-AC32); on failure it writes only status `error` | `canceled` (`machine.ts`).
  - The view (clarify / result) is derived from the last valid assistant message in `messages` (longest valid prefix); a trailing user message loads as an `interrupted` error with Retry; `status` is only a badge and Retry hint (PROM-AC61).
  - `status`: `clarifying` after a clarify reply; `generating` while a generate/refine turn runs; `ready` after a result; `error` / `canceled` after a failed / canceled turn.
  - Round count = assistant clarify messages; round 3 answered or "Generate now" → step `generate`, unanswered = recommended (PROM-AC33, AC34).
  - Zero questions → generate directly (PROM-E12). Refine sends current file contents (PROM-AC37).
- **Cancel / timeout**: frontend aborts its fetch, shows `canceling` (submit disabled) and awaits `POST /api/generator/cancel` (either outcome), then returns to the previous step; bridge also aborts on client disconnect; all kill the tree (PROM-AC40, AC45).
  - `/cancel` answers only after the run has settled (child closed, registry entry gone, at most `runs.ts:SETTLE_TIMEOUT_MS`), so a following `/turn` never gets 409.
- **Save result**: one `prompts` row, `kind` = output type, `files` = `{path: content}`, `content` = main file (PROM-AC38, AC38a).
  - Main file: prompt = its only file; set = generated index of its files; skill/plugin/mcp = `kinds.ts:MAIN_FILE[kind]`. Rule: `mainContent(kind, files)`; set index format in system-design.
  - Generator save uses `shared/generator/files.ts:mainContent`; the editor (`editorModel.ts`, `schema.ts`) still imports the M2 copy `src/features/prompts/mainContent.ts` (same output; the planned single copy was not completed).
  - Editor save: multi-file kinds edit existing files only, `content` recomputed with `mainContent` on every save (system-design § Contracts, Editor save).
- **Zip export** (PROM-AC39, AC55–AC59, E16, E21): one builder `src/lib/export/` for the generator result and the prompt editor.
  - Layout: skill → every file under `<name>/` (so `<name>/SKILL.md`); plugin, mcp and set → files at zip root unprefixed; kind `prompt` has no export.
  - Name: generator result `name`; stored row → kebab slug of `title`, cut to 64, empty → the kind. File `<name>.zip`.
  - Before zipping, `checkFiles` runs (safe path, unique, main file present, `.json` parses); any failure → "Cannot export: <reason>", no download.
  - fflate `zipSync` with flat `"dir/file"` keys (fflate README: directory paths may be written out in keys), `strToU8` per file; download via `Blob` + object URL.
- **Generator history** (PROM-AC60–AC64): `/generator/history` lists the newest 100 sessions (`updated_at desc`); open → `/generator/:sessionId`; delete = one RLS delete, 0 rows treated as success (E22).
  - Unknown or malformed `:sessionId` (Zod uuid check first) → "Session not found", no bridge call (AC64).

## Bridge API
All routes under `/api`, behind `guard.ts:guardChain` (ADR-0003). Error body `guard.ts:errorBody` = `{ "error": { "code", "message" } }`; never the token or raw stderr (PROM-E13).

| Check (in order) | Failure |
|---|---|
| `Host` ∈ `parseAllowedOrigin(BRIDGE_ALLOWED_ORIGIN).hosts` (`localhost:<vite port>`, `127.0.0.1:<vite port>`; proxy keeps Host via `changeOrigin: false`) | 403 `forbidden_host` |
| `Origin` absent or ∈ `.origins` (same two names, `http://`); `Sec-Fetch-Site` absent or `same-origin` / `none` | 403 `forbidden_origin` |
| `Authorization: Bearer <BRIDGE_TOKEN>` (own constant-time check `guard.ts:bearerGuard`; missing, malformed or wrong all → 401) | 401 `unauthorized` |
| POST: `Content-Type: application/json`, body parses with the route's Zod schema | 415 `unsupported_media_type` / 400 `invalid_request` |

- `GET /api/health` → 200 `{ bridge: "ok", claude: { available: boolean, version: string | null } }` (PROM-AC46).
  - Runs `claude --version` (`claude/health.ts:VERSION_TIMEOUT_MS`); only `available: true` is cached (`HEALTH_CACHE_MS`), a failure never, so "Check again" after installing sees it. Network/proxy failure on the client = "bridge unreachable".
- `POST /api/generator/turn` request:
  - `{ sessionId: uuid, claudeSessionId: uuid | null, step: "clarify" | "generate" | "refine", outputType: Kind, intent }`; a non-uuid `claudeSessionId` → 400 before any spawn (N1).
  - plus optional `answers`, `files`, `message`, `history` (only to restart after PROM-E14). Bounds: `shared/generator/schemas.ts:TurnRequest` (N7); no raw body-size 413 (backlog).
- Response 200 `{ claudeSessionId: string, data }`; `data` is `ClarifyResponse` for step `clarify`, else `GenerationResult`.
- Turn errors:
  - 409 `session_busy` (run active for `sessionId`, PROM-E15); 422 `schema_violation` only when `structured_output` is present but fails Zod ("Unexpected response from Claude", PROM-AC35).
  - 410 `session_expired` (unknown `--resume` id, PROM-E14); 502 `claude_failed` (non-zero exit, non-JSON, empty, `is_error`, or exit 0 with no `structured_output`, N2).
  - 503 `claude_unavailable` (binary missing); 504 `timeout` (PROM-AC45); 499 `canceled`.
- `POST /api/generator/cancel` request `{ sessionId: uuid }` → 200 `{ canceled: boolean }`; 400 `invalid_request`.
  - Entry found → abort it (repeat aborts harmless), await its settle (child `close` + entry release; dropped anyway after `runs.ts:SETTLE_TIMEOUT_MS`), `{ canceled: true }`. No entry → `{ canceled: false }` (D5).

## Generator model
Schemas in `shared/generator/schemas.ts`; `--json-schema` comes from `jsonSchema.ts` (`z.toJSONSchema`); refinements are not in JSON Schema, so the bridge re-validates with Zod. Bounds live in the schemas, not here.
- `Kind` (`kinds.ts`) = `"prompt" | "set" | "skill" | "plugin" | "mcp"`.
- `ClarifyResponse` = `{ summary, assumptions[], questions: Question[] }` (0 questions allowed).
- `Question` = `{ id, text, options: { id, label }[], recommendedOptionId }`; refine: `recommendedOptionId` ∈ option ids (one recommended by construction).
- Free-text answers are UI-only. `Answer` = `{ questionId, optionId: string | null, freeText: string | null }`.
- `GenerationResult` = `{ name: kebab-case, summary, files: GeneratedFile[] }`; `GeneratedFile` = `{ path: SafePath, content }`.
- `name` (PROM-D11) drives the result H1, the zip filename `<name>.zip`, the skill folder `<name>/`, and the default prompt title on save.
- Result refines (`generationResultFor` → `files.ts:checkFiles`): unique paths; no path is a folder of another; main file present and not blank; `.json` parses; prompt = 1 file; set ≥ 2 files.
- `SafePath` (`safePath.ts:isSafePath`): relative POSIX path, segments `[A-Za-z0-9._-]+` and never exactly `.` or `..`, no leading `/`, no `\`, no drive letter (PROM-E16, N3).
- `Message` (in `generator_sessions.messages`) = `{ role: "user" | "assistant", step, payload, at }`.
- Max 3 clarify rounds is enforced by the frontend state machine `src/features/generator/machine.ts`, not by Claude.

## Data
Supabase Postgres; schema in `supabase/migrations/` (0001–0003 on the remote); apply by MCP `apply_migration` or SQL editor after user OK, never `supabase db push` (ADR-0009).
- Every table: `user_id uuid not null default auth.uid() references auth.users on delete cascade`, RLS on, `created_at`, `updated_at` (trigger).
- Policies per table for select/insert/update/delete, `to authenticated`, `using (user_id = auth.uid())`, `with check (user_id = auth.uid())` (PROM-AC8).
- `categories`: `id`, `user_id`, `name` (trimmed, length check), `is_system bool` ("Other"); unique `(user_id, lower(btrim(name)))`; partial unique `(user_id) where is_system`.
  - Protect + reassign triggers and RPC `ensure_default_categories()` (ADR-0005).
- `prompts`: `id`, `user_id`, `category_id` → categories (nullable, PROM-E11), `title`, `description` (default ''), `content` (length checks mirror the Zod schemas).
  - `kind` check ∈ Kind (default `prompt`), `files jsonb not null default '{}'` (path → content), `is_template bool`, `is_favorite bool`.
  - `source_template_id` → prompts `on delete set null` (PROM-AC13); generated `search_text = lower(title || ' ' || content)`.
  - Planned `variables jsonb` (template Hint/Example per name; migration 0003, ADR-0008); defaults stay inline in `content`.
  - Index `(user_id, is_favorite desc, updated_at desc)`; `updated_at` trigger ignores updates touching only `is_favorite` / `category_id`.
- `generator_sessions`: `id`, `user_id`, `intent`, `output_type` ∈ Kind, `messages jsonb not null default '[]'`, `claude_session_id text null`.
  - `status` ∈ `clarifying | generating | ready | error | canceled`; index `(user_id, updated_at desc)` for the history page.
- Seed: the default category list lives in `ensure_default_categories()`; no per-user seed rows (user decision Q3).

## Operations
- Node pinned to 24 by `.nvmrc` (local and CI); the bridge's floor stays Node ≥ 20.12 (`process.loadEnvFile`).
- `npm run dev` → `bridge/src/checkEnv.ts` validates the bridge env first (exit 1 naming the variable), then `concurrently --kill-others-on-fail` runs `vite` and `tsx watch bridge/src/index.ts` (PROM-AC51).
  - Bridge loads `.env` via `process.loadEnvFile` (`env.ts:loadEnvLocalFile`; needs Node ≥ 20.12).
  - Vite serves on the host and port of `BRIDGE_ALLOWED_ORIGIN` with `strictPort` (exits if taken), so the page origin always matches the bridge allowlist (`shared/allowedOrigin.ts:parseAllowedOrigin`).
- `npm test` → Vitest projects `unit` (jsdom, `src/` + `shared/`) and `bridge` (node); no `.env*` file loaded, fake `VITE_*` pinned (`vitest.config.ts`).
- `npm run test:live` → Vitest project `live`: RLS live test reading `LIVE_TEST_*` from `.env`; excluded from `npm test`.
- `npm run lint` (ESLint), `npm run typecheck` (`tsc --noEmit`); `npm run check` = typecheck && lint && `npm test`.
- CI `.github/workflows/ci.yml`: on push, pull_request, workflow_dispatch; `ubuntu-latest`, `permissions: contents: read`, Node from `.nvmrc`.
  - Steps: `npm ci` → typecheck → lint → `npm test`; no secrets, never `test:live`.
- Runbook: `.team/docs/runbooks/prompt-store.md`.
- Env names (in `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `ADMIN_EMAIL` (the browser gets only `VITE_ADMIN_EMAIL_SHA256`), `ADMIN_PASSWORD` and `SUPABASE_SECRET_KEY` (only for `npm run admin:create`), `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`.
  - Optional `BRIDGE_CLAUDE_TIMEOUT_MS`; live test `LIVE_TEST_USER_A_EMAIL`, `LIVE_TEST_USER_A_PASSWORD`, same for `B`.
  - Missing required var → bridge exits, Vite config throws, or app shows a config error, each naming the variable (PROM-E19).
- Hosted build (planned, DEPLOY, ADR-0009): `vite build` → Vercel static, Production only; `vite.config.ts` sets `server` only for `command === 'serve'` and defines `__BRIDGE_ENABLED__`, so the build needs no `BRIDGE_*`.
  - Bridge off: Generator, Inbox, `HealthBadge`, Library Sync hidden; Library read-only; `/generator*`, `/inbox` redirect to `/prompts`. SPA rewrites and security headers in `vercel.json` (DEPLOY-T1).
  - Vercel env (build-time): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `ADMIN_EMAIL`; never `SUPABASE_SECRET_KEY` or `BRIDGE_*`. Creating the project, env and pushes are user actions.

## Conventions
- Feature folders own their components, hooks, queries and tests; cross-feature imports go through the feature's `index.ts`.
- Pure logic (template parser, generator schemas, arg builder, path rule, zip mapping) is framework-free and unit-tested.
- Supabase access lives in each feature's `api.ts`; tests mock `api.ts`; generator tests mock `src/lib/bridge.ts` (no live bridge in `npm test`).
- Validation limits are declared once in Zod schemas and mirrored by DB checks.
- Only `VITE_*` public values reach the browser; `BRIDGE_TOKEN` stays in `vite.config.ts` and `bridge/`; `.gitignore` has `.env`, `.env.*` except `.env.example`, and `.history/`.
- Tailwind v4: theme tokens are shadcn CSS variables in OKLCH on `:root` / `.dark` in `src/index.css` (no `tailwind.config`); values from `.team/frontend-design/DESIGN.md`.
- Markdown preview (`src/components/MarkdownPreview.tsx`): react-markdown + remark-gfm with `skipHtml`, default `urlTransform`; never `rehype-raw` (generated content is untrusted).
- The bridge never gives Claude tools; any change to `buildClaudeArgs` updates its unit test (PROM-AC44).
- No Claude child inherits the bridge env: every spawn/execFile passes `env: childEnv(process.env)` (case-insensitive allowlist; `CLAUDE_CODE_*` only an explicit list; ADR-0003 §7); bridge secrets never use `CLAUDE_` / `ANTHROPIC_` prefixes.
- Future connectors: new routes under `/api/connectors/*` behind the same guard chain (not designed).

## Planned: library-catalog (not built)
Design: `.team/system-design/library-catalog.md`. Replaces the kind/export parts above once built.
- Bridge: `GET /api/library/scan`, read-only metadata scan of fixed `~/.claude` roots (plugins, skills incl. `synced`, user and project MCP) plus server env `LIBRARY_EXTRA_PLUGIN_DIRS`, deduped to the newest copy; no client input, no Claude spawn (ADR-0006).
- Data: migration `0002_library_catalog.sql` wipes prompts and sessions, kind/output_type = `prompt` only, `prompts.files` dropped, `prompts.refs`, `generator_sessions.library_items`, table `library_items`, RPC `sync_library`; manual apply after explicit user OK (ADR-0007).
- Frontend: feature `src/features/library/` (page, `LibraryPicker`, `RefChip`); `src/lib/export/`, `KindBadge`, `FileTree`, multi-file editor removed; Generator sends `libraryItems` instead of `outputType`; result = one prompt file.

## Decision index
| ADR | Title | Status |
|---|---|---|
| 0001 | Stack fixed by the user | accepted |
| 0002 | Bridge bearer token injected by the Vite dev proxy | accepted |
| 0003 | Bridge guard chain and locked-down Claude CLI invocation | accepted |
| 0004 | Generator session state written by the frontend; bridge stateless | accepted |
| 0005 | Category invariants enforced in Postgres | accepted |
| 0006 | Read-only Library scan route on the bridge | proposed |
| 0007 | Fresh-start schema, Library table and prompt refs as jsonb | proposed |
| 0008 | Template variable metadata in prompts.variables jsonb; defaults stay in the text | proposed |
| 0009 | Hosted Vercel build of the SPA without the bridge | accepted |

## Decision log
- 2026-12-02 · Stack recorded from the user request · ADR-0001
- 2026-12-02 · Bridge token injected by the Vite proxy `headers` option · user decision; ADR-0002
- 2026-12-02 · Zip library fflate (`zipSync`) over JSZip, no ADR · user decision; easy to reverse
- 2026-12-02 · Zip layout: skill under `<name>/`, plugin/mcp/set at root · user decision
- 2026-12-02 · One export builder `src/lib/export/` for generator and editor; history page in generator feature · user added both to MVP
- 2026-12-02 · Generator view derived from `messages`; `status` = last turn outcome · cancel returns to previous step (AC40) while history shows a status (AC60)
- 2026-12-02 · Claude binary = `claude` from PATH only (`CLAUDE_BIN` removed: users run the default install), no `.cmd` shim resolution · ADR-0003
- 2026-12-02 · Markdown preview = react-markdown + remark-gfm, `skipHtml`, no rehype-raw · generated content untrusted; raw HTML disabled (DESIGN.md)
- 2026-12-02 · Tailwind v4 with OKLCH tokens · ADR-0001; designer request
- 2026-12-02 · `BRIDGE_ALLOWED_ORIGIN` drives Vite host/port (`strictPort`) and bridge allowlist, both loopback names · port drift made every call 403; no ADR
- 2026-12-02 · Unit tests load no `.env*` file · Vitest mode `test` would load the real env file
- 2026-12-02 · Single git-ignored `.env` holds app, bridge and `LIVE_TEST_*` vars · user request; user merged the env files
- 2026-12-02 · Health caches only a found CLI, never a failure; no `?fresh` param · Check again must see a fresh install; no new API surface
- 2026-12-02 · Bearer check is own code, not `hono/bearer-auth` · that middleware answers 400 to malformed headers, AC42 requires 401; ADR-0003
- 2026-12-02 · `npm run dev` validates bridge env before `concurrently` · `tsx watch` stays up after an env exit, so kill-others-on-fail never fired
- 2026-12-02 · Claude children get allowlisted env via `childEnv`, not `process.env` · user decision; `.env` secrets are in the bridge env; ADR-0003 §7
- 2026-12-02 · `childEnv` drops `CLAUDE_CODE_*` except a list, case-insensitive · security: host session token leaked via `CLAUDE_` prefix
- 2026-12-02 · Category create gated on successful seed RPC; editor and generator save share the `mainContent` rule · qa findings; app-side only
- 2026-12-02 · Turn write order, messages-only derive, `/cancel` waits for settle, uuid `claudeSessionId`, missing `structured_output` = 502 · qa pre-check D3, D5, N1, N2
- 2026-12-02 · Request bounds in `TurnRequest`; `.`/`..` path segments rejected · qa pre-check N3, N7
- 2026-12-02 · Builder feature removed; template pieces move into prompts; Hint/Example in `prompts.variables` · user decision; ADR-0008, `.team/system-design/prompts-template-editor.md`
- 2026-12-09 · SPA also deployed to Vercel with bridge features off, keyed on Vite command; shared Supabase project; no tunnel, no server-side generator · user decision; ADR-0009
