# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Breaking

- **Data wipe (migration `0002_library_catalog.sql`)**: truncates `prompts` and `generator_sessions` for ALL users (fresh start, no backup, not recoverable; `categories` are kept). Nothing applies it automatically: apply it by hand in the Supabase SQL editor (or `supabase db push`) only after an explicit decision to drop the data. Release order: stop the app, apply 0002, start the new build; the old build breaks on 0002 and the new build breaks without it. Steps and verification: `docs/runbook.md`.
- Prompts are now plain text plus a reference list: `prompts.kind` is fixed to `prompt` and `prompts.files` is dropped. The Generator produces prompts only (`generator_sessions.output_type` fixed to `prompt`).
- **Builder page removed**: `/prompts/:id/build` now shows the 404 page (no redirect), and the "Save as new prompt" dialog, the card menu item "Use template" and the editor's "Open in Builder" are gone. Use a template from its card instead (see Added). Prompts previously saved from the Builder stay ordinary prompts; the `prompts.source_template_id` column stays but nothing writes it.
- **Migration `0003_prompt_variables.sql`** (additive, no data change): adds `prompts.variables jsonb not null default '{}'`. Apply it by hand (Supabase SQL editor or `supabase db push`) BEFORE starting the new build: the new build selects the column, so without it every prompt list and read fails. The old build ignores the column, so applying early is safe. Rollback (drops every stored Hint and Example) is in the file header.

### Added

- Library page (`/library`, under Tools): **Sync** scans `~/.claude` through the bridge (read-only `GET /api/library/scan`: installed plugins with their commands, skills and MCP servers, `~/.claude/skills` including `synced`, and user/project MCP servers from `~/.claude.json`) and saves the metadata to the new `library_items` table through the `sync_library` RPC (one transaction). Items no longer found are marked missing and can be removed. No url, command, args, env or headers are ever returned or stored. Duplicates across sources collapse to the newest copy.
- `LIBRARY_EXTRA_PLUGIN_DIRS` (optional, `.env`): extra folders of Claude plugins to scan, such as the Claude desktop plugin folder. Absolute paths only; a missing folder is skipped and reported in the Sync summary, a relative path stops `npm run dev`.
- Library Sync also lists plugins synced from your claude.ai account (the ones the Claude desktop app uses), read automatically from `~/.claude/plugins/synced/*/manifest.json`; `LIBRARY_EXTRA_PLUGIN_DIRS` is no longer needed for them. Only the active generation folder is read, the marketplace comes from the manifest (spaces become `-`), and the detail view shows "Synced from claude.ai". An explicit `enabledPlugins` false hides a plugin; the blocklist and `skillOverrides` off still apply. A broken manifest never marks stored rows missing; entries beyond 500 per manifest are dropped (truncated).
- Prompt references: **Insert from Library** puts the reference text at the caret and adds a ref chip (stored in `prompts.refs`); prompt cards and Copy show how many referenced items are missing.
- Generator composes prompts from Library items: pick up to 10 items on the idea form, the result shows which were used or not used, and saving stores the used refs. Output is prompt-only.
- Quick use from the prompt list: clicking a card (or Enter/Space on it) copies a plain prompt at once; a template with variables opens a dialog with one field per variable and a live preview, then copies the filled text.
- Template config in the prompt editor (shown while "Use as template" is on): a variable list beside the content (40/60 split) with **Add variable** (inserts `{{name}}` at the caret), a **Default** per variable (stored in the content as `{{name|default}}`), and a **Hint** and **Example** per variable (up to 200 characters each, stored in `prompts.variables`). In the quick-use dialog the Hint shows under the field label and the Example shows as an `e.g.` placeholder while the field is empty; it is never copied.
- `supabase/migrations/0002_library_catalog.sql` with a documented manual rollback (restores the 0001 schema, never the wiped rows).
- `docs/runbook.md`: release steps for this version.
- `npm run admin:create`: creates the admin user in Supabase Auth through the Admin API (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`). Idempotent: an existing admin is left untouched, its password is not changed. Prints only variable names on bad config, never values.

### Removed

- `.zip` export of skills, plugins, MCP configs and sets, with the output kinds (`skill`, `plugin`, `mcp`, `set`), the multi-file editor, `FileTree`, `KindBadge` and the `fflate` dependency. Added dependency: `cmdk` (exact `1.1.1`, Library picker).

### Changed

- Visual refresh of every screen (spacing, type scale, one primary button; behaviour unchanged) with the Inter variable font (`@fontsource-variable/inter`), then a liquid-glass theme in light and dark: tinted background, translucent surfaces with an edge highlight, blur only on the main panel, login card and overlays, opaque fallback without `backdrop-filter` or with reduced transparency. Text contrast stays at WCAG AA.
- Library Sync lists only what Claude has in use: installed plugins enabled at user scope or in their own project's `.claude/settings.json` (blocklisted ones excluded), skills set `off` in `skillOverrides` excluded, MCP servers excluded only when disabled in every project that runs them, a plugin's MCP follows the plugin, extra-dir plugins kept. Disabled items show "Not found on last sync" and return when re-enabled; unreadable settings never hide anything.
- **Breaking (.env)**: `VITE_ADMIN_EMAIL` is renamed to `ADMIN_EMAIL` and no longer reaches the browser. Vite injects only its SHA-256 (`VITE_ADMIN_EMAIL_SHA256`); the SPA hashes the signed-in email and compares. The gate still fails closed, and a missing or malformed `ADMIN_EMAIL` shows the config-error screen naming `ADMIN_EMAIL`. Rename the line in your `.env` and restart `npm run dev`.
- **Breaking (.env)**: `vite.config.ts` (and `npm run dev` before it) now refuses to start while any `VITE_*` variable other than `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` is set, because Vite serves every `VITE_*` variable to the browser in dev. The error names only the variables. Remove old `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PASSWORD` lines from `.env`.
- **Breaking (.env)**: Supabase keys are renamed to the dashboard's current names: `VITE_SUPABASE_ANON_KEY` to `VITE_SUPABASE_PUBLISHABLE_KEY` (browser; value is the `sb_publishable_...` key, legacy `anon` still works) and `SUPABASE_SERVICE_ROLE_KEY` to `SUPABASE_SECRET_KEY` (server-only; `sb_secret_...`, legacy `service_role` still works). Rename both lines in your `.env`. The dev guard names the old `VITE_SUPABASE_ANON_KEY` and its replacement; `admin:create` says to rename `SUPABASE_SERVICE_ROLE_KEY` when only the old name is set.
- `admin:create`: a bare 422 (no error code) reported as "already exists" now also points to Dashboard > Authentication > Users.
- `VITE_ADMIN_PASSWORD` is replaced by `ADMIN_PASSWORD` (server-only, used by `admin:create`).

### Known issues

- I62 Scan route lacks single-flight
- I63 Truncated alert always says Too many items
- I64 Quadratic comment regex stalls frontmatter parse
- I65 NUL in scanned description fails whole Sync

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
