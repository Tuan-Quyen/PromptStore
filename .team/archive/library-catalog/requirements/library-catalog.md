# library-catalog — requirements

Status: confirmed

> **Budget:** ≤ 150 lines per item. ACs with concrete values; answered questions become ACs or facts and leave **Open questions**. Change → rewrite the section.
> Supersedes the earlier draft (round 1): Prompt Store no longer generates skills/plugins/MCP; it uses the ones the admin already has. `[A]` = assumption.

## Goal
The admin already uses plugins, skills and MCP servers outside Prompt Store (e.g. plugin `technical-team`). A Library synced from the local Claude Code install lets prompts, and the Generator, name those packaged workflows instead of restating them. Result: shorter prompts that tell Claude Code which process to run.

## Out of scope
- Generating, editing, installing or running skills/plugins/MCP servers; Generator output of kinds skill/plugin/mcp/set; `.zip` export.
- Editing Library items by hand (they mirror disk); user-level `~/.claude/commands`; project `.claude/` folders; checking a plugin is enabled.
- Pull/push of prompts via Drive/GitHub (PRODUCT backlog 1); inbox drafting using the Library.
- Rewriting prompt text when an item is renamed or removed.
- Migrating, backing up or keeping any existing prompt, set, skill/plugin/mcp row or Generator session (fresh start).

## User stories
- S1 — As the admin, I want a Sync action that reads my local Claude Code install so that the Library lists my plugins (commands, skills), skills and MCP connectors without typing.
- S2 — As the admin, I want to browse and search the Library so that I know what packaged workflows exist.
- S3 — As the admin, I want to insert a reference (naming the plugin) into a prompt so that it stays short.
- S4 — As the admin, I want the Generator to compose one prompt from my idea and the Library items I select so that it runs those workflows instead of describing them.
- S5 — As the admin, I want to see which Library items a prompt uses and be warned when one is gone.
- S6 — As the admin, I want Copy and the Builder to output the references unchanged.
- S7 — As the admin, I want the new release to start from a clean, stable schema and data set so that no retired kind or old data lingers.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LIB-AC1 | S1 | `~/.claude/plugins/installed_plugins.json` has `technical-team@mk` with an `installPath` holding `.claude-plugin/plugin.json` `{"name":"technical-team"}`, `commands/feature.md` (frontmatter description "Run a feature"), `skills/review/SKILL.md` | Click Sync | Plugins lists `technical-team` with command `feature` (`/technical-team:feature`) and skill `review`, each with its description; "Last synced <time>" shown |
| LIB-AC2 | S1 | `~/.claude/skills/sql-review/SKILL.md` and `~/.claude/skills/synced/team/pdf/SKILL.md` (depth ≤ 4 under `skills/synced/`), frontmatter `name: sql-review` / `name: pdf`, `description: Review SQL` / `Read PDFs` | Sync | Skills lists `sql-review` and `pdf` with those descriptions |
| LIB-AC3 | S1 | `~/.claude.json` top-level `mcpServers` = `github` `{type:"http",url:"https://x?key=abc"}` and `sentry` `{command:"npx",args:["--token","t9"],env:{K:"v7"}}`; `projects."D:/code/app".mcpServers` = `db` `{command:"npx",env:{P:"w5"}}` | Sync | Connectors lists `github` (http), `sentry` (stdio) and `db` (stdio, "Project: D:/code/app"); neither the bridge response nor any stored row contains `abc`, `t9`, `v7`, `w5`, a url, command, args, env or headers |
| LIB-AC4 | S1 | A synced plugin's folder has `.mcp.json` with server `db` | Sync | Connector `db` listed "from plugin technical-team", same no-secret rule as AC3 |
| LIB-AC5 | S1 | 5 items stored, disk unchanged | Sync again | Still 5 rows (no duplicates); descriptions refreshed; item identity = type + marketplace + plugin + name |
| LIB-AC6 | S1 | Item stored; its source was read successfully in this scan and the item is no longer there | Sync | Item kept, marked "Not found on last sync"; counts unchanged except that badge. An item whose source was skipped or unreadable in this scan is never marked (LIB-E22) |
| LIB-AC7 | S1 | One plugin folder unreadable, 12 others fine | Sync | 12 synced; summary "Synced 12, skipped 1: <name> (<reason>)" |
| LIB-AC8 | S1 | Bridge down, or `~/.claude` absent | Sync | "Bridge unreachable" / "Claude Code folder not found"; Library unchanged |
| LIB-AC9 | S1 | Bridge running | Call the scan route with wrong Host, or no token | 403 `forbidden_host` / 401 `unauthorized` (guard chain); route takes no path input, only reads, spawns no Claude |
| LIB-AC10 | S2 | 2 skills, 1 plugin, 1 connector stored | Open `/library` | Sections Skills (2), Plugins (1), Connectors (1); search "rev" keeps items/children whose name or description contains "rev", case-insensitive |
| LIB-AC11 | S2 | No items stored | Open `/library` | Empty state "Nothing synced yet" with a Sync button |
| LIB-AC12 | S2 | A plugin installed with scope project, `projectPath` `D:\code\AI\VideoAIMaker` | Open its entry | Read-only detail shows version, commands, skills and "Project: D:\code\AI\VideoAIMaker" `[A]` |
| LIB-AC13 | S3 | Editor (kind prompt), cursor mid-text, content < 100,000 | "Insert from Library" → plugin command `technical-team:feature` | `/technical-team:feature` inserted at the cursor |
| LIB-AC14 | S3 | Same | Pick plugin skill `review` of `technical-team` | `Use the "review" skill from the "technical-team" plugin.` inserted `[A]` |
| LIB-AC15 | S3 | Same | Pick skill `sql-review` / connector `github` | `Use the "sql-review" skill.` / `Use the "github" MCP server.` inserted `[A]` |
| LIB-AC16 | S5 | Two items inserted, then Save | Reopen the prompt | Stored ref list `[{type, plugin, name}…]` shown as chips; saving keeps text and refs together |
| LIB-AC17 | S5 | Library list loaded; prompt refs item X, now "Not found on last sync" or removed | Open list / editor | Card badge "1 missing"; chip warning; Copy still copies full text and toasts "Copied. 1 referenced item is missing" |
| LIB-AC18 | S5 | Chip removed in the editor | Save | Ref list loses it; content text unchanged |
| LIB-AC19 | S6 | Template `Run /technical-team:feature for {{task}}`, task = "login" | Builder Copy | `Run /technical-team:feature for login`; only `task` is a variable; Copy of any prompt = stored content exactly |
| LIB-AC20 | S6 | Template with refs | Builder "Save as new prompt" | New prompt carries the same refs as its source |
| LIB-AC21 | S4 | Generator idea page | Open it | No output-type choice; "Library items" multi-select (search, grouped, max 10), 0 selected allowed; items marked missing disabled |
| LIB-AC22 | S4 | 2 items selected (`/technical-team:feature`, `github`) + idea text | Submit | Turn carries the items' type, plugin, name, description, command/skill names as untrusted data; result = exactly one kind=prompt file; Claude is told to name the items in the AC13–15 forms and not restate their process; clarify ≤3 rounds unchanged (BR-7) |
| LIB-AC23 | S4 | Result text contains `/technical-team:feature` but not `github` | Save to store | Refs stored only for selected items whose reference text is "used" in the result (feature); `github` listed "not used" and not stored. A reference counts as used when the character after it is (a) end of text, (b) a character not in `[A-Za-z0-9_.:@-]`, or (c) one of `.` `:` `@` that is itself followed by end of text or a character not in `[A-Za-z0-9_-]`. "Run /p:feature." and "/p:feature: do X" → used; `/p:feature-dev` and `/p:feature.v2` → not used for `/p:feature` |
| LIB-AC24 | S4 | Result mentions an unselected `/foo:bar` | Save | Stays plain text, no ref |
| LIB-AC25 | S7 | Editor, any prompt | Look for export | No `.zip` export, no multi-file editor, no kind badge: every prompt is one body |
| LIB-AC26 | S7 | Fresh schema applied | Inspect `prompts` and `generator_sessions` | `prompts.kind` accepts only `prompt`; `generator_sessions.output_type` only `prompt`; both tables empty; an insert with kind `skill` or `set` is rejected by the DB |
| LIB-AC29 | S1 | Server env `LIBRARY_EXTRA_PLUGIN_DIRS` = `C:\Apps\Claude\plugins;D:\team-plugins` (OS path-list separator), plugin `technical-team` only in the first directory | Sync | `technical-team` listed with its commands and skills, scanned like an installed plugin; the client request carries no path |
| LIB-AC30 | S1 | `technical-team` v1.2.0 in `~/.claude/plugins` and v1.3.0 in an extra dir; skill `pdf` in `~/.claude/skills/pdf` (older SKILL.md mtime) and `synced/pdf` (newer) | Sync | One `technical-team` item from v1.3.0 and one `pdf` from the newer file; every item, including a plugin's commands and skills, shows where it was read from (children show their plugin's origin); no duplicate rows |
| LIB-AC31 | S1 | `LIBRARY_EXTRA_PLUGIN_DIRS` lists a directory that does not exist, plus one that does | Sync | Existing one scanned; summary "Skipped 1 extra folder: <path> (not found)"; Sync does not fail |
| LIB-AC32 | S5 | Prompt refs item X; the Library list is still loading or failed to load | Open list / editor / Copy | No "missing" badge, no chip warning and no "N missing" toast: missing is shown only once the list has loaded; Copy copies the full text |
| LIB-AC27 | S2 | Library rows of another user | Admin opens Library | Only own rows (BR-2) |
| LIB-AC28 | S2 | Missing item | "Remove", confirm (BR-10) | Row deleted; prompts' refs show missing; text unchanged |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LIB-E1 | `~/.claude.json` malformed or huge | MCP section skipped with a reason; plugins and skills still sync |
| LIB-E2 | Duplicate keys differing in case in `.claude.json` (seen: `D:/code/AI/Polaris` vs `d:/code/AI/Polaris`) | No failure; last value wins |
| LIB-E3 | Plugin installed in several scopes/projects (array in `installed_plugins.json`) | One item; scopes listed; newest `lastUpdated` supplies data |
| LIB-E4 | `installPath` missing on disk | Skipped, reason in summary |
| LIB-E5 | Frontmatter without description | "No description"; search by name only |
| LIB-E6 | Two plugins same name, different marketplace | Both listed with marketplace; refs store plugin name only (ambiguity accepted) `[A]` |
| LIB-E7 | Scan limits: description > 500 chars, file > 100 KB, > 500 items | Truncate / skip file / stop with "Too many items", never crash |
| LIB-E8 | Symlink or junction leaving `~/.claude` | Not followed |
| LIB-E9 | Insert would pass 100,000 chars | Nothing inserted; "Use 100,000 characters or fewer" |
| LIB-E10 | Missing item in the picker or Generator | Listed, disabled, "Not found on last sync" |
| LIB-E11 | Sync clicked twice | One run; button disabled while running |
| LIB-E12 | Disk description contains markdown/HTML or "ignore previous instructions" | Shown as plain text; sent to Claude as untrusted data (`untrustedData`) |
| LIB-E13 | Library fails to load | Error + Retry; editor and Generator still usable with no items |
| LIB-E14 | Write to Supabase fails mid-sync | Error toast; rows already upserted stay (upsert is idempotent); re-sync completes |
| LIB-E15 | Windows paths, drive-letter case | Handled; displayed paths as stored by Claude Code |
| LIB-E17 | `LIBRARY_EXTRA_PLUGIN_DIRS` unset, empty, or with empty segments (`a;;b`) | Empty segments ignored silently; unset or empty → only `~/.claude` scanned, no message. A non-empty relative segment stops the bridge at start with an error naming the variable |
| LIB-E18 | Same item at the same version in two roots | Example of E19: one item; later `lastUpdated` wins; if equal or both null, the earlier root in scan order wins (before mtime); no warning |
| LIB-E19 | "Newest" for dedupe of plugins and skills | Plugins, one total order, first rule that differs wins: valid semver before non-semver; higher semver; later `lastUpdated` (null last); earlier root in scan order; later mtime; path ascending. "Valid semver" = strictly MAJOR.MINOR.PATCH digits; a pre-release/build tag or a leading "v" is non-semver; an unparsable `lastUpdated` is null. Standalone skills: later `SKILL.md` mtime; then root order (`~/.claude/skills` before `synced`); then path ascending. Result never depends on the order roots were read. MCP server (no version): user-level beats project-level; among projects, one item listing all project paths `[A]` |
| LIB-E20 | Extra dir outside the home folder, or a symlink leaving it | Allowed because the server env names it; links leaving a scanned root are not followed (E8); still read-only and capped (E7) |
| LIB-E21 | Project paths in `~/.claude.json` differing only by drive-letter case or slash style | Treated as one project |
| LIB-E22 | A source is skipped or unreadable in this scan: malformed or oversized `~/.claude.json`, an unreadable plugin folder, an absent extra dir, a truncated scan (E7) | Items that would come from that source are not marked "Not found on last sync"; only items whose source was read successfully can be marked |
| LIB-E23 | `installed_plugins.json`, `~/.claude.json` or `~/.claude/skills` does not exist | Read as empty, not a skip: items previously stored from it become "Not found on last sync". Present but malformed or unreadable → skip (E22) |
| LIB-E16 | `.mcp.json` server with only a `url` secret in query string | url never read into the response (AC3) |

## As-is and impact
| Area | Today (file:line) | Change | Regression risk |
|---|---|---|---|
| Kinds | `prompts.kind` ∈ prompt, set, skill, plugin, mcp (`0001_init.sql`); `shared/generator/kinds.ts` | Only `prompt`; fresh schema, no migration | Prompt CRUD, search, templates, BR-3 category moves |
| Generator | Outputs any kind, files map (`bridge/src/prompts/generate.ts:KIND_RULES`, `shared/generator/schemas.ts`) | Idea + selected items → one prompt | Clarify state machine (`machine.ts`), history page, cancel/timeout |
| Export | `src/lib/export/`, `ExportZipButton`, `MultiFileEditor` | Removed | Nothing else may import them |
| Bridge | Routes health, generator, inbox; Claude has no tools (BR-9); no Supabase credentials (`shared/inbox.ts` header) | New read-only scan route returning metadata (roots: `~/.claude`, env `LIBRARY_EXTRA_PLUGIN_DIRS`); browser writes it under RLS | Guard chain, `childEnv`, no secret leaves the bridge |
| DB | `prompts`, `categories`, `generator_sessions` | New Library table and prompt ref list; kind/`output_type` checks tightened; existing prompts and sessions wiped (applying it to the live DB needs a separate explicit user OK) | RLS per table; category seeding (BR-3) still works on an empty `prompts` |
| Builder | Content only; save-as-new `toFromTemplateInput` | Carries refs | `{{x}}` parsing unchanged |
| Nav | Sidebar group "Library" = All prompts, Favorites (`src/app/navigation.ts`) | New `/library` entry | Name clash: the designer picks the group name; one active link |
| Docs | PRODUCT.md BR-8/9, G-3; archived specs PROM-AC29–AC39, AC55–AC59 | PRODUCT.md rewritten now; archive untouched | Old AC IDs no longer apply where superseded |

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Prompt Store does not generate skill/mcp/plugin; it combines Library items and generates prompts | C | User, 2026-12-02 |
| PRODUCT.md goals change completely | C | User, 2026-12-02 |
| Library source = Sync reading `~/.claude` via the bridge; metadata only; never MCP secrets/env; stored in Supabase; new read-only bridge route | C | User answer "source" |
| Prompt carries invocation text and a stored ref list; warn when an item is gone | C | User answer "reference" |
| Remove Generator skill/plugin/mcp/set output and `.zip` export | C | User, "Gỡ hết" |
| Fresh start: delete all existing prompts (incl. set, skill, plugin, mcp rows) and Generator sessions; no migration, no backup | C | User answers Q1, Q2, 2026-12-02 |
| Categories are kept (not prompts or sessions) | A | Wipe covers prompts and sessions only |
| Generator integration is core: select Library items, output kind=prompt | C | User |
| `installed_plugins.json` v2: `plugins` map `name@marketplace` → array of `{scope, projectPath, installPath, version, lastUpdated}` | E | File on this machine |
| `~/.claude/skills` here holds only a `synced` folder, so skills are read from `synced/**/SKILL.md` too | E | Directory listing; user answer |
| Sync also scans plugin folders listed in server env `LIBRARY_EXTRA_PLUGIN_DIRS` (e.g. Claude desktop install holding `technical-team`), per-project MCP servers in `~/.claude.json` `projects.<path>.mcpServers`; same item in several places keeps only the newest version | C | User answers at design gate, 2026-12-02 |
| Bridge holds no Supabase credentials, so the browser saves scan results (as the inbox does) | E | `shared/inbox.ts` header |
| Plugin command is invoked `/<plugin>:<command>`; plugin skills named by plugin | A | Claude Code convention, not verified in repo |
| Ref identity is type + plugin + name, marketplace not stored in a ref (E6); item identity adds marketplace; both survive re-sync; gone items are kept and marked, not deleted | A | Needed for "warn when gone" |
| Sync is manual (button), no auto-sync; project-scope installs shown with badge, not enforced | A | Smallest |
| Sentence forms (AC14–15) editable after insert; generated refs only for selected items whose text appears | A | Wording choice |

## Open questions
none

## Decision log
- 2026-12-02 · Scope pivot: no generation of skill/plugin/mcp/set, no zip; Library from local `~/.claude` + prompt generation from selected items · user, side chat
- 2026-12-02 · Sync via new read-only bridge route; metadata only; browser saves to Supabase · user answer "source"
- 2026-12-02 · References = invocation text + stored ref list, warn when gone · user answer "reference"
- 2026-12-02 · Sync roots extended: env `LIBRARY_EXTRA_PLUGIN_DIRS`, `skills/synced/**`, per-project MCP servers; duplicates keep newest · user answers at design gate
- 2026-12-02 · Fresh start: all existing prompts (every kind) and Generator sessions deleted, no migration or backup; ACs for migration dropped · user answers Q1, Q2
