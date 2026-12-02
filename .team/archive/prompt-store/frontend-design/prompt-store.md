# prompt-store — frontend design

Follows: `frontend-design/DESIGN.md`

> **Budget:** ≤ 150 lines per item. Requirements: `.team/requirements/prompt-store.md` (PROM-AC*, PROM-E*); decisions PROM-D* below. **Status:** every screen built (M1–M5, PROM-T1..T25 done, QA PASS).

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin (only user) | Find a prompt (search / category / Favorites) and copy it; create, edit, star, mark as template | daily |
| Admin | Fill a template in the Builder, copy or save the result | daily |
| Admin | Generate a prompt / set / skill / plugin / MCP config, refine, save or export; reopen or delete past sessions | weekly |
| Admin | Export a stored set / skill / plugin / MCP config as .zip; manage categories | rare |

## Flows
- FL1 Sign in (AC1–AC7): protected URL → `/login?next=<path>` → email + password → admin check → `next` or `/prompts`; first login seeds default categories silently (AC19).
- FL1 errors: inline Alert, email kept, password cleared. Non-admin: signed out, Alert "This account is not allowed" (AC4). Session expired: toast + `/login?next=` (AC7).
- FL2 Find and copy (AC14–AC18): sidebar filter → search (300 ms debounce) → card Copy → toast "Copied". URL holds `?category=<id>` or `?view=favorites` plus `&q=`; reload restores. No match → Clear search.
- FL2 rules (D1, D2, D20): `view=favorites` beats `category` (dropped, URL replaced); `q` trimmed, blank = no `q`, written after debounce (replace). Star re-sorts at once, focus stays on its star; unstar in Favorites removes the card, focus → next card or H1.
- FL3 Create/edit (AC9–AC12): "New prompt" (category = active category filter; from All/Favorites → "No category", not starred) → form + live preview → Save (`Ctrl+S`) → toast, URL becomes `/prompts/:id` (PROM-D3).
- FL3 cancel/error: Back link restores the last list URL; dirty → discard dialog. Error: toast, input kept (PROM-E7). Retry: Save again.
- FL4 Delete prompt (AC12, AC13): card menu or editor Delete → AlertDialog → toast "Prompt deleted" → list, focus on H1. Cancel: nothing changes. Error: dialog closes, error toast, prompt stays (PROM-D19).
- FL5 Categories (AC20–AC22a, PROM-E10, PROM-E20): sidebar "+" → Dialog name → Create. Item menu → Rename (Dialog) / Delete (AlertDialog with move count) → prompts move to Other; active filter resets to All. "Other" has no menu.
- FL6 Build from template (AC23–AC28): card "Use template" or editor "Open in Builder" → `/prompts/:id/build` → fill fields → preview live → Copy, or "Save as new prompt" Dialog → toast with "Open".
- FL7 Generate (AC29–AC39, PROM-E12–E17): `/generator` idea + output type → Analyze → `/generator/:sessionId` clarify round 1..3 (Continue / Generate now) → generating → result (tree + editor + preview + refine chat) → Save to store (Dialog) and/or Export .zip.
- FL7 cancel/error (AC40, AC45, PROM-E14, E18): Cancel during any bridge call → previous step, session kept. Error: Alert with Retry (or "Start new session" for E14). Reload: session restored from generator_sessions.
- FL8 Health (AC46, PROM-D7, D14): on app load, window focus and every 30 s → HealthBadge (6 states); not `ok` → Generator disabled with reason; `forbidden` → user opens the URL Vite prints.
- FL9 Export (AC55–AC59, E21, D6, D13): saved set/skill/plugin/mcp → [Export .zip] → `<slug>.zip` (kebab title, ≤64 chars, empty → kind; skill under `<slug>/`, others at root), toast. Dirty → disabled, "Save changes first". Error: toast, no download; retry: fix, save, click.
- FL10 Generator history (AC60–AC64, PROM-E22, PROM-D12): sidebar "Generator history" or "History" link on `/generator` → `/generator/history` → row link → `/generator/:sessionId` at its status step (PROM-D5, AC61). Delete: row menu → AlertDialog → toast, row removed.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| S-Login | `/login` | Sign in | AC1–AC5, AC7, PROM-E19 |
| S-Shell (sidebar, header, health, theme, sign out) | all protected routes | — (navigation) | AC6, AC18–AC22a, AC46, AC47, AC49, AC50, AC60 (entry) |
| S-List (cards) | `/prompts` (+ `?category=`, `?view=favorites`, `?q=`) | New prompt | AC9, AC12–AC18, AC38 (kind badge), AC48, PROM-E9, E11, E20 |
| S-Editor (split form / preview) | `/prompts/new`, `/prompts/:id` | Save prompt | AC9–AC14, AC38a, AC48, AC50, AC55–AC59, PROM-E5, E7, E8, E16, E21 |
| S-Builder (split variables / preview) | `/prompts/:id/build` | Copy | AC23–AC28, AC48, AC50, PROM-E1–E4 |
| S-Gen-Idea | `/generator` | Analyze idea | AC29, AC30, AC46, AC48, AC60 (entry) |
| S-Gen-Clarify | `/generator/:sessionId` (step clarify; also not-found) | Continue | AC31–AC35, AC40, AC45, AC61, AC64, PROM-E12–E15, E18 |
| S-Gen-Result (tree + editor / preview + refine) | `/generator/:sessionId` (step result) | Save to store | AC36–AC40, AC45, AC50, AC61, PROM-E16, E17 |
| S-Gen-History (session table) | `/generator/history` | New generator session | AC60–AC63, AC48, AC50, PROM-E22 |
| S-404 | `*` | Go to prompts | AC5 |
| Dialogs: category create/rename, delete confirms (prompt, category, session), discard, save-as-new, save-to-store | overlays | per dialog | AC12, AC20–AC22, AC27, AC38, AC63, BR-10 |
| No screen (non-UI, owned by backend/devops/qa) | — | — | AC8, AC41–AC44, AC51–AC54 |

## State matrix
One row per state (template columns turned into rows to keep lines short). No permission: n/a inside the app (single admin; RLS-hidden rows behave as not found); the only permission state is S-Login non-admin.

| Screen | State | Shows |
|---|---|---|
| S-Login | Empty / Loading | Form, email focused, theme menu top-right; submitting: button "Signing in…" disabled, fields read-only |
| S-Login | Success | Redirect to a valid same-origin `next` (single leading `/`, not `//` or `/\`), else `/prompts`; signed-in admin opening `/login` or `/login?next=…` → same rule at once, no form (AC2, AC5) |
| S-Login | Validation / System error | Under fields: "Enter your email" / "Enter a valid email" / "Enter your password", no request; Alert "Invalid email or password" (AC3); network: "Can't reach Supabase. Check your connection and try again." |
| S-Login | Config error / No permission | Full page "Configuration error: <VAR> is not set in .env. Copy .env.example to .env, set it, restart `npm run dev`.", no form (E19); non-admin: Alert "This account is not allowed", no data request (AC4) |
| S-Shell categories | Loading / Seed failed | 6 skeleton rows; seed fails → Alert "Couldn't set up categories" + [Retry] (re-calls the seed), "+" disabled with that Alert as its reason; no empty state with [Add category] (PROM-D16) |
| S-Shell categories | Success | All prompts, Favorites, categories A–Z (`localeCompare`, base sensitivity), "Other" last (PROM-D21), Generator, Generator history; active item `aria-current="page"` |
| S-Shell categories | Validation / System error | Dialog: "Name is required" / "Use 40 characters or fewer" / "Category already exists" (E10); same trimmed name → closes, no request; case-only change saves (D21); "Couldn't load categories" + [Retry]; mutation fails → error toast, dialog open |
| S-Shell health | `loading` / `ok` | First fetch only: `--muted-foreground` dot + "Checking…"; `ok`: `--success` dot + "Bridge OK", popover "Claude CLI <version>" + [Check again]; refetches keep the last state (no flicker) |
| S-Shell health | `claude_missing` / `unreachable` | `--warning` Lucide `TriangleAlert` + "Claude CLI missing"; `--destructive` `CircleX` + "Bridge unreachable"; popover = Health reason (Copy) + [Check again] (AC46) |
| S-Shell health | `unauthorized` / `forbidden` | 401: `--destructive` `KeyRound` + "Bridge rejected the token", popover reason + [Check again]; 403: `--destructive` `ShieldX` + "Wrong address", popover reason + "This page: <origin>", no [Check again] (retry can't fix it) |
| S-List | Empty (filtered) | Favorites: "No favorites yet" / "Star a prompt to pin it here."; category: "No prompts in <name>" [New prompt]; search: "No prompts match "<q>"" [Clear search] |
| S-List | Empty / Loading / Success | "No prompts yet" / "Create one or generate it from an idea." [New prompt] [Open Generator]; 6 skeleton cards, header and search usable; cards starred first then updated_at desc; count "12 prompts" (live region) |
| S-List | System error / Not found | "Couldn't load prompts" + [Retry]; star fails → star reverts + toast "Couldn't update favorite" (AC15); unknown category id in URL → "This category doesn't exist" [Show all prompts] |
| S-Editor | Empty / Loading / Success | New: empty form, Title focused, preview "Preview appears as you type"; loading: skeleton; saved: toast "Prompt created" / "Prompt saved", stays on `/prompts/:id`, not dirty |
| S-Editor files | Multi-file kinds | Existing files' contents editable (no add, remove, rename), no Content field, preview = selected file; on save `content` is recomputed by ARCHITECTURE § Save result main-file rule (D17) |
| S-Editor files | Validation / Copy | Main file empty → "<path> can't be empty"; >100,000 → "<path>: use 100,000 characters or fewer"; Copy copies the saved `content`, disabled + "Save changes first" while dirty (D18) |
| S-Editor | Validation | "Title is required", "Use 200 characters or fewer", "Use 500 characters or fewer", "Content is required", "Use 100,000 characters or fewer" (E5); focus first invalid field; kind prompt Copy copies Content as shown |
| S-Editor | System error / Not found | Save fails → toast "Couldn't save. Your changes are kept." (E7); load fails → Alert + [Retry]; unknown id → "Prompt not found" [Back to prompts] |
| S-Editor export | Hidden / Disabled / Loading / Success | Kind prompt: no button (AC57); dirty: disabled + visible hint "Save changes first" (AC58); running: "Exporting…" `aria-busy`; done: download + toast "Exported <slug>.zip" (AC55–AC57) |
| S-Editor export | Error | Error toast "Cannot export: <reason>", no download (AC59): "<path> is not a safe path" / "<path> is not valid JSON" / "SKILL.md is missing"; button re-enabled |
| S-Builder | Empty | No variables: "No variables found" / "Add {{name}} to the content to create fields." [Edit template]; preview = content (AC28) |
| S-Builder | Success / Warning | Live preview; Copy → rendered text, toast "Copied" (AC26); Save as new → toast "Prompt created" [Open] (AC27); Alert "1 variable not filled: name" / "2 variables not filled: a, b", placeholders highlighted, Copy and Save allowed (AC25) |
| S-Builder | Loading / System error / Not a template | Skeleton fields + preview; load fails → Alert + [Retry]; save fails → error toast, dialog stays open; "This prompt isn't a template" [Mark as template] [Edit prompt]; not found → as editor |
| S-Gen-Idea | Empty / Loading / Success | Idea textarea focused, no type selected; "Analyzing…" → BridgeProgress "Analyzing your idea…" + elapsed s + [Cancel]; session created → clarify, 0 questions → generating (E12) |
| S-Gen-Idea | Validation | "Describe your idea", "Use 4,000 characters or fewer", "Choose an output type"; no bridge call (AC30) |
| S-Gen-Idea | System error / Bridge not OK | Alert with mapped message (see Copy) + [Retry], idea and type kept; not `ok`: [Analyze idea] disabled + Alert = Health label + reason (warning for `claude_missing`, else destructive); `loading`: hint "Checking the bridge…" (PROM-D7) |
| S-Gen-Clarify | Loading / Success | "Thinking about your answers…" or "Generating files…" + elapsed + [Cancel], submit disabled (E15); then "Round n of 3", Summary, Assumptions, ≤4 questions, recommended chip preselected (AC31) |
| S-Gen-Clarify | System error / Cancelled | Schema: "Unexpected response from Claude." [Retry] (AC35); timeout [Retry] (AC45); expired session [Start new session] (E14); cancel → back to the step before the call, answers kept, session intact (AC40) |
| S-Gen-Session | Not found / Stale | Unknown or deleted id → "Session not found" / "It may have been deleted." [Go to history], no bridge call (AC64); error/canceled/stale generating → last step + Alert + [Retry] (AC61) |
| S-Gen-Result | Success / Validation | Tree, first main file selected; refine turn appended; toasts "Saved to store" [Open], "Exported <name>.zip"; save dialog: "Title is required", "Use 200 characters or fewer" |
| S-Gen-Result | Loading / System error | Refine: "Applying your changes…" + [Cancel], editor read-only meanwhile; refine fails → Alert in chat panel + [Retry], files unchanged; save/export fails → error toast, button re-enabled |
| S-Gen-History | Loading / Success | 6 skeleton rows; then latest 100 rows, updated_at desc, count "8 sessions" (live region) (AC60); delete → toast "Session deleted", focus to next row's link or H1 (AC63); already gone elsewhere → same success (E22) |
| S-Gen-History | Empty / System error | "No sessions yet" / "Sessions appear here after you analyze an idea." [New generator session]; load fails → "Couldn't load sessions" + [Retry] (AC62); delete fails → error toast "Couldn't delete session. Try again.", row stays (AC63) |
| S-404 | Only state | "Page not found" / "This page doesn't exist." [Go to prompts] |

## Layout
- Laptop (1024–1279) and desktop (1280–1920) differ only where noted; no mobile layout (out of scope). S-Login: centered card 400 px, no sidebar.
- S-Shell: sidebar 256 px (48 px rail via `Ctrl+B`); groups Library (All prompts, Favorites) · Categories (header "+" icon button "Add category") · Tools (Generator, Generator history); footer HealthBadge, ThemeToggle, email + [Sign out].
- S-List: header H1 = filter name, search (`/`), [New prompt]; card grid 2 columns at laptop, 3–5 at desktop.
- S-Editor header: Back link, H1 "New prompt" / "Edit prompt", [Copy] [Export .zip] (saved set/skill/plugin/mcp, PROM-D6) [Delete] (edit only), [Save prompt]; "Save changes first" hint shown under the header actions.
- S-Editor left: Title, Description, Category select (incl. "No category", E11), Kind badge (read-only), "Use as template" switch (kind prompt only), Content (mono, ≥16 rows); multi-file kinds: FileTree + file editor in place of Content (PROM-D9, D17).
- S-Editor right: preview; when template: detected variable chips + [Open in Builder] (disabled with visible "Save first" while dirty).
- S-Builder: header Back, H1 = title + "Template" badge, [Save as new prompt] [Copy]. Left: one auto-grow Textarea per variable, label = name, hint "Default: formal", [Reset to defaults]. Right: warning Alert + preview.
- S-Gen-Idea: header link "History" (to `/generator/history`, AC60); centered column 720 px: idea textarea with counter; output type RadioGroup of 5 cards (Single prompt, Prompt set, Claude Code skill, Plugin, MCP config) with one-line descriptions; [Analyze idea].
- S-Gen-Clarify: centered column 720 px: round counter, Summary, Assumptions, questions; footer [Generate now] (secondary) + [Continue] (primary; label "Generate" in round 3, AC33).
- S-Gen-Result: toolbar H1 = result name + Kind badge, [New idea] [Export .zip] (set/skill/plugin/mcp, AC39) [Save to store]; left = FileTree (laptop: above editor, max 160 px; desktop: 200 px column) + file editor + Refine chat docked at bottom (collapsible, 220 px); right = file preview.
- S-Gen-History: header H1 "Generator history", [New generator session]; full-width Table: Idea (link, first 100 chars + ellipsis, AC60) · Type (KindBadge) · Status (text Badge) · Updated (relative, `<time>` with absolute in `title`) · actions menu; widths fit 1024 without horizontal scroll.

## Components
- Reuse: `DESIGN.md` Components (Sidebar, Card, Table, Dialog, AlertDialog, Toaster, Skeleton, Alert, RadioGroup, ToggleGroup, Switch, Select, Form, EmptyState, ErrorState, CopyButton, FavoriteToggle, KindBadge, HealthBadge, ThemeToggle, MarkdownPreview, SplitPane).
- New: PromptCard — title link (to editor), 2-line description, 3-line mono excerpt, category Badge (absent when none, E11), Kind and Template badges, FavoriteToggle, CopyButton, menu (Edit, Use template, Delete). Buttons sit above the link's stretched hit area.
- New: CategoryNavItem — link + "More actions for <name>" menu (Rename, Delete); "Other" renders without menu (AC22a, PROM-D8).
- New: VariableForm + TemplatePreview — fields from the pure parser; preview marks unfilled `{{name}}` with `--warning` background + dashed underline.
- New: FileTree — `role="tree"`, folders expandable, arrow keys move, Enter selects; Result and multi-file Editor. BridgeProgress — status sentence, elapsed s, [Cancel]; focus to Cancel when shown, back to the trigger after.
- New: ClarifyQuestion — fieldset + legend + ToggleGroup chips (recommended preselected) + "Recommended" badge + optional text, sent together; Continue never blocked (D4). RefineChat — turn list (`role="log"`, polite) + Textarea + [Send] (`Ctrl+Enter`) + Cancel while running.
- New: ExportZipButton — one button for Result and Editor (same zip mapping as AC39); props: kind, name, files, exportable kinds, disabled reason; renders nothing when kind not in its list.
- New: SessionTable — `<table>` with `<caption>` (visually hidden) "Generator sessions"; Idea cell is the only link (no whole-row click); menu "More actions for session "<excerpt>"" → Open, Delete.

## Copy
| Place | Text |
|---|---|
| Login | Title "Sign in to Prompt Store"; labels "Email", "Password"; "Show password" toggle; button "Sign in" / "Signing in…" |
| Toasts | "Prompt created", "Prompt saved", "Prompt deleted", "Copied", "Category created", "Category renamed", "Category deleted. 3 prompts moved to Other.", "Saved to store", "Exported <name>.zip", "Cannot export: <reason>", "Session deleted", "Session expired. Sign in again.", "Signed out" |
| Delete prompt | Title "Delete "<title>"?"; body "This can't be undone." + for templates "Prompts created from it are kept." (AC13); "Cancel" / "Delete prompt"; fails → toast "Couldn't delete prompt. Try again." |
| Delete category | "Delete category "<name>"?"; "3 prompts will move to Other." / "1 prompt will move to Other." / "No prompts are in this category."; counting: "Counting prompts…"; fails: "Couldn't count prompts in this category." [Retry]; [Delete category] disabled until counted (D19) |
| Delete session | Title "Delete this session?"; body ""<excerpt>" and its generated files will be removed. Prompts you saved to the store are kept."; "Cancel" / "Delete session" |
| Discard · Category dialog | "Discard unsaved changes?" / "Your edits will be lost." / "Keep editing" / "Discard" · "New category" / "Rename category"; label "Name"; "Create" / "Rename" |
| Search · Save as new | Label (visually hidden) "Search prompts"; placeholder "Search title or content"; "Clear search" · "Save as new prompt"; label "Title" (default "<title> (copy)"); hint "Saved in <category>."; "Save prompt" |
| Card a11y labels | Star "Add "<title>" to favorites" / "Remove "<title>" from favorites" (`aria-pressed`); "Copy "<title>""; "More actions for "<title>"" |
| Editor | Switch "Use as template"; hint "Variables like {{name}} or {{tone\|formal}} become fields in the Builder."; "Export .zip" / "Exporting…"; hint "Save changes first" (AC58) |
| Generator | "Your idea"; hint "What should it do, for whom, and any constraints."; "Output type"; "Analyze idea"; "History"; "Round 2 of 3"; "Summary"; "Assumptions"; "Your own answer (optional)"; "Generate now"; "Continue" |
| Generator errors | Timeout "Claude took longer than 120 s and was stopped."; schema "Unexpected response from Claude."; non-JSON / exit ≠ 0 "Claude returned an error. Try again."; 409 "A request is already running for this session."; 401 / 403 / unreachable → that Health reason (403: no [Retry]) |
| Generator E14 · Result | "This Claude session has expired." + button "Start new session with the saved conversation as context" · "Save to store" dialog: Title (default result name), Category (default "Other"); "Export .zip"; refine placeholder "Describe what to change, e.g. shorter"; "Send" |
| History | Nav "Generator history"; H1 "Generator history"; columns "Idea", "Type", "Status", "Updated"; status "Clarifying", "Generating", "Ready", "Error", "Canceled" (from `status`); "New generator session"; empty "No sessions yet" |
| Health labels | "Checking…", "Bridge OK", "Claude CLI missing", "Bridge unreachable", "Bridge rejected the token", "Wrong address", "Check again"; live text "Bridge status: <label>" |
| Health reasons | missing "Install the Claude CLI (see README), then check again."; unreachable "Run `npm run dev`, then check again."; 401 "BRIDGE_TOKEN doesn't match. Fix .env, restart `npm run dev`."; 403 "The bridge doesn't accept this address. Open the URL Vite printed in the terminal."|

## Decision log
- 2026-12-02 · PROM-D1 filter state in URL query; Favorites and categories mutually exclusive, search combines with either · AC18 reload-safe, one selected nav item
- 2026-12-02 · PROM-D2 starring re-sorts at once, focus kept on the star (FL2) · AC15/AC16 without losing keyboard position
- 2026-12-02 · PROM-D3 Save keeps the user in the editor; Back restores the last list URL · supports `Ctrl+S` iterative editing
- 2026-12-02 · PROM-D4 clarify answer = chip + optional free text; Continue never blocked · BR-7, AC31/AC34
- 2026-12-02 · PROM-D5 one route per generator session, step derived from session status · reload/restart resume (PROM-E18)
- 2026-12-02 · PROM-D6 one ExportZipButton in Result and Editor (set, skill, plugin, mcp); editor exports the saved record only · user decision; AC39, AC57, AC58
- 2026-12-02 · PROM-D7 Generator actions disabled with visible reason while health not OK; polled on load, focus, every 30 s · AC46; avoids doomed calls
- 2026-12-02 · PROM-D8 "Other" has no menu (no rename, no delete), listed last · requirements Facts (Other unrenamable), AC22a
- 2026-12-02 · PROM-D9 multi-file kinds open in the editor with FileTree; template switch only for kind prompt · AC38a; templates are single-text
- 2026-12-02 · PROM-D10 lists render all rows, no pagination; history shows latest 100, no paging or search · single-user library; AC60
- 2026-12-02 · PROM-D11 result name (H1, zip name, default title) comes from the generator response schema · AC39 needs `<name>/SKILL.md`; schema owned by architect
- 2026-12-02 · PROM-D12 history on its own route `/generator/history`, sidebar and "History" entries, row-menu delete · one primary action per screen; user decision
- 2026-12-02 · PROM-D13 stored-prompt zip name = title slug (FL9); skill under `<slug>/`, others at root · stored rows have no `name`; user decision
- 2026-12-02 · PROM-D14 HealthBadge shows the six `toHealthState` states with icon + text; `forbidden` has no [Check again] · never color only; retry cannot change origin
- 2026-12-02 · PROM-D15 config copy names `.env` (not `.env.local`) and says copy `.env.example` to `.env` · user decision
- 2026-12-02 · PROM-D16 seed failure: Alert + [Retry], "+" disabled until seeded · a custom category first would block the seed (AC19, AC22)
- 2026-12-02 · PROM-D17 multi-file editor edits existing files' contents only; `content` recomputed from files on save · AC38a/AC58 need edits only
- 2026-12-02 · PROM-D18 multi-file Copy uses saved `content`, disabled while dirty · Copy never yields text Save would not store
- 2026-12-02 · PROM-D19 delete prompt fails → dialog closes, toast; category count fails → [Retry], Delete disabled · DESIGN "Error (action)"; AC22 needs the count
- 2026-12-02 · PROM-D20 New prompt from All/Favorites → "No category"; `view=favorites` beats `category`; `q` trimmed, written after debounce · D1 exclusivity, E11, AC17/AC18
- 2026-12-02 · PROM-D21 categories sort A–Z case/accent-insensitive, "Other" last; same-name rename sends nothing · matches E10 case-insensitive uniqueness
