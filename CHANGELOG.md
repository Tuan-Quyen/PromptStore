# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed (BLIB: bridge and Library)

- **The bridge no longer stalls on text with many consecutive `user_data_N` names** (I17): the data tag is picked in one pass; the tags chosen are the same.
- **Concurrent `GET /api/library/scan` requests share one running scan** (I62); nothing is cached after it settles.
- **Descriptions and argument hints also drop U+17B4, U+17B5, U+2065 and U+FFF0 to U+FFF8** (I83), which render as nothing. Ordinary Khmer text is unchanged.
- No schema change, no new migration.

### Breaking (UIMF)

- **Migration `0007_prompt_tags.sql`** (additive, no data change): adds `prompts.tags text[] not null default '{}'` with a check (`prompt_tags_valid`: at most 10 tags, each 1-32 chars, lowercase, no duplicates) and makes a tags-only update keep `updated_at`. Apply it BEFORE deploying this build: the build selects `tags`, so without the column every prompt list and read fails (42703). Builds before this one ignore the column, so applying early is safe. Apply through the Supabase connector's `apply_migration`, never `supabase db push` (see Database below). Rollback: `supabase/rollback/0007_prompt_tags.down.sql` (drops the column; every stored tag is lost). Already applied on the hosted project (version `20261210170005`, 2026-12-10, with the user's OK; live tests 24/24 on 2026-12-11).

### Changed (ICON: icons from the "Lucide icon motion" artifact)

- **Every icon renders through one `<Icon name="..." />`** (`src/components/Icon.tsx`) built from the artifact's Lucide v1.87 shapes (54 icons at ICON, 57 since VIVID). `lucide-react` is **removed** from `package.json`; size, colour and aria labels are unchanged.
- **Filled by default**; `variant="outline"` forces strokes. The favorite heart is outline when not pressed and filled when pressed.
- **Motion is off by default** (`play`): `hover` plays once when the icon, or the button, link or menu item around it, is hovered or focused; `once` plays once on mount or state change; `loop` repeats (only the loader). (Since VIVID, icon motion no longer follows `prefers-reduced-motion`.)
- Icons are decorative (`aria-hidden`) unless you pass `label`, which sets `role="img"` and `aria-label`.
- **New `npm run icons:gen`** regenerates `src/components/icons/data.ts` and `motion.css` from `scripts/icons/source.json` (do not edit them by hand). `npm run icons:gen -- --trim <dir>` rebuilds `source.json` from the artifact's `data.json`, `fill.json` and a `mapping.tsv`.
- Lucide (ISC) and Feather (MIT) notices: `src/components/icons/LICENSE`.
- No schema change, no new migration.

### Changed (VIVID: icon artifact v2, sparks and props)

- **Icons migrated to the artifact's new version: 57 icons** (was 54). `npm run icons:gen -- --trim` keeps `scenes` and `fx` from the current `source.json` and supports the new `burst` verb.
- **Vivid mode, only while an icon plays**: colour sparks (colours from `--icon-*` tokens, the glyph stays `currentColor`), small prop scenes for a few icons, a shine across filled icons, and a neon glow in dark mode. `play="none"` renders none of it. Loader sparks too.
- **`play="hover"` also fires from an ancestor with `data-icon-host`** (hover or focus-within), besides button, link and menu item. Cards, Library rows, history rows, tag/ref chips and category nav items now play on hover.
- **`play="once"` is the artifact's "On toggle"** (pop, sparks, shine; no verb animation) and fires when the value changes. The playing icon's inner frame inherits the root colour and size.
- **Icons ignore `prefers-reduced-motion`** (user decision, 2026-12-11; WCAG 2.3.3 was flagged). The rest of the UI keeps the global reduced-motion rule.
- **Checkboxes are drawn by icons** (`square`, `square-check`, `square-minus`) and pop once on change only, never on mount.
- Fixed: card and row hover, destructive menu icon colour, TagChip remove (x) size, collapsed sidebar footer layout, heart and sign-out hover.
- No schema change, no new migration.

### Changed (PAGE: paginated lists)

- **Prompt list and Library list load one page of 20** from Supabase (`range` plus exact count) instead of every row. A **pager** ("Page 1 of N", Previous / Next) sits below each list and is hidden when there is only one page.
- **Prompts**: the page is in the URL (`?page=`, omitted on page 1), so a page can be bookmarked. It resets to page 1 when you change the search, category, view or tags. A page past the end (bad URL, or a delete that empties the last page) moves to the last page that exists.
- **Tag filter is now server-side** (`contains` on `tags`, still AND): the page and the total always agree. Tag chip counts still cover the whole view, not only the current page.
- **Select all ticks only the cards on the current page** (prompts and Library), so **Delete selected** and **Add / Remove tags** act on at most 20 items.
- **Library**: one pager below the merged Commands and Skills list (commands first); the section headings show the totals, not the rows on the page. Search is debounced 300 ms and matches name or description (`.or()` with escaped, case-insensitive patterns); type and plugin filters are applied server-side.
- No schema change, no new migration.

### Added (UIMF: prompt tags and facets)

- **Tags per prompt**: free-form, lowercase, 1-32 characters, at most 10. Type in the **Tags** field of the prompt editor and of **Save to store** (Enter or `,` adds, paste `a, b, c` adds three, suggestions come from your existing tags). Update from a linked Generator session keeps and writes the tags.
- **Tag chips on the prompt list** with counts, like the Library: selecting several tags shows prompts that have all of them (AND). Click a tag on a card to add it to the filter.
- Filters are in the URL (`tag`, plus the existing `category`, `view`, `q`), so a filtered list can be bookmarked. **Clear filters** resets the tags. Category stays flat. (The derived facets Template, From Generator, Uses Library and Favorites chips, with their `kind`, `source`, `refs`, `fav` params, were removed again: see Changed (TAGU).)

### Added (PTAG: prompt tag assist)

- **Add tags / Remove tags** in the selection bar of the prompt list. Select prompts, then **Add tags** (type tags, a preview line shows how many prompts change) or **Remove tags** (tick from the tags on the selection, each with "3 of 5"). One toast reports the result.
- Prompts that already have the tags are left alone. A prompt that would go over 10 tags is skipped whole (none of the new tags are added) and stays selected so you can trim it. If some prompts fail, the dialog stays open for the failed ones and the rest are deselected.
- Tagging does not reorder the list and does not change `updated_at` (existing tags-only rule from `0007_prompt_tags.sql`).
- **Generator suggests up to 3 tags** per result: it reuses your existing tags when they fit, otherwise tags from the shared vocabulary (see Changed (TAGU)). On a new save they prefill the **Tags** field of **Save to store** (editable, with a hint). When updating a linked prompt, the field keeps the prompt's own tags and a "Suggested" line offers **Add suggested** (up to the 10-tag limit).
- No schema change: no new migration.

### Changed (TAGU: tags describe use)

- **Facet chips removed** from the prompt list: Template, From Generator, Uses Library and Favorites are gone. Only tag chips remain (with counts; several tags = the prompt has all of them, AND). The **Favorites** view in the nav stays.
- **URL keeps only `tag`** (plus `category`, `view`, `q`). Old `kind`, `source`, `refs` and `fav` params in a bookmark are ignored and dropped on the next filter change; the list still loads.
- **Tags now describe how a prompt is used**: one task plus up to two domains, from one shared vocabulary (`shared/tags.ts`).
  - Task: debug, fix, test, review, refactor, optimize, explain, brainstorm, design, docs, deploy, migrate, plan, research, write.
  - Domain: front-end, back-end, database, api, devops, security, mobile, ui-ux, data, ai, infra.
- **Generator picks from that vocabulary**, still at most 3 tags and still preferring your existing tags when they fit. Example (live): "sua loi giao dien nut bi lech tren mobile" gives `fix`, `front-end`, `mobile`.
- **Tag input suggests your own tags first, then the vocabulary.** Tags stay free-form: you can still type any tag (lowercase, 1-32 characters, at most 10).
- Existing prompts are not re-tagged. No schema change, no new migration.

### Changed (TAGV: vocabulary gains build and media)

- **New task tag `build`** (first in the task list): create something new. **New domain tag `media`** (last in the domain list): video, images, key art. The vocabulary is still `shared/tags.ts`; the Generator and the tag input pick them up from there.
- Existing prompts are not re-tagged. No schema change, no new migration.

### Changed (UIMF: look and motion)

- **New theme**: warm neutral surfaces with an ink-teal accent, light and dark. Tokens move to a warm neutral (hue 60) with an ink-teal accent (hue 215); the translucent glass surfaces and blur stay, now on one material and one elevation scale across cards, dialogs, popovers and menus.
- **Motion**: screen transitions and micro-interactions (buttons, chips, dialogs, toasts) from shared motion tokens. With `prefers-reduced-motion` every motion token is zero or none, so nothing animates.
- **Library chips** (type and plugin filters) use the same chip style as the prompt list. No change to what they filter.
- UI only: no change to other features or rules.

### Breaking

- **Data wipe (migration `0002_library_catalog.sql`)**: truncates `prompts` and `generator_sessions` for ALL users (fresh start, no backup, not recoverable; `categories` are kept). Nothing applies it automatically: apply it by hand in the Supabase SQL editor (or `supabase db push`) only after an explicit decision to drop the data. Release order: stop the app, apply 0002, start the new build; the old build breaks on 0002 and the new build breaks without it. Steps and verification: `docs/runbook.md`.
- Prompts are now plain text plus a reference list: `prompts.kind` is fixed to `prompt` and `prompts.files` is dropped. The Generator produces prompts only (`generator_sessions.output_type` fixed to `prompt`).
- **Builder page removed**: `/prompts/:id/build` now shows the 404 page (no redirect), and the "Save as new prompt" dialog, the card menu item "Use template" and the editor's "Open in Builder" are gone. Use a template from its card instead (see Added). Prompts previously saved from the Builder stay ordinary prompts; the `prompts.source_template_id` column stays but nothing writes it.
- **Migration `0003_prompt_variables.sql`** (additive, no data change): adds `prompts.variables jsonb not null default '{}'`. Apply it by hand (Supabase SQL editor or `supabase db push`) BEFORE starting the new build: the new build selects the column, so without it every prompt list and read fails. The old build ignores the column, so applying early is safe. Rollback (drops every stored Hint and Example) is in the file header.

### Changed (Library redefinition)

- **The Library is your own list, not a mirror of `~/.claude`.** Rows live in Supabase `library_items`; there is no Sync, no "Not found on last sync", no automatic delete and no "Last synced" text. **Add item** is one dialog (no form, no Edit): choose Plugin | Skill, then drop or pick files or a folder; name and description are read from frontmatter. Skill = `.md`; Plugin = a folder or a public GitHub repo URL (every plugin in the repo is listed, 2+ start unticked; only the child commands and skills are stored). A preview marks each row New / Update / Unchanged / Not added; dropping again updates the description on the same row (same id, so prompt refs keep working). Limits: 100 KB per file, 500 entries, depth 3; GitHub: unauthenticated, public repos only, 60 API requests/hour (2 per fetch, raw files not counted), 50 plugins / 300 files. Works on the hosted and the local build. Delete stays by row or multi-select. At most 500 items, checked in the browser. A plugin is only a field of an item: there are no plugin rows.
- **Import from Claude** (local build only; the hosted build has no such button): reads your Claude setup through the bridge (`GET /api/library/scan`, see Added (Library import and collapse)), you tick items and the app copies them once. Items already in the list are skipped, never updated; an import that does not fit under 500 is refused whole. Only names and descriptions come through.
- Prompt references resolve by type + plugin + name and show as missing when no item matches; a prompt is never rewritten.
- Hosted build: everything works except Import. Its CSP `connect-src` now also allows `https://api.github.com` and `https://raw.githubusercontent.com` (for Add item from GitHub); it takes effect on the next Vercel deploy.

### Added (Library list)

- Library list: type filter All / Commands / Skills, multi-select plugin chips with counts, and a plugin tag on each row.
- Import and Add item dialogs: green marks your own ticks; an icon marks items already in your list.

### Added (Library import and collapse)

- Library list and the Import / Add item dialogs: section headers (Commands, Skills) and plugin-group headers fold and unfold with a chevron. The state is not remembered across reloads or dialog opens. Folding changes no tick and no selection; hidden rows still count for select-all, Delete and Import.
- **Import from Claude** now lists plugins installed at any scope (user, local, project; commands and skills) beside `~/.claude/skills`, not only user scope. No MCP source is read (see Removed (Library MCP)).
- Each row shows its origin: "User", "Local: <folder>", "Project: <folder>". A long origin list shows as "+N more", the tooltip has the full list. Disabled plugins are marked "disabled" and can still be imported. Origins are shown in the dialog only, never stored.

### Removed (Library MCP)

- **The Library has no MCP item type** (ADR-0019, supersedes ADR-0018). No MCP in Add item, Import from Claude, the list, the type filter, the picker or the Generator catalog. Import no longer reads `~/.claude.json`, `.mcp.json`, `plugin.json` or claude.ai connectors, so it needs no MCP descriptions; Claude Code already knows its connected MCP servers, so a pasted prompt can use them. The Generator sends only commands and skills.
- Stored refs keep a legacy `mcp` value: old prompts and sessions still open, and their MCP chips show "missing" (the prompt text is not rewritten). Nothing creates a new `mcp` ref.
- Old `mcp` rows in `library_items` are hidden by the list and do not count toward the 500 cap. Deleting them is an optional manual SQL step: `docs/runbook.md` / `.team/docs/runbooks/prompt-store.md` section 1d. No migration: the `library_items.type` check and `library_refs_valid` still accept `mcp`.
- Browser and bridge must be the same build: after updating, restart `npm run dev`, or Import shows "Bridge unreachable".

### Removed (Library redefinition)

- Settings > Bridge no longer has extra plugin folders (no **Choose folder**, no **Add path**, no `POST /api/settings/pick-folder`); `GET`/`PUT /api/settings` carry only the Claude timeout (plus port and allowed origin on GET). An old `extraPluginDirs` key in `.data/bridge.json` is ignored and not written back. A bridge started before this change still has the old settings route: restart `npm run dev`.
- Plugin identity by name, `enabledPlugins`, blocklist and `skillOverrides` filtering, claude.ai synced plugins, project and local scope scanning. Never released (stories LFOLD and LPROJ were dropped, their code removed).

### Database (Library redefinition)

- No new migration. The new build works on the existing `library_items` table; the browser inserts rows with `marketplace = ''`.
- Migration `0004_library_sync_prune.sql` (function only) is applied on the hosted project (2026-12-09, Supabase connector `apply_migration`, remote version `20261209083527`) and is now unused. No operator steps remain (user decision 2026-12-09: items are dropped from the UI, no sync script): the 0004 rollback and the SQL delete of old rows are dropped; `supabase/rollback/0004_library_sync_prune.down.sql` is optional reference. Delete old rows on the Library page (Select all / Delete). Old Sync rows have `marketplace <> ''`, so delete an old item before re-adding it with Add item, else a duplicate row appears. Legacy `plugin` rows are hidden and cannot be deleted in the UI (harmless clutter; they do not count toward the 500 cap); see `.team/docs/runbooks/prompt-store.md` section 1c.
- Never `supabase db push` with this repo as it stands: the remote history uses timestamp versions that do not match local 0001..0004, so a push refuses or, after a wrong repair, re-runs 0002, which truncates prompts.
- Dead but harmless: function `sync_library`, columns `missing`, `last_seen_at`, `details` (a later cleanup).
- Not run yet: `npm run test:live` against the real PostgREST (the import, and the Add item merge upsert: same id on re-save, a forged `user_id` fails with 42501).

### Changed (Generator: three-call generate, GSPLIT)

- **Generate now runs three Claude calls in a row** instead of one (ADR-0020): P1 chooses the Library items, P2 writes the prompt body, P3 packages the result (name, summary, file, category). The HTTP contract, the result shape and the errors are unchanged; no new feature or rule. A generate turn takes about 15 s (was one call); the Claude timeout (Settings > Bridge) now applies to each call, and Cancel stops the chain.
- **Refine is unchanged**: still one call, same prompt.
- Only P1 resumes your Claude session, and only when your Library is sent. P2 and P3 start fresh sessions, so the body writer never sees the 500-item list. With an empty Library, P1 is skipped. Your clarify answers reach P2 through the saved history; a session created before the no-clarify change that never generated may lose them.
- Restart `npm run dev` after updating so the bridge runs the new chain.

### Changed (Generate with Claude)

- **No manual Library pick** (the 10-item picker is gone). Every analyze, generate and refine turn sends your whole Library (at most 500 command and skill items); Claude uses only the items that fit the idea, or none. The result lists only the items the prompt uses. Sessions created before this change are sent the whole Library too. No migration: `generator_sessions.library_items` stays (old sessions keep up to 10, new ones store `[]`).
- **Category suggestion**: generate and refine turns send your category names; Claude suggests one (never a new one). **Save to store** preselects it; you can change it, and a name that is not one of your categories falls back to Other.
- **Save to store saves a prompt with `{{variables}}` as a template** by default; the **Use as template** switch turns it off. A prompt without variables is saved as before. Prompts already in the store are not touched.
- **Fixed: 502 "Not logged in"** on macOS. The bridge's Claude child env now keeps `USER` and `LOGNAME` (the CLI needs them to find its Keychain login). Restart `npm run dev` after updating.

### Breaking (UI settings)

- **Admin gate is an account role.** Signing in is allowed only for a user with `app_metadata.role = "admin"`, set by `npm run admin:create` (also on an existing user, password untouched). There is no admin email or hash in the bundle, and `ADMIN_EMAIL` is no longer a build input (not needed on Vercel). An existing admin is refused at sign-in until the script has run once.
- **Bridge and connection config left `.env`.** Removed names: `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, `BRIDGE_CLAUDE_TIMEOUT_MS`, `LIBRARY_EXTRA_PLUGIN_DIRS` (now in `.data/bridge.json`) and `VITE_ADMIN_EMAIL_SHA256` (no longer produced). Leftover lines are ignored and `npm run dev` warns naming them. Vite no longer proxies `/api`: the browser calls the bridge directly.
- **Dev server moved to fixed port 4717** (was Vite's 5173) with `strictPort`; the bridge's default allowed origin follows. A `.data/bridge.json` holding exactly `http://localhost:5173` is rewritten to 4717 when the bridge starts.

### Added (UI settings)

- Prompts: select several cards and **Delete selected**, one confirmation.
- Prompt card click opens a detail dialog with **Copy** (templates with variables also get **Fill and copy**). Clicking a card no longer writes to the clipboard.
- Library: a delete button on each row and multi-select **Delete selected**, one confirmation, also on the hosted build.
- Sidebar-footer **Settings** with two items and a status each:
  - **Supabase**: view-only after sign-in; editable from the sign-in screen (**Settings** under the card). **Connect** validates the key (secret and `service_role` keys are rejected), probes the project, saves it in the browser and reloads. With nothing saved and no build defaults, a connect screen appears before sign-in. On Vercel the host must be the pinned project.
  - **Bridge** (local build only): **Connect** takes the address and token from `npm run bridge:token`, probes `/api/health` and saves the pairing in the browser. The Claude timeout is editable here and applies live.
- `npm run bridge:token`: prints the bridge address and token (creates `.data/bridge.json` on first use, mode 0600 where supported).
- `.data/bridge.json` (git-ignored): the bridge's port, token, allowed origin and Claude timeout. Port, token and allowed origin change only by editing the file and restarting.
- Optional `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` build defaults (both or neither); required on Vercel. A connection saved in the browser wins.

### Changed (UI settings)

- Favorites uses a heart icon (nav item and toggle).
- Nav and action icons are coloured per icon, in light and dark themes.
- Cards, rows and nav items show a hover ripple (off under `prefers-reduced-motion`).

### Upgrade notes (UI settings)

1. **New dev origin.** Open `http://localhost:4717`, not 5173. Browser storage is per origin, so pair the bridge again (`npm run bridge:token`, Settings > Bridge > Connect) and connect Supabase once more (or set the `VITE_SUPABASE_*` defaults). Add `http://localhost:4717` to Supabase Authentication > URL Configuration > Redirect URLs.
2. **Give the admin its role.** Put `VITE_SUPABASE_URL`, `ADMIN_EMAIL` (your existing admin), `ADMIN_PASSWORD` and `SUPABASE_SECRET_KEY` in `.env`, run `npm run admin:create` once, then sign in. The password is not changed; `ADMIN_PASSWORD` and `SUPABASE_SECRET_KEY` can be removed afterwards.
3. **Clean `.env`.** Delete the removed names above, and any `VITE_ADMIN_*` line (dev refuses to start while one is set). `.env` may be empty.
4. **Vercel.** Keep only the two `VITE_SUPABASE_*` variables; `ADMIN_EMAIL` is not needed. Run step 2 locally before the first hosted sign-in.
5. Another process serving on port 4717 stops `npm run dev` (strict port): free it. If the port is taken while Vite is down, that process shares the app's browser origin.

### Added

- Library page (`/library`, under Tools): your own list of Commands and Skills, kept in the new `library_items` table; see "Changed (Library redefinition)" above.
- Prompt references: **Insert from Library** puts the reference text at the caret and adds a ref chip (stored in `prompts.refs`); prompt cards and Copy show how many referenced items are missing.
- Generator composes prompts from your Library: Claude uses only items that fit, the result lists the items used, and saving stores those refs (see "Changed (Generate with Claude)"). Output is prompt-only.
- Quick use from the prompt list: a template with variables offers **Fill and copy** (from the card's detail dialog), which opens a dialog with one field per variable and a live preview, then copies the filled text. Clicking a card no longer copies (see UI settings below).
- Template config in the prompt editor (shown while "Use as template" is on): a variable list beside the content (40/60 split) with **Add variable** (inserts `{{name}}` at the caret), a **Default** per variable (stored in the content as `{{name|default}}`), and a **Hint** and **Example** per variable (up to 200 characters each, stored in `prompts.variables`). In the quick-use dialog the Hint shows under the field label and the Example shows as an `e.g.` placeholder while the field is empty; it is never copied.
- `supabase/migrations/0002_library_catalog.sql` with a documented manual rollback (restores the 0001 schema, never the wiped rows).
- `docs/runbook.md`: release steps for this version.
- `npm run admin:create`: creates the admin user in Supabase Auth through the Admin API (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`) and sets `app_metadata.role = "admin"`. Idempotent: an existing user only gets the role, its password is not changed. Prints only variable names on bad config, never values.

### Removed

- `.zip` export of skills, plugins, MCP configs and sets, with the output kinds (`skill`, `plugin`, `mcp`, `set`), the multi-file editor, `FileTree`, `KindBadge` and the `fflate` dependency. Added dependency: `cmdk` (exact `1.1.1`, Library picker).

### Changed

- Visual refresh of every screen (spacing, type scale, one primary button; behaviour unchanged) with the Inter variable font (`@fontsource-variable/inter`), then a liquid-glass theme in light and dark: tinted background, translucent surfaces with an edge highlight, blur only on the main panel, login card and overlays, opaque fallback without `backdrop-filter` or with reduced transparency. Text contrast stays at WCAG AA.
- `VITE_ADMIN_EMAIL` was renamed to `ADMIN_EMAIL` and no longer reaches the browser. Its SHA-256 build-time gate was then replaced by the account role (see UI settings below): `ADMIN_EMAIL` is now only an input of `npm run admin:create`.
- **Breaking (.env)**: `vite.config.ts` (and `npm run dev` before it) now refuses to start while any `VITE_*` variable other than `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` is set (the allowed pair stays valid as optional build defaults), because Vite serves every `VITE_*` variable to the browser in dev. The error names only the variables. Remove old `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PASSWORD` lines from `.env`.
- **Breaking (.env)**: Supabase keys are renamed to the dashboard's current names: `VITE_SUPABASE_ANON_KEY` to `VITE_SUPABASE_PUBLISHABLE_KEY` (browser; value is the `sb_publishable_...` key, legacy `anon` still works) and `SUPABASE_SERVICE_ROLE_KEY` to `SUPABASE_SECRET_KEY` (server-only; `sb_secret_...`, legacy `service_role` still works). Rename both lines in your `.env`. The dev guard names the old `VITE_SUPABASE_ANON_KEY` and its replacement; `admin:create` says to rename `SUPABASE_SERVICE_ROLE_KEY` when only the old name is set.
- `admin:create`: a bare 422 (no error code) reported as "already exists" now also points to Dashboard > Authentication > Users.
- `VITE_ADMIN_PASSWORD` is replaced by `ADMIN_PASSWORD` (server-only, used by `admin:create`).

### Known issues

- I63 Truncated alert always says Too many items
- I64 Quadratic comment regex stalls frontmatter parse
- I65 NUL in scanned description fails whole Sync (found on the old Sync; `TODO(verify)`: not re-checked on the Import reader)

### Not verified

- I66 Migration 0002 up-down-up and `rls.live` tests (AC5, 6, 26-28) not run
- I67 Live Generator turn with Library items on real Claude
- I68 Scan on a real `~/.claude` and Claude desktop folders
- I69 Library list load-fail and bridge-down live checks

## [0.1.0] - 2026-12-02

First release. Local-only app for one admin: Vite front end, a local Hono bridge, Supabase (Auth + Postgres + RLS).

### Added

- Prompt library: create, edit, delete (with confirm dialog), categories (defaults seeded by the app; deleting a category moves its prompts to "Other"), search, favorites (starred first, then newest updated) and copy.
- Templates: prompts with `{{param}}` and `{{param|default}}` variables.
- Prompt Builder: form generated from a template, live preview, warning for unfilled variables, save of the rendered prompt with a link to its source template.
- Prompt Generator: turns an idea into a prompt, set, skill, plugin or MCP config through the local Claude Code bridge, with up to 3 clarify rounds (up to 4 questions each), refine chat, save to the library, and a history page to list, resume and delete sessions.
- `.zip` export of a stored skill, plugin, MCP config or set, from the Generator and from the editor.
- Single-admin auth: only the email in `VITE_ADMIN_EMAIL` may use the app, no sign-up; every table is protected by Supabase RLS (`user_id = auth.uid()`) on all 3 tables.
- Local bridge bound to `127.0.0.1`, guarded by a bearer token plus Host and Origin checks; Claude runs without file-write or Bash tools, with a timeout and cancel.
- Supabase migration `supabase/migrations/0001_init.sql` with a documented manual rollback.
- CI workflow (`.github/workflows/ci.yml`: typecheck, lint, tests) and Node 24 pin (`.nvmrc`).

### Known issues

Open bugs, as listed in `.team/ISSUES.md`:

- I6 Template delete bumps derived prompts updated_at
- I7 Category name stored untrimmed
- I10 No explicit table grants to authenticated
- I11 Plain insert before RPC suppresses Other
- I13 Typed asterisk in search also matches any char
- I16 Search query can span title/content boundary
- I17 Quadratic pickTag blocks bridge event loop
- I18 History message payload and at unbounded
- I19 zipEntries trusts unvalidated export name
- I20 Template regex quadratic on unclosed "{{a|"
- I21 checkFiles throws on non-string file value
- I27 Edited files skip size cap before save/refine
- I28 Preview drops value of __proto__ variable
- I29 Multi-file template copy saves empty files
- I30 Preview differs from Copy for U+E000, {{ a }}
- I31 Save dialog does not return focus to opener
- I32 Cancel during assistant write leaves orphan pair
- I33 Interrupted alert flashes before autostart
- I34 BridgeProgress does not focus Cancel button
- I43 Export disabled on any dirty field
- I45 __proto__ path dropped from zip
- I46 .env.example BRIDGE_TOKEN example looks real

### Not verified

Live checks that were accepted as not run for this release:

- I1 Run RLS live test and apply migration
- I2 Check real login, reload, expiry with Supabase
- I14 Run M2 live DB checks (AC13, AC16, AC19, AC22)
- I15 Check AC49 focus ring, AC50 no h-scroll live
- I22 Live check: claude.exe tree kill, 50-file, schema
- I25 Live generator and builder save walkthrough, real Supabase
- I26 Check dark theme, Tab order, 1024px, screen reader
- I47 Run npm run dev check (AC51)
