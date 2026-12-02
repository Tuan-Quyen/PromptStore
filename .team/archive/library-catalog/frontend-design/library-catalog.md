# library-catalog — frontend design

Follows: `frontend-design/DESIGN.md`

> **Budget:** ≤ 150 lines per item. One row per screen state; big work → one file per milestone (`<slug>-m2.md`).
> Requirements: `requirements/library-catalog.md` (LIB-AC1–AC28, LIB-E1–E16). Desktop/laptop only (1024–1920). `[A]` = design assumption.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin | Sync the Library after installing or updating a plugin, skill or MCP server | weekly |
| Admin | Insert a Library reference while writing a prompt | daily |
| Admin | Generate a prompt from an idea plus selected Library items | daily |
| Admin | See which items a prompt uses; spot and clean up missing ones | weekly |

## Flows
- FL1 Sync: Library → "Sync" → running ("Syncing…", disabled, E11) → toast "Library synced: N items", "Last synced just now", list refreshed.
  - Skips (AC7, E1, E4, E7) → warning Alert with the summary, kept until the next sync. Error (AC8) → destructive Alert, list unchanged; Retry = "Sync again".
  - Save to Supabase fails (E14) → error toast; rows already saved stay; Retry = Sync again.
- FL2 Browse: Library → search (filters as you type) → click a row → detail in the right pane (`/library?item=<id>`). Missing item → "Remove from Library" → AlertDialog → row gone (AC28). Cancel: dialog "Cancel", focus back on the button.
- FL3 Insert (editor): caret in Content → "Insert from Library" → picker (search, grouped by plugin) → Enter/click → text at the caret, caret after it, chip added, focus back in Content (AC13–AC15).
  - Cancel: Esc, nothing changes. Too long (E9): Alert in the dialog, nothing inserted. Library fails (E13): ErrorState + Retry in the dialog; editor keeps working.
- FL4 Generate: `/generator` → idea → "Add Library items" → multi picker (max 10) → "Done" → chips → "Analyze idea" → clarify (unchanged) → result marks each item Used / Not used.
  - "Save to store" dialog lists the refs that will be saved and the unused ones (AC21–AC24).
- FL5 Missing ref: list card badge "1 missing" → open prompt → chip with warning → remove chip or keep it → Save (AC17–AC18). Copy is never blocked; toast names the count.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| S-Nav (sidebar) | all | — | AC10 (entry) |
| S-Library | `/library`, `?item=<id>` | Sync | AC1–AC8, AC10–AC12, AC27, AC28, E1–E7, E10, E11, E13–E15 |
| S-Library-Remove (AlertDialog) | — | Remove from Library | AC28 |
| S-Picker (Dialog, single or multi) | — | Insert / Done | AC13–AC15, AC21, E9, E10, E12, E13 |
| S-Editor (changed) | `/prompts/new`, `/prompts/:id` | Save prompt | AC13–AC18, AC25 |
| S-List card (changed) | `/prompts` | Copy (card) | AC17 |
| S-Builder (changed) | `/prompts/:id/build` | Copy | AC19, AC20 |
| S-Gen-Idea (changed) | `/generator` | Analyze idea | AC21, E10, E13 |
| S-Gen-Session idea panel (changed) | `/generator/:id` | Analyze idea | AC22 |
| S-Gen-Result + Save to store (changed) | `/generator/:id` | Save to store | AC22–AC24 |
| S-Gen-History (changed) | `/generator/history` | Open session | AC26 (no Type column) |

No screen: AC9 (bridge guard), AC26 DB checks — API/DB only; QA tests them at the route and DB.

## Sidebar (name clash resolved)
- Rename group "Library" → **"Prompts"** (All prompts, Favorites, then the categories). Group "Tools" gets a first item **"Library"** → `/library` (Lucide `Library`), then Inbox, Generator, Generator history.
- "All prompts" icon changes `Library` → `FileText`, so the `Library` icon means only the new page.
- `src/app/Layout.tsx` mounts `CategorySidebar` after the group labelled `'Library'`: that check must follow the rename. One `aria-current` stays true.
- Why: "Library" is the term in PRODUCT.md Glossary for the synced catalog; prompts are the store's own content.

## Reference labels (one format everywhere: picker, chips, detail, result)
| Item | Chip / row label | Inserted text (AC13–AC15) |
|---|---|---|
| Plugin command | `/technical-team:feature` (mono) | `/technical-team:feature` |
| Plugin skill | `review` + muted `· technical-team` | `Use the "review" skill from the "technical-team" plugin.` |
| Standalone skill | `sql-review` | `Use the "sql-review" skill.` |
| Connector | `github` + muted `· MCP` | `Use the "github" MCP server.` |
- Each label has a type icon (`SquareSlash` command, `BookOpen` skill, `Plug` connector, `aria-hidden`) and a type word for screen readers ("command", "skill", "MCP server"); visible in the picker row.
- All disk text (names, descriptions) renders as plain text, never Markdown/HTML (E12).

## S-Library layout and content
- Header `h-14`: H1 "Library", muted "Last synced 5 min ago" (`<time>` with full date in `title`; "Never synced" when none), right: Sync button (default variant). Below: Sync result Alert (if any), then search Input (label "Search Library", `/` focuses).
- Body: DESIGN split 50/50. Left pane = list, three sections in AC10 order: **Skills (n)**, **Plugins (n)**, **Connectors (n)**, each an `h2` with count. Right pane = detail of the selected item.
- List rows (buttons in a list, `aria-current` on selected): name (mono), one-line description (or muted "No description", E5), badges.
- Plugin row: marketplace muted (`@mk`, always: E6); chevron button (`aria-expanded`) shows its commands and skills as nested rows.
- Connector row: transport badge (`http` / `stdio` / `sse`); from a plugin, muted "from plugin technical-team" (AC4).
- Badges (outline, icon + text, never color only): "Not found on last sync" (`--warning`, `AlertTriangle`, AC6/E10); "Project" for project-scope plugins (AC12).
- Search: case-insensitive on name + description; a plugin stays if it or any child matches; matching children shown expanded, others hidden (AC10). Counts show matches; `aria-live` "3 items match".
- Detail (read-only, AC12): name H2, type, description, "Reference" = the inserted text in a mono block.
- Plugin detail adds: marketplace, version, last updated, scopes ("User" / "Project: D:\code\AI\VideoAIMaker", paths as stored, E3/E15), Commands, Skills, Connectors from this plugin.
- Connector detail adds: transport, source (`~/.claude.json` or plugin), helper "Only the name and transport are read. URLs, commands and secrets are never stored." (AC3).
- Missing item detail: warning Alert "Not found on last sync. Prompts that use it keep their text." + outline destructive "Remove from Library" (only shown for missing items, AC28).

## Picker (S-Picker, shared by editor and Generator)
- Dialog `max-w-2xl`, title "Insert from Library" (single) / "Choose Library items" (multi). Search input autofocused, label "Search Library items".
- Groups: one per plugin (heading "technical-team plugin", plus marketplace when two plugins share a name, E6) listing its commands then skills; then "Skills"; then "MCP connectors". Search also matches the plugin name, so "technical" shows all its items.
- Row: type icon, label (table above), type word, one-line description. Missing: disabled, muted, "Not found on last sync" text (E10). Arrow keys move, Enter picks, Esc closes.
- Footer (single): "Inserts: <text of the highlighted item>" mono, `aria-live="polite"`. Click/Enter inserts and closes.
- Footer (multi): rows show a check state (`aria-selected`), "2 of 10 selected", buttons "Cancel" / "Done" (default). At 10, unselected rows disabled; footer text "Limit reached: 10 items" (Disabled with reason).

## Editor, card, Builder, Generator changes
- Editor: remove Kind field, Export .zip, multi-file editor (AC25). Content label row gets right-aligned outline sm button "Insert from Library". Caret/selection saved on open; selection is replaced; never focused → insert at end `[A]`.
- Editor "Library references" block under Content: chip list (`ul`); each chip's remove button has `aria-label="Remove reference "review" (technical-team)"`.
- Same item inserted twice → one chip `[A]`. Editing the text never adds or removes chips `[A]`. Chips are form state (dirty, saved with Save, AC16, AC18).
- Missing chip: warning outline + `AlertTriangle` + visible "missing"; under the list: "1 referenced item is missing from the Library. The prompt text still names it." (AC17).
- Card: KindBadge removed; warning badge "1 missing" / "2 missing" when refs are missing (AC17). Copy (card, editor, Builder `[A]`) with missing refs toasts "Copied. 1 referenced item is missing" / "Copied. 2 referenced items are missing".
- Builder: no visual change; "Save as new prompt" dialog adds the line "The new prompt keeps this template's Library references." (AC20).
- Gen-Idea: "Output type" radio group removed (AC21). New field "Library items (optional)" under the idea: chips (removable) + outline button "Add Library items" opening the multi picker. Helper: "Claude names these in the prompt instead of describing their steps. Up to 10."
- Gen-Session idea panel: KindBadge → "Library items:" read-only chips, or "None". Gen-History: "Type" column removed (AC26).
- Gen-Result: single editor + preview (no file tree, kind badge, export). Panel "Library items": each selected item "Used" (`Check`) or "Not used" (muted), recomputed from the current text (AC23).
- Save to store dialog adds "Saved as references: /technical-team:feature" and "Not used, not saved: github" (AC23); unselected mentions are never listed (AC24).
## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| S-Library list | EmptyState (Copy "Empty Library") + Sync; header Sync hidden (AC11). No match: Copy "No match" + "Clear search" | Skeleton: 3 sections × 3 rows | Sections with counts | — | ErrorState "Couldn't load the Library" + Retry (E13) | n/a: admin gate (BR-1); RLS own rows (AC27) |
| S-Library sync | — | "Syncing…" + `Loader2`, disabled, `aria-busy`; muted "Reading ~/.claude… 4 s"; list usable | Success toast; skips → warning Alert (AC7, E1, E4); E7 → warning Alert | — | Destructive Alert + "Sync again", list unchanged (AC8); save fails → error toast (E14) | — |
| S-Library detail | "Select an item to see its details." | Skeleton fields | Read-only detail (AC12) | — | Stale `?item`: "Item not found" + clear selection link | — |
| S-Library-Remove | — | "Removing…" disabled | Toast "Removed from Library"; row gone; selection cleared (AC28) | — | Error toast "Couldn't remove the item. Try again."; dialog stays | — |
| S-Picker | "Nothing synced yet" + link "Open Library" (unsaved guard applies); no match: Copy "No match" | 6 skeleton rows | Single: insert + close; multi: chips on Done | E9: Copy "Too long", nothing inserted | ErrorState "Couldn't load the Library" + Retry; Cancel closes (E13) | — |
| S-Editor refs | "No references. Use Insert from Library to add one." | With editor skeleton | Chips; missing chip warned (AC16–AC17) | Content limits unchanged | Save error toast, input kept | — |
| S-Gen-Idea items | "No items selected." (0 allowed, AC21); Library empty: "Nothing synced yet. Open Library to sync." | "Add Library items" disabled + "Loading Library…" | Chips (≤10) | Idea rules unchanged | Alert Copy "Gen Library error" + Retry (E13) | — |
| S-Gen-Result items | "No Library items selected." | Refine running: panel unchanged | Used / Not used per item (AC23) | Save dialog title rules unchanged | Save error toast, dialog stays | — |

## Layout
| Screen | Laptop (1024) | Desktop (1280–1920) |
|---|---|---|
| S-Library | Split 50/50, panes scroll independently; badges wrap under the name | Same; long descriptions one line, full text in detail |
| S-Picker | Dialog `max-w-2xl`, list `max-h-[60vh]` scrolls | Same |
| S-Editor | Content label row: label left, Insert button right; chips wrap | Same |
| S-Gen-Idea / Result | 720 px column (idea); result split 50/50, items panel under the editor | Same |

## Components
- Reuse: Button, Input, Dialog, AlertDialog, Alert (warning/destructive), Badge (outline), Skeleton, ScrollArea, EmptyState, ErrorState, CopyButton (toast text varies), Toaster, Tooltip, Sidebar.
- New: `Command` (`ui/command.tsx`, shadcn on cmdk) — grouped, searchable, keyboard listbox for the picker; hand-rolling `aria-activedescendant` is riskier. Needs architect OK (new dependency).
- New: `LibraryPicker` (Dialog + Command, `mode: single | multi`) — one picker for editor and Generator.
- New: `RefChip` (label, type icon, missing state, optional remove) — same chip in editor, Gen-Idea, session panel, result.
- Remove: `KindBadge`, `FileTree`, `ExportZipButton`, `MultiFileEditor`, Generator `RadioGroup` usage (AC25).

## Copy
| Place | Text |
|---|---|
| Sync button; last synced | "Sync" / "Syncing…"; "Last synced 5 min ago" / "Never synced" |
| Sync success toast | "Library synced: 42 items" |
| Sync skips Alert | "Synced 12, skipped 1: <name> (<reason>)" |
| Empty Library | "Nothing synced yet" / "Sync reads the plugins, skills and MCP servers in ~/.claude." |
| No match | "No items match "rev"" |
| Too long (E9) | "Can't insert. Use 100,000 characters or fewer." |
| Too many (E7) | "Stopped at 500 items. Too many items." |
| Sync save fails (E14) | "Couldn't save the sync. Sync again to finish." |
| Gen Library error | "Couldn't load the Library. You can still generate without items." |
| Bridge down (AC8) | "Bridge unreachable" / "Start it with npm run dev, then sync again." |
| No ~/.claude (AC8) | "Claude Code folder not found" / "Prompt Store reads ~/.claude. Check that Claude Code is installed, then sync again." |
| Missing badge (item) | "Not found on last sync" |
| Remove dialog | Title "Remove "review" from the Library?" Body "Prompts that use it keep their text and show it as missing." (plugin adds: "Its 3 commands, skills and connectors are removed too.") Buttons "Cancel" / "Remove from Library" |
| Editor button | "Insert from Library" |
| Picker footer | "Inserts: <text>" / "2 of 10 selected" / "Limit reached: 10 items" |
| Missing badge (card) | "1 missing" |
| Copy with missing | "Copied. 1 referenced item is missing" |
| Gen field | Label "Library items (optional)"; button "Add Library items" |
| Result panel | "Used" / "Not used" |
| Save to store | "Saved as references: …" / "Not used, not saved: …" |

## Decision log
- 2026-12-02 · Sidebar group "Library" renamed "Prompts"; "Library" item added first under Tools; All prompts icon → `FileText` · removes the name clash and keeps "Library" = synced catalog (PRODUCT Glossary)
- 2026-12-02 · Picker groups plugin items under their plugin heading · the user names the plugin by where they pick, and search by plugin name finds all its items
- 2026-12-02 · One `LibraryPicker` (single/multi) and one `RefChip` for editor and Generator · same labels and states everywhere, less code
- 2026-12-02 · Library uses the existing 50/50 split (list + detail) with `?item=` · DESIGN layout rule; detail linkable, no new layout
- 2026-12-02 · Chips change only by insert or remove, never by text edits; duplicate insert → one chip `[A]` · AC18 keeps text and refs independent
- 2026-12-02 · Remove offered only on missing items `[A]` · AC28 scope; present items would return on the next sync
- 2026-12-02 · Removing a missing plugin also removes its commands, skills and plugin connectors `[A]` · they share the plugin's folder; confirm body states the count — architect to confirm
