# prompt-store — requirements

Status: confirmed. Key: PROM. Basis: C confirmed by the user · E evidenced · A assumption. MVP milestones M1-M5 built and PASS (tickets PROM-T1..T25 done).

## Goal
A single admin keeps, categorises, reuses and generates prompts (also Claude Code skills, plugins, MCP configs) in one local web app, with prompt text parameterised via templates and AI-assisted generation through a local bridge to Claude Code headless.

## Out of scope
- Connectors (Google Drive, GitHub, ...): later phase, will run through the local bridge.
- Public sharing, versioning, team workspace, multiple users, roles, sign-up page.
- Deploy/production build, PWA, mobile layout.
- Giving Claude write-file or Bash tools in the bridge.

## User stories
- S1 — As the admin, I want to sign in with email/password and be the only one let in, so that my prompts are private.
- S2 — As the admin, I want to create, edit, delete and copy prompts, so that I keep a reusable library.
- S3 — As the admin, I want default and custom categories, so that I can classify prompts.
- S4 — As the admin, I want search, category/Favorites filters and one-tap stars, so that I find the right prompt fast.
- S5 — As the admin, I want templates with {{param}} variables and a live preview, so that I reuse one prompt for many cases.
- S6 — As the admin, I want to give an idea and a target output type and answer Claude's clarifying questions, so that the output fits my intent.
- S7 — As the admin, I want to review, edit, refine, save or export the generated files, so that I can use them directly.
- S8 — As the admin, I want the bridge locked to my machine with a health indicator, so that nothing else can drive my Claude CLI.
- S9 — As the admin, I want a minimal, accessible dark/light UI with all states covered, so that the app is pleasant and predictable.
- S10 — As the admin, I want one command to run everything plus tests and README, so that setup and maintenance are easy.
- S11 — As the admin, I want to export a stored skill/plugin/MCP/set as .zip from the prompt editor, so that I can use it without re-running the Generator.
- S12 — As the admin, I want a page listing my generator sessions to resume or delete, so that I can continue earlier work.

## Acceptance criteria
All built and PASS. (A) = assumption.
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| PROM-AC1 | S1 | No session | Open `/` or `/prompts` | Redirected to `/login`; requested path remembered |
| PROM-AC2 | S1 | Supabase user whose email equals VITE_ADMIN_EMAIL (case-insensitive) | Submit correct email/password | Redirected to remembered path or `/prompts`; session survives page reload |
| PROM-AC3 | S1 | Login form | Submit wrong password / empty email / malformed email | Inline errors ("Invalid email or password" / field errors), stays on `/login`, no session |
| PROM-AC4 | S1 | Valid Supabase user with email ≠ VITE_ADMIN_EMAIL | Sign in succeeds at Supabase | Signed out immediately, "This account is not allowed" shown, no data request sent |
| PROM-AC5 | S1 | Signed-in admin | Open `/login` or `/login?next=/prompts/x` | Redirected at once to the safe `next` if valid, else `/prompts`; valid only if it starts with a single `/` (not `//` or `/\`) and is not an absolute URL or `javascript:`; no register route, unknown path shows 404 |
| PROM-AC6 | S1 | Signed-in admin | Click Sign out | Session cleared, redirected to `/login`; browser Back shows no protected content |
| PROM-AC7 | S1 | Session expired and refresh fails | Any protected navigation or request | Redirected to `/login` with toast "Session expired"; remembered path kept |
| PROM-AC8 | S1 | Rows owned by user A; user B and anon exist | B or anon selects/updates/deletes A's rows in categories, prompts, generator_sessions; B inserts with user_id = A | Zero rows visible/affected; insert rejected by RLS (live test with LIVE_TEST_USER_A/B) |
| PROM-AC9 | S2 | Prompt form | Save with title "SEO brief", content "Write a brief", empty description | Prompt created, appears in list, toast "Prompt created", created_at = updated_at |
| PROM-AC10 | S2 | Prompt form | Save with empty title or empty content, title >200 chars, description >500 chars | Field error ("Title is required", etc.), no request sent |
| PROM-AC11 | S2 | Existing prompt | Edit title and save | Persisted, updated_at later than before, created_at unchanged |
| PROM-AC12 | S2 | Existing prompt | Click Delete | Confirm dialog names the prompt; Cancel keeps it; Confirm deletes it and shows toast |
| PROM-AC13 | S2 | Template T with derived prompts D | Delete T | T deleted; D kept with source_template_id = null |
| PROM-AC14 | S2 | Card or editor | Click Copy | Content on clipboard, toast "Copied"; clipboard denied → error toast |
| PROM-AC15 | S4 | Unstarred prompt | Click star | Star filled instantly (before response), persisted; request fails → star reverts, error toast |
| PROM-AC16 | S4 | Prompts A (starred, old), B (unstarred, newest) | Open list | Order A, B: starred first, then updated_at desc; toggling a star does not change updated_at |
| PROM-AC17 | S4 | Prompts with title "SEO brief" and content "optimise seo" | Search "seo" (any case) | Both matched on title or content (case-insensitive substring); applied after 300 ms debounce; no match → empty state with clear-search action |
| PROM-AC18 | S4 | Sidebar with categories and Favorites | Select "Marketing", add search, then select Favorites | Category + search combine; Favorites shows only starred prompts; selection reflected in URL and reload keeps it |
| PROM-AC19 | S3 | First sign-in, user has no categories | App creates them at login (idempotent) | Engineer, Research, Marketing, Video, Writing, Other exist exactly once; repeated or concurrent logins add no duplicates; user who already has categories gets none added |
| PROM-AC20 | S3 | Category form | Create "Design" (1–40 chars) | Appears in sidebar and category picker; duplicate name (case-insensitive) → "Category already exists" |
| PROM-AC21 | S3 | Category "Design" | Rename to "UI" | Sidebar and all its prompts show "UI"; empty or >40 chars rejected |
| PROM-AC22 | S3 | Category "Design" with 3 prompts | Delete | Confirm dialog states "3 prompts will move to Other"; after confirm the category is gone and all 3 prompts are in "Other" (none lost) |
| PROM-AC22a | S3 | Category "Other" | Look for Delete / try deleting via API | No Delete action in UI; a delete attempt is refused and "Other" remains |
| PROM-AC23 | S5 | Prompt marked is_template with content "Write {{tone|formal}} email to {{name}}" | Open Builder | Form has "tone" prefilled "formal" and "name" empty; preview "Write formal email to {{name}}" |
| PROM-AC24 | S5 | Same template | Enter name "An" | Preview updates live to "Write formal email to An" |
| PROM-AC25 | S5 | Variable without default (no "|") left empty | View builder | Warning "1 variable not filled: name", unfilled placeholder highlighted in preview; Copy still allowed. A defaulted variable the user clears (`{{tone|formal}}` → '') renders '' and is not unfilled |
| PROM-AC26 | S5 | Filled builder | Click Copy | Rendered text (not template source) on clipboard, toast "Copied" |
| PROM-AC27 | S5 | Filled builder | Save as new prompt | New prompt: rendered content, is_template=false, source_template_id = template id, same category, title default "<title> (copy)" editable |
| PROM-AC28 | S5 | Template without variables | Open Builder | "No variables found" message; preview equals content |
| PROM-AC29 | S6 | Generator page | Submit idea "A skill that reviews SQL" with type Claude Code skill | Session row (status clarifying) created, loading state with Cancel; bridge called with --output-format json and the schema |
| PROM-AC30 | S6 | Generator page | Submit empty idea, idea >4000 chars, or no output type | Field error, no bridge call; types offered (kind): prompt, set, skill, plugin, MCP config |
| PROM-AC31 | S6 | Bridge returns valid analysis | Render clarify step | Shows summary, assumptions, ≤4 questions each with options (one marked "Recommended", preselected) plus a free-text field |
| PROM-AC32 | S6 | Clarify step | Submit answers | Next call reuses claude_session_id via --resume; messages persisted in generator_sessions; round counter shown |
| PROM-AC33 | S6 | Round 3 answered | Submit | No further questions: generation starts automatically |
| PROM-AC34 | S6 | Any clarify step | Click "Generate now" | Generation starts with answers so far; unanswered questions use the recommended option |
| PROM-AC35 | S6 | Bridge response violating schema (e.g. 5 questions, no recommended option) | Receive | Error state "Unexpected response from Claude" with Retry; no crash, session kept |
| PROM-AC36 | S7 | Generated skill with SKILL.md and references/a.md | View result | File tree + editor + preview split; selecting a file shows it; edits kept in local state |
| PROM-AC37 | S7 | Result view | Send refine message "shorter" | Bridge call via --resume with current file contents; files updated, chat shows the turn |
| PROM-AC38 | S7 | Result of type single prompt / prompt set / skill / plugin / MCP | Save to store | One row with kind prompt / set / skill / plugin / mcp, files jsonb {path: content}, content = main file (for set: an index of its prompts); appears in list with kind badge |
| PROM-AC38a | S7 | Generated prompt set with prompts "a.md", "b.md" | Save to store | Exactly one row kind=set (not 2 rows), files holds both prompts; Copy copies content, editor shows each file |
| PROM-AC39 | S7 | Result of type skill, plugin, MCP, prompt set | Export .zip | Zip contains `<name>/SKILL.md`; `.claude-plugin/plugin.json`; `.mcp.json`; the set's files flat at root (same as AC57), at exact paths, valid JSON where applicable; single prompt has no export |
| PROM-AC40 | S6, S7 | A bridge call in progress | Click Cancel | Request aborted, Claude child process killed, UI returns to previous step, session intact |
| PROM-AC41 | S8 | Bridge started | Inspect listening socket | Bound to 127.0.0.1 only |
| PROM-AC42 | S8 | Bridge running | Request /api/* (incl. health) without or with wrong bearer token | 401, no Claude process started; token read from .env, never hard-coded |
| PROM-AC43 | S8 | Bridge running | Request with Host "evil.com" or Origin other than the Vite dev origin | 403, no Claude process started |
| PROM-AC44 | S8 | Bridge invoking Claude | Build CLI args | Write/Edit tools and Bash are not allowed (verified by unit test on the arg builder) |
| PROM-AC45 | S8 | Claude call exceeds the timeout (default 120 s, env-configurable) | Wait | Process killed, 504-style error, UI shows timeout error with Retry |
| PROM-AC46 | S8 | Bridge up, Claude CLI installed/missing/bridge down | Load app | GET /api/health → bridge ok + Claude {available, version}; UI badge shows ok / Claude missing / bridge unreachable |
| PROM-AC47 | S9 | Any theme | Toggle theme | Dark/light switches, defaults to OS preference, choice persisted |
| PROM-AC48 | S9 | Prompt list, categories, generator, builder | Loading / zero data / request failure | Skeleton or spinner / empty state with call to action / error state with Retry, respectively |
| PROM-AC49 | S9 | Any screen | Navigate with keyboard only | All controls reachable by Tab in logical order, visible focus, dialogs trap focus and close on Esc, icon buttons and inputs have accessible labels |
| PROM-AC50 | S9 | Viewport 1024–1920 px wide | Use app | No horizontal scroll; builder, generator and editor split form/preview in two panes |
| PROM-AC51 | S10 | .env filled | Run `npm run dev` | Vite and bridge start together (concurrently); fetch `/api/health` via Vite proxy succeeds |
| PROM-AC52 | S10 | Repo | Check files | `.env.example` lists variable names only; `.gitignore` ignores `.env` and `.env*.local`; README covers Supabase setup (disable sign-up, create admin user), Claude Code CLI install, run |
| PROM-AC53 | S10 | Repo | Run `npm test` | Vitest + RTL pass for: variable parser, favorite optimistic update, auth/CRUD/builder flows, generator flow with bridge mocked, generator Zod schema |
| PROM-AC54 | S10 | Empty Supabase project | Apply migration SQL | Tables categories, prompts, generator_sessions with specified columns, RLS policies (user_id = auth.uid()) and seed exist |
| PROM-AC55 | S11 | Saved prompt kind=skill, title "SQL Review", files SKILL.md + references/a.md, no unsaved changes | Click "Export .zip" in the editor | Downloads `sql-review.zip` with exactly `sql-review/SKILL.md` and `sql-review/references/a.md`; same entries as Generator export (AC39) |
| PROM-AC56 | S11 | Saved prompt kind=plugin (`.claude-plugin/plugin.json`, `skills/x/SKILL.md`) or kind=mcp (`.mcp.json`) | Click "Export .zip" | Zip holds files at root, unprefixed: `.claude-plugin/plugin.json` + `skills/x/SKILL.md`; `.mcp.json`; `.json` files are valid JSON |
| PROM-AC57 | S11 | Saved prompt kind=set with a.md, b.md (A) | Click "Export .zip" | Zip holds `a.md` and `b.md` at root; kind=prompt rows show no Export button (Copy covers them) |
| PROM-AC58 | S11 | Editor with unsaved changes to files or title | View Export button | Disabled with hint "Save changes first"; enabled again after save |
| PROM-AC59 | S11 | Row with unsafe path (`../x`), invalid JSON in a `.json` file, or missing main file (skill without SKILL.md) | Click "Export .zip" | Error toast "Cannot export: <reason>", no download, no request sent |
| PROM-AC60 | S12 | Sessions A (clarifying, 10:00) and B (ready, 11:00) | Open `/generator/history` (keyboard-reachable "History" link on `/generator`) | Rows B, A (generator_sessions.updated_at desc): intent (100 chars + ellipsis), output type, status badge, updated time |
| PROM-AC61 | S12 | History list | Click a row | Opens `/generator/:sessionId` at the step its status implies: clarifying → saved clarify step with answers so far; ready → result view; error/canceled/generating (nothing running) → last step with Retry (A) |
| PROM-AC62 | S12 | History page | Loading / user has 0 sessions / request fails | Skeleton / empty state "No sessions yet" with "New generator session" action / error state with Retry |
| PROM-AC63 | S12 | Session row | Click Delete | Confirm dialog names the intent; Cancel keeps it; Confirm deletes the row, toast, list updates; prompts saved from it stay; failure → error toast, row stays (A) |
| PROM-AC64 | S12 | `/generator/:sessionId` for a deleted or unknown id | Open | "Session not found" state with link to `/generator/history`; no bridge call |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| PROM-E1 | Variable syntax variants `{{ name }}`, `{{name|}}`, `{{a|x|y}}` | Name trimmed; `{{name|}}` default empty string (counts as filled); split at first `|`, default "x|y". An occurrence renders as its source text only when its value is '' and the variable has no default |
| PROM-E2 | Malformed `{{name`, `{{}}`, `{{1bad}}`, `{{a b}}` | Left as literal text, not a variable (name must match `[A-Za-z_][A-Za-z0-9_]*`) |
| PROM-E3 | Same variable repeated with different defaults | One field; first occurrence's default wins; all occurrences replaced |
| PROM-E4 | Value entered contains `{{x}}` or `$&` | Inserted literally, never re-parsed or treated as regex replacement |
| PROM-E5 | Very long content (100k chars) | Saved up to 100,000 chars; over → field error |
| PROM-E6 | Rapid double-click on star | Final state matches last click; no duplicate requests left inconsistent |
| PROM-E7 | Network lost during save | Error toast, form keeps user input |
| PROM-E8 | Edit prompt twice in two tabs | Last write wins (single user); no crash |
| PROM-E9 | Search with `%`, `_`, `,` or quotes | Treated as literal text, no query error |
| PROM-E10 | Category rename to a name differing only by case/whitespace of another | Rejected as duplicate (trimmed, case-insensitive) |
| PROM-E11 | Prompt without a category | Shown under "All", category chip absent |
| PROM-E12 | Claude returns 0 questions | Skip clarify, generate directly |
| PROM-E13 | Claude returns non-JSON, empty output or non-zero exit | Error state with Retry; stderr never shown raw if it contains the token |
| PROM-E14 | --resume with an expired/unknown claude_session_id | Error with option "Start new session with the saved conversation as context" |
| PROM-E15 | Second bridge request while one runs for the same session | 409; UI disables submit while loading |
| PROM-E16 | Generated file path with `..`, absolute path or duplicate path | Rejected by schema; never written outside the zip root |
| PROM-E17 | Save generated result twice | Two prompts created only on explicit action; button disabled while saving |
| PROM-E18 | Bridge restart mid-session | Session loaded from generator_sessions (sessions persist per use); next call works or hits PROM-E14 |
| PROM-E19 | VITE_ADMIN_EMAIL or bridge token missing at startup | Clear startup error message naming the variable; no silent open access |
| PROM-E20 | Delete a category while it is the active filter | Filter resets to All |
| PROM-E21 | Export title yields an empty slug (e.g. "!!!") or >64 chars | Slug: NFKD, strip combining marks, đ/Đ → d, lowercase, runs outside [a-z0-9] → `-`, trim `-`, cut to 64, trim trailing `-`; empty → the kind (e.g. `skill.zip`, folder `skill/`). "Đánh giá" → `danh-gia` (A) |
| PROM-E22 | Session deleted in another tab, then Delete confirmed here | Treated as success: row removed, no error |

## As-is and impact
none (greenfield; MVP built, see tickets PROM-T1..T25 and the archived items under `.team/archive/`: prompt-store-core, -builder, -genui, -finish)

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Stack: React, TypeScript strict, Vite, Tailwind, shadcn/ui, React Router, TanStack Query, React Hook Form + Zod, Lucide, Supabase (Auth, Postgres, RLS), Node.js Hono bridge calling claude -p --output-format json --json-schema with --resume | C | user request |
| Local-only run, single admin, no role model; code split by feature (auth, prompts, categories, builder, generator), bridge in bridge/; variable parser and generator response schema are pure functions / Zod schemas; clarify limits 4 questions, 3 rounds | C | user request |
| kind ∈ prompt/set/skill/plugin/mcp; a prompt set is one row kind=set with its prompts in files jsonb (changes the schema in the request, by user choice) | C | user answer Q2, 2026-12-02 |
| Deleting a category moves its prompts to "Other"; "Other" cannot be deleted | C | user answer Q1, 2026-12-02 |
| App idempotently creates the 6 default categories at first login when the user has none | C | user answer Q3, 2026-12-02 |
| "Other" also cannot be renamed, so it stays identifiable as the fallback (other categories incl. defaults can be renamed/deleted) | A | inferred from Q1 |
| Bearer token is injected by the Vite proxy as a header (not a VITE_ var); fflate is the zip library; zip layout: skill under `<name>/`, plugin/mcp/set at zip root | C | user decisions, 2026-12-02 |
| Editor export: skill, plugin, mcp and set (flat at root); kind=prompt has none; saved row only (disabled when dirty); no export on cards; stored rows keep no `name`, so name = kebab slug of title | A | inferred |
| History at `/generator/history` (static route beats `:sessionId`), newest 100 sessions, no pagination or search; statuses clarifying/generating/ready/error/canceled per ARCHITECTURE | A | inferred |
| Session delete is allowed (confirm dialog); saved prompts are independent and kept; resuming a stale "generating" session shows Retry | A | inferred, recommended by BA |
| `.env` (git-ignored) is the single env file: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, bridge vars, LIVE_TEST_USER_{A,B}_{EMAIL,PASSWORD} (values not read); `.env.live-test.local` and `.env.local` are no longer used | C | user, 2026-12-02 |
| Unfilled variables warn but do not block copy/save; limits: title ≤200, description ≤500, content ≤100,000, category name ≤40, idea ≤4000 | A | inferred |
| Claude CLI uses the user's existing local login; no API key handled by the app | A | inferred |

## Open questions
none

## Decision log
- 2026-12-02 · Q1 prompts move to Other (Other protected); Q2 kind "set"; Q3 app seeds defaults at first login · user answers
- 2026-12-02 · Token via Vite proxy header, fflate, skill zip under `<name>/`, rest at root · user decisions
- 2026-12-02 · PROM-AC5: signed-in admin on `/login?next=` follows a validated same-origin `next`, else `/prompts` · same validation as post-login redirect
- 2026-12-02 · MVP gains Export .zip in editor (AC55–AC59) and Generator history (AC60–AC64) · user decision
- 2026-12-02 · Session delete with confirm; set export at root; export name from title slug; history at `/generator/history` · BA assumptions
- 2026-12-02 · PROM-AC25/E1: unfilled = value '' and no default; E21: slug via NFKD + đ→d · matches built `template.ts`, `layout.ts`
- 2026-12-02 · Env file `.env.local` renamed to `.env`, also holds live-test users · user: "change .env.local -> .env"