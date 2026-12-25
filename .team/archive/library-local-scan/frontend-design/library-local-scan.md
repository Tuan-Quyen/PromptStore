# library-local-scan — frontend design

Follows: `frontend-design/DESIGN.md`

> Story LLOCAL. The Library becomes a read-only live mirror of what Claude Code has installed in **user scope on this machine**, read through the bridge (`GET /api/library/scan`). No Supabase read or write; not in the hosted build. Contract: `.team/stories/LLOCAL.json`.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin on the local app | See which skills, plugins (with their commands and skills) and MCP servers are installed for their user | weekly |
| Admin on the local app | Find an item and copy or insert the line a prompt uses to call it | daily |
| Admin on the local app | Rescan after installing or removing something in Claude Code | weekly |
| Admin writing a prompt / using the Generator | Pick from what is installed; see which references are not installed | daily |
| Admin on the hosted build | Nothing: no Library there; saved references stay plain text | — |

## Flows
- FL1 Browse: open Library → scan runs → list grouped Skills / Plugins / MCP servers → select a row → detail shows the line → Copy. Cancel: Esc clears search; Clear selection. Error: bridge Alert with what to do. Retry: Scan again.
- FL2 Rescan: Scan again → button "Scanning…" (`aria-busy`), list stays → list replaced, status "Scanned again. 24 items found." Selection kept if the item is still there, else detail "No longer installed". Error: list stays, error Alert above it.
- FL3 Insert in a prompt (editor): Insert from Library → picker (scan, reused if < 30 s old) → choose → line inserted at the caret, chip added. Cancel: Esc. Error: picker ErrorState + Retry. Nothing installed: EmptyState + Open Library.
- FL4 Generator: idea page shows what Claude will see from the scan; generate runs with the scan as catalog; scan failure never blocks the turn (catalog `[]`).
- FL5 Hosted: no Library nav item; `/library` redirects to `/prompts` (contract AC); editor shows chips without missing state and no Insert from Library.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| S1 Library (mirror) | `/library?item=<key>` (local build only) | Scan again | LibraryPage.test::lists the bridge scan grouped as Skill, Plugin, MCP with Scan again; no Supabase call |
| S2 Library picker (dialog, editor) | — | Choose an item | LibraryPage AC (same source) · catalog.test::catalog comes from the scan |
| S3 Generator idea line + session chips | `/generator`, `/generator/:id` | Generate (unchanged) | catalog.test::the generator catalog comes from the scan, not library_items |
| S4 Prompt editor references, prompt cards | `/prompts/:id`, `/prompts` | Save (unchanged) | router.test::hosted build has no Library nav item and /library redirects to /prompts |
| S1 MCP rows / detail | as S1 | — | scan.test::user scope only · scan.test::an MCP entry carries only its name (UI shows name only, no command/url) |
- `?item=` holds an opaque stable key: `refKey` for a skill, command or MCP server, a plugin key for a plugin (format: architect). Old uuid values → "Select an item" state, no error.

## S1 Library — layout and content
- PageHeader: title "Library", description "What Claude Code has installed for your user on this machine. Read live, never stored." Actions: Scan again (`default`, the one primary; `RotateCw` icon).
- Under the header: status line (`aria-live="polite"`, muted, `tabular-nums`): "24 items · scanned at 14:32".
- Row 1: search (`/` to focus, placeholder "Search the Library (press / to focus)"), searches name + description of every item and plugin names.
- Row 2: type chips (ToggleGroup single, chip style, count = items of that type in the whole scan): All · Skills · Plugins · MCP servers. Plugins count = plugins, not their children.
- Two panes, equal columns (DESIGN Layout). List pane sections, each an `h2` with a collapse button and total, order: Skills, Plugins, MCP servers; empty sections hidden.
  - Skill row (`BookOpen` amber): name (medium) + description one line truncated, or "No description" italic muted.
  - Plugin row (plugin icon, violet): disclosure button (`aria-expanded`, chevron) + name + "4 commands · 6 skills" muted; outline badge "Turned off" when `disabled`. Collapsed by default.
  - A search hit inside a plugin expands it and shows only the matching children. Children (indented): command `/plugin:name` mono (blue), skill name (amber) + description line. The plugin name opens the plugin detail; a child opens its own.
  - MCP row (`Plug` teal): name; second line "Name only" muted.
  - Row = button, `aria-current` when selected, ripple + hover token, list enter stagger (DESIGN Motion). No checkbox, no trash, no hover actions.
- Detail pane (level 2): nothing selected → "Select an item to see the line a prompt uses."
  - Skill / command: H2 name; meta "Skill · in your skills" or "Command · from plugin technical-team"; description; field "Line a prompt uses" = well with `referenceText` (mono) + CopyButton; argument hint field when present; plugin field links to the plugin detail.
  - Plugin: H2 name; meta "Plugin" (+ "Turned off in your Claude settings" warning text with icon when disabled); counts; list of its commands and skills (links that open their detail); note "A plugin has no line of its own. Use one of its commands or skills."
  - MCP server: H2 name; meta "MCP server"; text "PromptStore reads only the name. The server's command, address and keys are never read."; field "Line a prompt uses" = `referenceText` mcp form + CopyButton.
  - Selected key not in the latest scan: "No longer installed" + "This item wasn't found in the last scan." + Clear selection (link button).

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| S1 | ST1, ST2 | ST3 | ST4, ST5, ST6 | n/a (search only) | ST7, ST8 | ST9 |
| S2 picker | ST10 | ST11 | ST12 | Insert too long: existing alert | ST13 | ST13 |
| S3 Generator line | ST14 | ST14 | ST14 | — | ST14 (turn still runs) | ST14 |
| S4 editor refs, cards, session chips | ST15 | ST16 | ST16 | — | ST16 | ST17 (hosted build) |
- ST1 Scan found 0 items, nothing skipped: EmptyState (`library` icon) "Nothing installed for your user" + hint (Copy); no action, the header holds Scan again.
- ST2 Search or chip with 0 hits: EmptyState "No items match …" + Clear search / Clear filters (outline), as today.
- ST3 First scan: skeleton sections (3 × 3 rows) `aria-busy`, status "Scanning Claude on this machine…", Scan again disabled "Scanning…". Rescan: list stays, button "Scanning…" + `aria-busy`; no spinner < 300 ms.
- ST4 Grouped list + detail pane.
- ST5 Partly unreadable (`skipped` > 0): warning Alert above both panes, one line per source (Copy); the list shows what was read.
- ST6 Truncated: warning Alert "Not everything is listed" (Copy). With ST5: one Alert, two lines.
- ST7 Bridge not connected / unreachable / 500 / response refused by the strict schema: destructive Alert (Copy) whose action is Scan again; a failed rescan keeps the last list under the Alert.
- ST8 `claude_dir_not_found` (404): EmptyState "Claude Code isn't set up for your user" (Copy).
- ST9 401 / 403 from the bridge: destructive Alert with the HealthBadge reason + "Open Settings" link button; no list.
- ST10 Picker, 0 items: EmptyState "Nothing installed for your user" + Open Library (outline).
- ST11 Picker loading: skeleton 6 rows + sr "Scanning…".
- ST12 Picker list groups: Skills; one group per plugin "Plugin · name" (commands, then skills); MCP servers. Turned-off plugin items carry the mark. Preview "Inserts: …" unchanged. Partial or truncated: one muted line on top "Some items couldn't be read. Open Library for details."
- ST13 Picker error: ErrorState "Couldn't reach the bridge" + the S1 reason for that code + Retry.
- ST14 Generator idea line: loading "Scanning Claude on this machine…" · ok "Claude checks what is installed on this machine (N items) and uses only what fits."
- ST14 (cont.) 0 items "Nothing is installed for your user. Claude will work without a Library." + Open Library · error "Couldn't scan Claude on this machine. Claude will work without it."
- ST15 No refs: "No references. Use Insert from Library to add one." (local) / "No references." (hosted).
- ST16 Chip `missing` only when the scan succeeded and read the item's source in full (not skipped, not truncated); loading, failed scan or bridge off = unknown: plain chips, no missing badge, plain "Copied" toast.
- ST17 Hosted: no Insert from Library button; hint under the refs heading "Insert from Library works in the app on your machine."; never missing.

## Layout
| Screen | Small (375) | Large (1280) |
|---|---|---|
| S1 | Below `md`: one column, chips wrap, detail pane under the list; selecting a row scrolls the detail into view and focuses its H2 | Header, status, search, chips outside the scroller; two equal panes, each scrolls; Alerts span both panes |
| S2 | Dialog full width, list `max-h-[60vh]` (unchanged) | `sm:max-w-2xl` (unchanged) |
| S3, S4 | unchanged | unchanged |

## Components
- Reuse: PageHeader, Button, Input + Kbd, ToggleGroup chips (`CHIP_CLASS`), EmptyState, ErrorState, Alert (warning, destructive), Skeleton, RippleLayer, Badge outline, CopyButton, Command (picker), RefChip / RefLabel (mcp form already exists), ConnectionStatus icons.
- New: none. Plugin row is a disclosure button + nested `ul` (no ARIA tree: two levels only, plain lists keep Tab order simple).
- Removed from S1: Add item + `AddItemDialog`; Import from Claude + `ImportDialog` + `ItemTickList`; row Delete (trash) + `DeleteLibraryItemsDialog`; checkboxes, ticks, Shift-range, `SelectionBar`.
- Also removed from S1: plugin filter chip row (plugins are a group now); Commands type chip (commands live under their plugin); `Pager` (≤ 500 items in memory, filtered in the browser); "Add your first item" EmptyState; hosted Delete (ADR-0009 log).
- Removed elsewhere: Library nav item and `/library` route on the hosted build; HealthBadge `not_configured` reason drops "Import" (Copy).

## Copy
| Place | Text |
|---|---|
| S1 description | What Claude Code has installed for your user on this machine. Read live, never stored. |
| Scan button / busy | Scan again / Scanning… |
| Status (`aria-live`) | 24 items · scanned at 14:32 · after rescan: Scanned again. 24 items found. · search: 9 of 24 items match |
| Type chips | All · Skills · Plugins · MCP servers |
| Section headings | Skills (n) · Plugins (n) · MCP servers (n) |
| Plugin row meta / badge | 4 commands · 6 skills / Turned off |
| MCP row meta | Name only |
| Detail field | Line a prompt uses |
| Plugin note | A plugin has no line of its own. Use one of its commands or skills. |
| MCP note | PromptStore reads only the name. The server's command, address and keys are never read. |
| Gone item | No longer installed — This item wasn't found in the last scan. — Clear selection |
| Empty (0 items) | Nothing installed for your user — Install a skill, plugin or MCP server for your user in Claude Code, then scan again. |
| No `~/.claude` | Claude Code isn't set up for your user — No Claude folder was found on this machine. Install Claude Code, then scan again. |
| Partial Alert title | Some of your Claude setup couldn't be read |
| Partial lines (source) | Installed plugins · Your skills · Plugin on/off settings · MCP servers (names come from the Claude config; label for the new source, architect names it) |
| Partial lines (reason) | unreadable: couldn't be read · too_large: file too large · invalid: not in the expected format · symlink: a link, skipped for safety · outside_root: points outside the Claude folder, skipped · not_found: not found |
| Partial line form | Installed plugins: 2 couldn't be read. Items from it may be missing below. |
| Truncated Alert | Not everything is listed — The scan stops at 500 items or 2,000 files. Items after that aren't shown. |
| Not connected Alert | Bridge not connected — The Library reads Claude on this machine through the bridge. Connect it in Settings, then scan again. |
| Unreachable Alert | Can't reach the bridge — Start the bridge on this machine, then scan again. |
| 401 / 403 Alert | HealthBadge reasons (unauthorized / forbidden), unchanged |
| 500 / refused body | Couldn't scan Claude — Restart the bridge so it matches this app, then scan again. |
| HealthBadge not_configured reason | Connect the bridge to use the Library, the Generator and the Inbox. |
| Editor hosted hint | Insert from Library works in the app on your machine. |
| Missing chip / banner / toast | unchanged ("missing"; "… missing from the Library. The prompt text still names it."; "Copied. 1 referenced item is missing") |

## Accessibility
- Scan again keeps focus during and after the scan; result announced once via the status line, Alerts `role="status"` (warning) / `role="alert"` (destructive, only on a new failure).
- Plugin disclosure: `aria-expanded` + `aria-controls`; children reachable by Tab only when expanded; search auto-expand never moves focus.
- Type and status never by colour alone: icon + `sr-only` type word on every row ("skill", "plugin", "MCP server"); "Turned off" is text.
- Disk text (names, descriptions) renders as plain text; long names wrap (`overflow-wrap:anywhere`). Targets ≥ 24 px; focus ring per DESIGN.

## Assumptions and open points (architect / user)
- A1 Plugin has no reference line (`PromptRef` has no plugin type, `shared/library.ts`); the sketch's "Use the plugin: X" line is not adopted.
- A2 MCP becomes a live type again (reverses ADR-0019 for the Library): its line = existing `referenceText` mcp form; whether MCP names enter the Generator catalog is the architect's call (they have no description).
- A3 Items of a "Turned off" plugin are listed with the mark and offered in the picker; left out of the Generator catalog (Claude can't call them). Architect confirms.
- A4 Lines stay the current `referenceText` forms; the sketch's "Use the Skill tool: X" wording and title-only lines are out of scope.
- A5 Hosted: redirect, not the sketch's "No Library on Vercel" panel (contract AC wins).
- A6 Scan freshness: Library page scans on every open and on Scan again; picker and Generator reuse a scan < 30 s old.

## Decision log
- 2026-12-18 · Library = read-only mirror grouped Skills / Plugins / MCP servers; Scan again is the one primary; no add, import, delete or ticks · user decision 2026-12-18 (LLOCAL): "only work when user ran on local machine … mimic list skills, plugins, mcps … in userscope"
- 2026-12-18 · Commands are shown under their plugin, not as a type of their own · a command always belongs to a plugin; the brief's groups are Skill, Plugin, MCP
- 2026-12-18 · `missing` shown only when the scan read the item's source in full · a skipped or truncated scan would otherwise flag installed items as missing
- 2026-12-18 · No pager on S1 · ≤ 500 items held in the browser; grouping + search cover it
