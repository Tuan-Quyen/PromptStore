# prompt-store — system design

Status: draft

> **Budget:** ≤ 200 lines per item. Contracts, not code walk-throughs — cite `file:symbol`, never copy constants. Change → rewrite the section.
> System shape, Bridge API, Generator model and Data model: `.team/ARCHITECTURE.md` (linked, not copied). ADRs 0001–0005 in `.team/adr/`. ACs: `.team/requirements/prompt-store.md`.
> State: MVP milestones M1–M5 built and PASS (PROM-T1..T25 done; archived items `.team/archive/`: prompt-store-core, -builder, -genui, -finish).

## Approach
- Single-repo app: React SPA (`src/`), credential-free Hono bridge (`bridge/`), shared pure Zod/TS (`shared/`), one SQL migration (`supabase/`). One `package.json`; aliases `@/*` → `src/*`, `@shared/*` → `shared/*`.
- Supabase is called straight from each feature's `api.ts` (no backend of our own); the bridge only runs Claude turns (ADR-0004); category invariants live in Postgres (ADR-0005).
- Trade-off: frontend owns generator session writes (simple, RLS-scoped) at the cost of losing an in-flight turn if the tab closes (ADR-0004).

## Components and files
| Area | Files | Notes |
|---|---|---|
| infra | `package.json`, `vite.config.ts`, `vitest.config.ts`, `tsconfig*.json`, `eslint.config.js`, `components.json`, `index.html`, `.env.example`, `.gitignore`, `README.md` | scripts `dev`, `test`, `test:live`, `lint`, `typecheck` (`package.json:scripts`) |
| app shell | `src/main.tsx`, `src/app/*` (`App`, `router`, `providers`, `Layout`, `PublicLayout`, `NotFound`, `ErrorBoundary`, `ConfigErrorScreen`, `ThemeProvider`, `theme`, `navigation`, `PageHeader`), `src/index.css` | OKLCH tokens from DESIGN.md; theme pre-paint script in `index.html` |
| lib | `src/lib/{env,supabase,bridge,queryKeys,errors,utils}.ts`, `src/lib/export/{layout,zip}.ts` | |
| ui kit | `src/components/ui/*` (shadcn), `src/components/{EmptyState,ErrorState,CopyButton,FavoriteToggle,KindBadge,HealthBadge,ThemeToggle,MarkdownPreview,FileTree,ExportZipButton}.tsx` | `FileTree`, `ExportZipButton` used by editor and generator result |
| auth | `src/features/auth/*` (`AuthProvider`, `RequireAdmin`, `LoginPage`, `useAuth`, `api`, `schema`) | |
| categories | `src/features/categories/*` (`CategorySidebar`, `CategoryNavItem`, `CategoryDialog`, `DeleteCategoryDialog`, `api`, `keys`, `schema`, `helpers`) | |
| prompts | `src/features/prompts/*` (`PromptListPage`, `PromptCard`, `PromptSearch`, `PromptEditorPage`, `PromptEditor`, `MultiFileEditor`, `DeletePromptDialog`, `editorModel`, `mainContent`, `api`, `schema`, `keys`, `helpers`, `useToggleFavorite`) | editor hosts Export .zip (non-`prompt` kinds) |
| builder | `src/features/builder/*` (`template`, `BuilderPage`, `VariableForm`, `TemplatePreview`, `SaveAsNewDialog`) | `template.ts:parseTemplate`/`renderTemplate` pure |
| generator | `src/features/generator/*` (`machine`, `useGeneratorSession`, `api`, `IdeaPage`, `SessionPage`, `ClarifyStep`, `ClarifyQuestion`, `ResultView`, `RefineChat`, `BridgeProgress`, `SaveToStoreDialog`, `HistoryPage`, `DeleteSessionDialog`) | |
| shared | `shared/{allowedOrigin,constants}.ts`, `shared/generator/{kinds,schemas,safePath,files,jsonSchema,index}.ts` | reused by bridge, generator, editor, export |
| bridge | `bridge/src/{index,checkEnv,app,server,env,guard,runs}.ts`, `bridge/src/claude/{args,run,killTree,resolveBin,health,childEnv}.ts`, `bridge/src/prompts/{clarify,generate,refine,index}.ts`, `bridge/src/routes/{health,generator}.ts` | ARCHITECTURE § Building blocks |
| data | `supabase/migrations/0001_init.sql`, `supabase/tests/rls.live.test.ts` | owned by dba |

## Contracts
Bridge HTTP (`/api/health`, `/api/generator/turn`, `/api/generator/cancel`), guard order, error codes and Generator schemas: ARCHITECTURE § Bridge API and § Generator model. Frontend-internal and build contracts below.

### Env, config and dev command
- `src/lib/env.ts:env` — Zod-parsed `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ADMIN_EMAIL`; failure → `ConfigErrorScreen` naming the first missing var (PROM-E19).
- Single env file `.env` (git-ignored); bridge reads it with `process.loadEnvFile('.env')` only in entries `bridge/src/index.ts` and `bridge/src/checkEnv.ts`; tests pass a plain object as `source`.
- `shared/allowedOrigin.ts:parseAllowedOrigin(value) → { origin, hostname, port, hosts, origins }` — single source for Vite port and bridge allowlist.
  - Accepts only `http://localhost:<port>` or `http://127.0.0.1:<port>` (explicit port); `hosts`/`origins` = both loopback names on that port; one trailing `/` is normalised away; any other path, query or hash throws naming `BRIDGE_ALLOWED_ORIGIN`.
- `shared/constants.ts:BRIDGE_TOKEN_MIN_LENGTH` — one source for the token length rule in `vite.config.ts` and `bridge/src/env.ts`.
- `vite.config.ts` — `loadEnv(mode, cwd, '')`; throws naming a missing `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, or a token shorter than the minimum; proxy per ADR-0002.
  - `server.host`/`server.port` from `parseAllowedOrigin`, `server.strictPort: true` (Vite exits if the port is taken), so Vite never serves on a port the bridge rejects.
- `vitest.config.ts` (test isolation):
  - Standalone: never imports `vite.config.ts`; re-declares plugins and aliases. Root `envDir: false` (Vite docs: disables `.env` loading); root `test.env` pins fake `VITE_*` values.
  - Projects `unit` (jsdom: `src/`, `shared/`) and `bridge` (node: `bridge/`), `extends: true`; `bridge` also pins fake `BRIDGE_*` (token deliberately below minimum), overwriting any shell export.
  - Project `live` (`extends: false`, `supabase/tests/**/*.live.test.ts`, node): `test.env` = `loadEnv` of `.env` filtered to `VITE_SUPABASE_`, `LIVE_TEST_` prefixes; names `LIVE_TEST_USER_{A,B}_{EMAIL,PASSWORD}`.
  - Guard tests: `src/test/env-isolation.test.ts` asserts the fake Supabase URL; `bridge/src/env-isolation.test.ts` asserts the pinned fake `BRIDGE_TOKEN`. Per-test variants use `vi.stubEnv` + `vi.unstubAllEnvs`.
- `tsconfig.json` — `paths` for `@/*` and `@shared/*` in the root file itself: tsx reads the cwd `tsconfig.json` (tsx docs); whether tsx follows `references` is `unverified`.
- `npm run dev` (`package.json:scripts.dev`) — `tsx bridge/src/checkEnv.ts` first, then `concurrently --kill-others-on-fail` running Vite and `tsx watch bridge/src/index.ts`.
  - `checkEnv.ts` runs `env.ts:loadEnv`, exits 1 naming the variable, else 0, starting no server: a bad env stops the command before either process starts.
  - Why: `tsx watch` does not exit when its child exits (`unverified`: tsx docs silent), so `--kill-others-on-fail` never fires for a bridge env error. It still covers Vite (strictPort or config throw). A bridge crash after start leaves `tsx watch` waiting; badge shows unreachable.
- `bridge/src/env.ts:loadEnv(source = process.env)` — requires `BRIDGE_TOKEN` (min length), `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`; optional `BRIDGE_CLAUDE_TIMEOUT_MS`, `CLAUDE_BIN`; missing → stderr names var, exit 1.
- `bridge/src/claude/childEnv.ts:childEnv(source)` — pure, case-insensitive allowlist (exact names incl. `NODE_EXTRA_CA_CERTS`, `ANTHROPIC_*`, `CLAUDE_*` except `CLAUDE_CODE_*` beyond its explicit list and `CLAUDE_BIN`); drops all else (ADR-0003 §7).
  - Every Claude `spawn`/`execFile` (health `--version`, `run.ts` runner) passes `env: childEnv(process.env)`, never the inherited bridge env.
- `bridge/src/guard.ts` bearer step — own check, not `hono/bearer-auth` (Hono answers 400 to malformed headers and restricts the token charset).
  - Header exactly `Bearer <token>`; SHA-256 digests compared with `crypto.timingSafeEqual`. Missing, other scheme, empty or wrong token → 401 `unauthorized`, our body, no spawn.

### Client bridge and health
- `src/lib/bridge.ts`: `getHealth(signal?) → Health`; `runTurn(req, signal) → TurnResponse`; `cancelTurn(sessionId) → { canceled }`.
  - Errors: `BridgeError { code, status, message }`; `code` = bridge `error.code`, or `unreachable` (fetch `TypeError`, or 5xx without our body), `aborted` (own signal), `forbidden` (any 403, incl. Vite's host check).
  - `toHealthState(query)` → `loading` · `ok` · `claude_missing` · `unreachable` · `unauthorized` · `forbidden`; any other error → `unreachable`. `HealthBadge` renders these six only.
  - `healthQueryOptions` (badge and generator gating): 30 s poll, no background poll, refetch on focus, `staleTime: 0`; `shouldRetryHealth` retries once after `HEALTH_RETRY_DELAY_MS` only for `unreachable`.
  - State comes from the newest settled result (`errorUpdatedAt` vs `dataUpdatedAt`); `isFetching` ignored, so a refetch keeps the last state (no flicker).
  - `forbidden` is defensive (old tab on an earlier port, Vite host check, hand-edited env); the badge tells the user to open the URL Vite prints. Generator calls map 403 the same way.
- `src/lib/errors.ts:toUserMessage(err)` — `23505` on categories → "Category already exists"; `P0001` `system_category_protected` → "Other can't be changed"; 401/`PGRST301` → session-expired path (PROM-AC7); else generic.

### Feature data access (all via `supabase`, RLS-scoped, `user_id` defaulted by DB, never sent)
- auth: `signIn`, `signOut`, `onAuthChange`. categories: `ensureDefaults()` = `rpc('ensure_default_categories')`, `list`, `create`, `rename`, `remove`, `promptCount`.
  - Seeding (AC19/AC22): `ensureDefaults` is one query (`staleTime: Infinity`) after the admin gate; `list()` runs only after it succeeds; failure → Categories error + Retry; "Add category" disabled until seeded.
  - A category set without "Other" (direct API only) is not repaired; deleting from it → E11.
- prompts: `list({ categoryId?, favorites?, q? })` (search escapes `\ % _`), `get`, `create`, `update`, `setFavorite`, `remove`.
- generator: `createSession`, `getSession` (`maybeSingle`; null → not found), `appendMessage`, `setStatus`, `listSessions()` (newest 100, summary columns), `deleteSession` (0 rows = success, E22).
  - `appendMessage(id, msg, patch)` reads the row, keeps the longest valid prefix (`machine.ts:parseMessages`), appends and writes array + `patch` in one update (last write wins, PROM-E8); serialised per session.
  - A user `msg` replaces a trailing user message (a retried turn keeps one pending user message, D3).

### Files, content and editor save
- `shared/generator/files.ts:checkFiles(kind, files) → { ok } | { ok: false, reason }` — single file-rule source for bridge, save and export; first failure wins; `reason` user-facing.
  - Rules: prompt = 1 file, set ≥ 2, others ≥ 1; every path `isSafePath`; no path is a folder prefix of another (N3); main file present and non-blank (D4); `.json` files parse. `schemas.ts:generationResultFor(kind)` adds unique paths.
- `MAIN_FILE` lives in `shared/generator/kinds.ts` (re-exported by `files.ts`). `files.ts:mainContent(kind, files)` = `content` on save: prompt = its only file, skill/plugin/mcp = main file, set = sorted path index; null when not derivable.
- Open discrepancy: PROM-T13 was to make `shared/generator/files.ts` the one copy, but `src/features/prompts/mainContent.ts` (own `MAIN_FILE` + `mainContent`) still exists and is imported by `editorModel.ts` and `schema.ts`; the generator uses the shared one.
- Editor save (AC38, AC38a, AC58; `PromptEditorPage.tsx`, `editorModel.ts`, `api.ts:update`): patch keys only `title, description, category_id, is_template, content, files`; multi-file kinds edit existing files only (no add/remove/rename).
  - Multi-file kinds send `files` + `content: mainContent(kind, files)`; `null` → `content` left out. Kind `prompt` edits `content`; with exactly 1 file, also sends `{ <that path>: content }`.
  - Invariant: non-empty `files` ⇒ `content === mainContent(kind, files)`. Validation: `content` 1–100000 non-blank, each file ≤ 100000; `.json` not parsed on save (export reports it, AC59).
  - Copy (PROM-D18): kind `prompt` copies the Content field; multi-file kinds copy saved `content`, disabled ("Save changes first") while dirty, like Export. Card Copy copies stored `content`.

### Export
- `src/lib/export/layout.ts:exportName({ name?, title, kind })` — `name`, else title slug (N4: NFKD, strip marks, `đ` → `d`, lowercase, non-`[a-z0-9]` runs → `-`, max 64), empty → `kind` (E21).
- `layout.ts:zipEntries(kind, name, files)` — runs `checkFiles`; skill prefixes `<name>/`, others unprefixed; `prompt` → error. Accepts set, skill, plugin, mcp on Result and Editor (AC39, AC57), so `ExportZipButton` has no per-screen kind list.
- `src/lib/export/zip.ts:downloadZip(name, entries)` — fflate `zipSync`, `application/zip` Blob, object URL `<name>.zip`, revoked after click. Lives in `src/lib/`: the bridge never zips.

### Generator machine
- `src/features/generator/machine.ts` (D2) — pure `reduce(state, event)`, no clock or I/O; `useGeneratorSession.ts` runs effects and feeds outcomes back as events.
  - State = `base × turn`; `base` = `idea | clarify(round, response, answers) | result`, derived only from the last valid assistant message, advancing only on `TURN_OK`.
  - `turn` = `idle | running | canceling | error(code)`, non-idle carrying the pending `{ step, request, userMessage }`. `viewOf`: running/canceling `generate`/`refine` → `generating`, else `base.kind`.
  - Events: `SUBMIT_IDEA`, `SUBMIT_ANSWERS`, `GENERATE_NOW`, `REFINE`, `TURN_OK`, `TURN_FAILED`, `CANCEL`, `CANCEL_DONE`, `RETRY`, `RESTART_WITH_HISTORY`. After `CANCEL_DONE`/`TURN_FAILED` the base is unchanged (AC40).
  - `recoveryFor`: `session_expired` → `RESTART_WITH_HISTORY` (`claudeSessionId: null`, `history` = committed messages); other codes (incl. `interrupted`) → `RETRY` same request (E14).
  - Round 3 submitted or "Generate now" → `running('generate')`, unanswered = recommended (AC33, AC34); `TURN_OK` with 0 questions → generate at once (E12).
  - Derive (D3, `initialState`): replay messages to the longest valid prefix, never throw; trailing user message → `error('interrupted')` with the request rebuilt. Row `status` is a badge only.
  - Turn writes (`statusBeforeTurn`, `statusAfterOk`, `statusAfterFailure`): before `/turn`, append the user message with status `clarifying` or `generating`; on 200 append assistant + `claude_session_id`, status `clarifying` | `ready`; on failure `setStatus` `error` | `canceled`.
  - Cancel (D5): `CANCEL` → hook aborts the fetch, `turn = canceling` (submit disabled), awaits `cancelTurn` (success or failure), then `CANCEL_DONE`. Leaving the page aborts the call; the stored user message becomes an interrupted turn (AC61).

### Routes and theme
- `/`, `/login`, `/prompts`, `/prompts/new`, `/prompts/:id`, `/prompts/:id/build`, `/generator`, `/generator/history`, `/generator/:sessionId`, `*` (`src/app/router.tsx`).
  - `/` = index route inside `RequireAdmin` → `/prompts` (PROM-AC1); no session → `/login?next=%2F`. `/login` and `*` render in `PublicLayout` (ThemeToggle + outlet), so `LoginPage` never imports `ThemeToggle`.
  - Sidebar: Library (All prompts, Favorites `/prompts?view=favorites`), Categories group, Tools (Generator, Generator history).
- Theme (PROM-AC47): `localStorage` key `prompt-store-theme`, values `light` | `dark` | `system` (absent/other = `system`); every access in try/catch.
  - `index.html` pre-paint script adds `.dark` to `<html>` when resolved dark; `ThemeToggle` writes the same key and follows `matchMedia` in `system`; a test asserts `index.html` holds the key literal.

## Data and migrations
Model per ARCHITECTURE § Data and ADR-0005; `supabase/migrations/0001_init.sql` (dba) holds the statements and rollback steps.
- Common: `user_id uuid not null default auth.uid() references auth.users on delete cascade`, `created_at`/`updated_at`, `set_updated_at()` trigger, RLS on; four policies per table `to authenticated` with `(select auth.uid()) = user_id`; no `anon` policy.
- `categories`: `name` 1–40 trimmed chars, `is_system`; unique `(user_id, lower(btrim(name)))`; partial unique `(user_id) where is_system`.
  - `protect_system_category` trigger raises `system_category_protected` on client insert with `is_system`, delete/rename of the system row, or `is_system` change; `reassign_to_other` moves a deleted category's prompts to "Other"; both skip when `auth.uid()` is null.
- `prompts`: `kind` in (`prompt`,`set`,`skill`,`plugin`,`mcp`); `title` 1–200, `description` ≤ 500, `content` 1–100000, `files jsonb` object; `is_template`, `is_favorite`; generated `search_text`; index `(user_id, is_favorite desc, updated_at desc)`.
  - Same-owner composite FKs `(category_id, user_id)` and `(source_template_id, user_id)` with `on delete set null (<col>)` (Postgres ≥ 15): FK checks bypass RLS.
  - `updated_at` unchanged when only `is_favorite` and/or `category_id` change (AC16, AC22); any other column bumps it.
- `generator_sessions`: `intent` 1–4000, `output_type` kind check, `status` (5 values), `messages jsonb` array, `claude_session_id`; index `(user_id, updated_at desc)` (AC60). No table references it, so deleting a session never touches prompts (AC63).
- RPC `ensure_default_categories()`: `security definer`, inserts the 6 defaults (Other `is_system`) only when the user has none; `authenticated` only. No `seed.sql` (AC54 seed = the RPC).

| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand (greenfield) | `0001_init.sql`: tables, indexes, checks, triggers, policies, RPC; one transaction | new objects only; FKs lock `auth.users` (SHARE ROW EXCLUSIVE) for ms; < 1 s | manual: statements in the `0001_init.sql` header; R2 steps there too |

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Claude CLI behaviour (`--json-schema` with `--tools ""`, stdin prompt, `.exe` lookup, unknown `--resume` signal, `taskkill /T`) | generator dead, wrong E14 code, orphans | spike run (`spike/claude-cli-spike.md`, git-ignored); status and fallbacks in ADR-0003; `CLAUDE_BIN` override |
| `childEnv` drops a var Claude needs (Git Bash lookup, a `CLAUDE_CODE_*` option) | health or turn fails | add the name to `childEnv.ts` + ADR-0003 §7 |
| Vite proxy 5xx without body when bridge is down | wrong health label | body-less 5xx → `unreachable` |
| Protect/reassign triggers vs admin delete cascade | can't remove a user in Dashboard | `auth.uid() is null` skip; `test:live` has user JWTs only, so R2 is a manual Dashboard step (dba) |
| `.env` leaking into `npm test` | tests hit real Supabase | `envDir: false`, fake `test.env`, guard tests |
| Leftover `.env.local` | overrides Vite env only | must be removed; `.env` is the single env file |
| Vite port drift from `BRIDGE_ALLOWED_ORIGIN` | every `/api` call 403 | port derived + `strictPort`; residual 403 → `forbidden` badge |

## Rejected alternatives
- `name` column on `prompts` for export — schema + form field for one use; title slug meets AC55/E21.
- Zip builder inside the generator feature — cross-feature coupling; `src/lib/export/` serves both.
- Separate history table — `generator_sessions` already holds what AC60 lists.
- Bridge-side zip — needs file writes or streaming for no gain; browser zip is pure.
- Pagination — single user; newest 100 sessions, prompts unpaginated (PROM-D10).
- `hono/bearer-auth` — 400 on malformed headers (AC42 says 401) and charset limits on the token.

## Implementation plan
All milestones built and PASS: M1 walking skeleton · M2 prompts + categories · M3 builder · M4 generator · M5 export + history + README. Tickets PROM-T1..T25 done; details in `.team/archive/prompt-store-{core,builder,genui,finish}`.

| Step | What | Files | Status | ACs |
|---|---|---|---|---|
| 0 | CLI spike | `spike/claude-cli-spike.md` (git-ignored) | done | AC29, AC44, AC45, E14 |
| 1–4 | M1 scaffold, migration + RLS live test, bridge skeleton + health, shell + auth | infra, `supabase/`, `bridge/src/`, `src/app/`, `src/features/auth/` | done | AC1–AC8, AC19 (DB), AC22a, AC41–AC43, AC46, AC47, AC51, AC54, E19 |
| 5–6 | M2 categories; prompts list, editor, delete | `src/features/{categories,prompts}/`, `src/lib/errors.ts` | done | AC9–AC22a, AC38a, AC48–AC50, E5–E11, E20 |
| 7 | M3 builder | `src/features/builder/` | done | AC23–AC28, E1–E4 |
| 8–10 | M4 shared generator, bridge turn, generator UI | `shared/generator/`, `bridge/src/{claude,prompts,routes}/`, `bridge/src/runs.ts`, `src/features/generator/` | done (except the `mainContent` single-copy move, see Contracts) | AC29–AC38a, AC40, AC44, AC45, E12–E18 |
| 11–13 | M5 export, history page, README | `src/lib/export/`, `ExportZipButton.tsx`, `HistoryPage`, `DeleteSessionDialog`, `README.md` | done | AC39, AC52, AC53, AC55–AC64, E16, E21, E22 |

## Decision log
- 2026-12-02 · CLI spike first, blocking only bridge steps · it could change `buildClaudeArgs`, nothing else
- 2026-12-02 · Five milestones, M1 walking skeleton incl. full migration · schema known; RLS and proxy risk proven first
- 2026-12-02 · Export name = title slug, no `name` column · matches BA assumption E21; one less schema field
- 2026-12-02 · `checkFiles` in `shared/generator/files.ts` is the single file-rule source · AC59 reasons equal AC35/E16 rules
- 2026-12-02 · No `seed.sql`; defaults via RPC · rows need `auth.uid()` (user decision Q3)
- 2026-12-02 · Export for set, skill, plugin, mcp on both screens · ba widened AC39 to set; no screen-specific kind list
- 2026-12-02 · Tests isolated: standalone `vitest.config.ts`, `envDir: false`, fake `test.env`, separate `live` project · a missing fake never falls back to a real value (spec-1)
- 2026-12-02 · Vite host/port from `BRIDGE_ALLOWED_ORIGIN` with `strictPort`; any 403 → `forbidden` · one env var drives both sides; drift fails at start (spec-2)
- 2026-12-02 · Prompt `updated_at` ignores favorite/category-only changes · category delete must not reorder moved prompts; organising is not editing (spec-8)
- 2026-12-02 · Health: only `available: true` cached 30 s; Check again = plain refetch · cached `available:false` hid a fresh install (ARCHITECTURE § Bridge API)
- 2026-12-02 · `spike/` git-ignored, report not committed · holds local paths and raw CLI output; durable findings go to ADR-0003
- 2026-12-02 · Live test env names `LIVE_TEST_USER_{A,B}_{EMAIL,PASSWORD}` · qa spec-6; the user's `.env` must use these names
- 2026-12-02 · `/` = protected index route → `/prompts` · qa spec-9: AC1 names `/`; reuses `RequireAdmin`
- 2026-12-02 · Same-owner composite FKs on `category_id`, `source_template_id` · FK checks bypass RLS; plain FKs let user B reference user A's ids
- 2026-12-02 · Bridge Vitest project pins fake `BRIDGE_*`; canary asserts the pin · qa spec-10: a shell export made the check fail wrongly
- 2026-12-02 · Own bearer check with `timingSafeEqual`, 401 for all failures; health retries once on `unreachable` · qa spec-11: AC42 says 401
- 2026-12-02 · `parseAllowedOrigin` accepts one trailing `/`, normalised · qa spec-12: `URL` cannot tell the forms apart
- 2026-12-02 · No sidebar link may 404; generator routes were placeholders until T20/T22 · qa spec-13; avoided later `Layout.tsx` link edits
- 2026-12-02 · `@shared/*` paths in root `tsconfig.json` · qa spec-14: tsx reads the cwd `tsconfig.json`
- 2026-12-02 · Theme key `prompt-store-theme`; ThemeToggle on login via `PublicLayout` · qa spec-15: pre-paint script and toggle must agree
- 2026-12-02 · Single env file `.env` replaces `.env.local` and `.env.live-test.local` · user request; a leftover `.env.local` would still override Vite
- 2026-12-02 · `dev` validates bridge env with `checkEnv.ts` before `concurrently` · qa spec-16: `tsx watch` does not exit on child failure
- 2026-12-02 · Claude children get `childEnv(process.env)` allowlist · user decision "Có, lọc env": `.env` secrets live in the bridge env; ADR-0003 §7
- 2026-12-02 · `CLAUDE_CODE_*` only via explicit list, `CLAUDE_BIN` dropped, case-insensitive, `NODE_EXTRA_CA_CERTS` kept · security F2: host session token leaked via `CLAUDE_` prefix
- 2026-12-02 · Seed gate: create disabled until RPC succeeds; editor edits existing files only · qa F-seed, F-files
- 2026-12-02 · Machine `base × turn`, messages-only derive, pending user message replaced · qa D2–D4; built and passed review, security, qa
