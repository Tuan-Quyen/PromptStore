# ui-motion-material-facets — frontend design

Follows: `frontend-design/DESIGN.md` (Foundations, Motion, Elevation, Tags, Facets, Chips are the system rules; this file = screens, states, copy, work split)

> **Budget:** ≤ 150 lines per story. Data, normalization, limits, URL and counts: `.team/system-design/ui-motion-material-facets.md` (ADR-0021); constants live in `src/features/prompts/tags.ts` (`TAGS_MAX` 10, `TAG_MAX_LENGTH` 32), never copied into UI code.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin (only user) | Mark what a prompt is for (debug, frontend, test…) with tags while editing or saving from the Generator | daily |
| Admin | Narrow the list by tags, together with category, search and derived facets | daily |
| Admin | See at a glance what a card is (category, tags, kind, source, refs) | daily |

## Flows
- FL1 Tag in the editor: Details → Tags field → type "deb" → suggestions from all existing tags ("debug · 9") → Enter/click picks → chip added; type a new word + Enter or `,` → new chip; paste "a, b, c" → three chips (split on comma). Text is normalized as typed is committed: NFC, lowercase, one space between words. Save as today (tags are part of the form; dirty guard applies). Remove: chip ×, or Backspace in the empty input.
- FL1a Pending text (editor and Save to store): text left in the field is committed like Enter when focus leaves the field (not when it moves to a suggestion option) and first thing on submit. Valid → chip, then save. Duplicate → dropped with "already added", save goes on. Invalid (over 32 chars, control char, 11th tag) → no save, inline error, focus to the Tags input, text kept. Esc clears it. Pending text makes the form dirty.
- FL2 Tag on Save to store: same Tags field under Category; a new save starts empty; a linked prompt (GLINK) starts from its tags and Update writes them. The generator never suggests tags.
- FL3 Filter by tags: list → Tags row → click "debug" → only prompts tagged debug; click "frontend" too → prompts with **both** (AND). URL `tag=debug&tag=frontend` (`replace`); AND with category, `view=favorites`, `q` and derived facets; count line "4 of 24 prompts". "Clear filters" clears tags and facets. Sidebar links drop `tag`, as they drop `q`.
- FL4 From a card: click a tag chip on a card → that tag is added to the filter (no-op if already on); the card body still opens the detail dialog. "+N" opens the detail dialog, which lists every tag (clicking one there adds it to the filter and closes the dialog).
- FL5 Derived facets: chips Template · From Generator · Uses Library · Favorites (hidden in `view=favorites`), AND-combined, URL `kind=template&source=generator&refs=1&fav=1`.

## Screens
| Screen | Route | Primary action | Covers |
|---|---|---|---|
| Prompt editor, Details: Tags field | `/prompts/new`, `/prompts/:id` | Save | AC1 |
| Save to store dialog: Tags field | generator session | Save to store / Update prompt | AC1 |
| Prompt list + facet bar (facets row, Tags row) | `/prompts?category=…&view=…&kind=…&source=…&refs=1&fav=1&tag=…&q=…` | New prompt | AC1, AC3 |
| Prompt card + detail dialog (tag chips) | list | open detail | AC1, AC3 |
| Every screen: theme, elevation, motion, reduced motion | all | — | motion contract, live check |

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| Tags field | no chips; placeholder "Add a tag"; hint below | suggestions show "Loading tags…"; typing and Enter still work | chip appears (fade-in fast); list closes; counter "3/10" from 8 tags (`tabular-nums`) | over 32 chars, comma or control char, 11th tag, duplicate: message under the field (`aria-live`), typed text kept, no chip; at 10 tags the input stays focusable and says why | suggestions failed: "Couldn't load tags. You can still type one."; save refused by the DB check (23514): error toast "Couldn't save the tags. Check them and try again.", form kept | n/a: admin-only (RequireAdmin) |
| Facet bar: facets row | hidden when the unfiltered view has 0 prompts | chips enabled, counts hidden | counts = rows left if the chip is added; pressed = DESIGN chip style + `aria-pressed` | unknown values ignored | list error: bar stays, body ErrorState | n/a |
| Facet bar: Tags row | hidden when no row of the current view has tags and none is selected | hidden until the list loads | chips = tags of the current view, count desc then A–Z (`vi`); unselected at 0 hidden; first line + "+N more" (disclosure, `aria-expanded`) / "Show fewer"; selected always shown, first | — | — | n/a |
| Stale or unknown `tag` in URL | normalized; invalid or duplicate dropped silently; a valid tag no row has = pressed chip with 0, removable; list → filters-empty state | — | — | — | — | — |
| List body | view empty: today's copy; filters give 0: EmptyState `FilterX` "No prompts match these filters" + hint (active filters) + "Clear filters" | skeleton grid (today) | grid; enter stagger on view change only | — | ErrorState + Retry (today) | n/a |
| Search + filters 0 | `SearchX` `No prompts match "q"`, hint "2 filters are on.", "Clear search and filters" | — | — | — | — | — |
| Card | no tags: no tag line | — | ≤ 3 tag chips in stored order + "+N"; long tag truncated (`max-w-40`, ellipsis; full text in the accessible name and `title`) | — | missing refs: warning badge replaces the refs badge | — |

## Layout
| Screen | 1024 × 768 | 1440 × 900 |
|---|---|---|
| Tags field | full width in Details, under Category; level C box `min-h-9`, chips + input wrap inside; suggestions = level 3 popover under the field, max 8 rows, scrolls; counter right under the field | same |
| Facet bar | outside the scroller under PageHeader, `px-6 py-2 border-b`; row 1: facet chips + "Clear filters" (ghost sm, right); row 2: label "Tags" + chips, one line, "+N more" at the end | same, more chips per line |
| Card | footer line 1: category name (today) + badges (≤ 3: Template, Generator, refs); line 2: tag chips ≤ 3 + "+N" | same |

## Components
- Reuse: Button/Toggle sm outline for chips (DESIGN Chips); Badge outline; Command in Popover (as LibraryPicker) for suggestions; EmptyState; Card `interactive`.
- New `TagInput` (`src/features/prompts/TagInput.tsx`): combobox — input `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; ↑/↓ move, Enter picks or adds, `,` adds, Esc closes the list then clears the text, Backspace on empty removes the last chip; last option `Create "xyz"` (shown normalized) when no exact match; each chip has × named "Remove tag debug". Uses `normalizeTag` / `addTag` from `tags.ts`.
- New `FacetBar` (`src/features/prompts/FacetBar.tsx`): facet chips + Tags row + Clear filters. Tag chips in card, detail and bar share one look (outline sm chip, lowercase text as stored).
- Data and URL per system design: `listTags` (suggestions, all prompts), `promptKeys.tags`, `parseFacets` / `withFacets` / `applyFacets` with repeated `tag`, counts "rows left if added".

## Facet model (derived vs typed)
| Facet | URL | Source on the row | Typed / derived |
|---|---|---|---|
| Category (flat, unchanged) | `category=<id>` | `category_id` | typed |
| Tags | `tag=<tag>` repeated, AND | `tags text[]` | typed (Tags field) |
| Template | `kind=template` | `is_template` | typed (switch) |
| From Generator | `source=generator` | `source_session_id != null` | derived; unlinked or pre-GLINK saves are not counted (hint says "still linked") |
| Uses Library | `refs=1` | `refs.length > 0` | derived |
| Favorites | `fav=1` (hidden in `view=favorites`) | `is_favorite` | typed (heart) |
- Every chip count (tag or facet) = rows that pass all active filters and also this chip; a pressed chip shows the current result size. PROM-D20 stays. Any filter change clears the card selection.
- Tags are not searched by `q`; chips are the way to filter by tag.

## Copy
| Place | Text |
|---|---|
| Tags field | label "Tags"; hint "Up to 10 words like debug or frontend. Use them to filter the list."; placeholder "Add a tag"; counter "8/10" |
| Suggestions | option "debug" + count "9"; new `Create "xyz"`; none "No matching tags. Press Enter to add it."; loading "Loading tags…"; error "Couldn't load tags. You can still type one." |
| Tag errors | too long "Use 32 characters or fewer for a tag."; comma typed inside a tag is a separator, never an error; control char "Tags can't contain that character."; 11th "A prompt can have up to 10 tags. Remove one to add another."; duplicate `"debug" is already added.` |
| Save refused (DB check) | toast "Couldn't save the tags. Check them and try again." |
| Chip remove | `aria-label` "Remove tag debug" |
| Facet chips | "Template" · "From Generator" · "Uses Library" · "Favorites"; group `aria-label` "Filter prompts"; From Generator tooltip + sr "Saved from a Generator session that is still linked" |
| Tags row | label "Tags"; group `aria-label` "Filter by tags (all selected must match)"; "+12 more" / "Show fewer" |
| Count line | "24 prompts" / filtered "4 of 24 prompts" (`role=status`) |
| Clear | "Clear filters" |
| Filters empty | "No prompts match these filters" · hint e.g. "Tags debug and frontend · Template" · "Clear filters" |
| Search + filters empty | `No prompts match "q"` · "2 filters are on." · "Clear search and filters" |
| Card | tag chip name "Filter by tag debug"; overflow "+2", name "Show all 5 tags"; badges "Template" (`Braces`) · "Generator" (`Bot`) · "2 refs" (Library icon) |

## Material drift found → fix (T2; levels per DESIGN Elevation)
- `dropdown-menu`, `popover`, `select` content: `rounded-md shadow-md` → level 3 `rounded-lg shadow-md` (tokens); `dialog`, `alert-dialog`: `rounded-lg` → level 4 `rounded-xl`, literal `duration-200` → motion tokens.
- `dialog` close: `rounded-xs opacity-70`, `focus:` ring → ghost icon button, `focus-visible` ring, `text-muted-foreground`.
- `alert`: no `shadow-xs inset-shadow-glass` → level 2. `EmptyState` tile: no highlight → level 2. `SelectionBar`: `shadow-xs`, no highlight → level 3 + enter motion.
- `button`: `transition-all` → explicit properties + `active:scale-(--motion-press-scale)`. `select` trigger chevron `opacity-50` → `text-muted-foreground`.
- `card`: add `interactive` variant (hover lift + `shadow-md` `::before` layer); PromptCard drops its own `transition-[border-color,box-shadow]`.
- `sonner` toast: add `inset-shadow-glass shadow-md`, radius `lg`. `tooltip`: add `shadow-md`, token durations. `skeleton`: unchanged (pulse stops under reduced motion).
- Library plugin chips (`LibraryPage.tsx`): pressed = filled `default` (a second primary on the screen) and count `opacity-70` (dimmed text) → DESIGN Chips (T7), so Library and prompt chips look the same.
- Card excerpt: level 2w well; same class set for Markdown `pre`/code (`MarkdownPreview`).

## Work areas (for pm: disjoint files)
| Area | Files | Depends |
|---|---|---|
| Tokens: theme, elevation shadows, motion, VT CSS, reduced motion | `src/index.css`, new `src/styles/motion.css`, new `src/styles/motion.test.ts` | — |
| Kit material + motion | `src/components/ui/{button,card,badge,dialog,alert-dialog,dropdown-menu,popover,select,alert,sonner,tooltip,skeleton,toggle}.tsx`, `src/components/{SelectionBar,EmptyState,FavoriteToggle,CopyButton,MarkdownPreview}.tsx` | tokens |
| Route transitions | `src/app/{Layout,navigation,PageHeader}.tsx` (`viewTransition` on shell links; `view-transition-name: main-view` on the routed content) | tokens |
| Tags: DB, model, data, TagInput, Save dialog, list | as system design § Implementation plan steps 1–6 (all in `supabase/`, `src/features/prompts/`, `src/features/generator/SaveToStoreDialog.tsx`); list step also owns `FacetBar.tsx`, derived facets and `PromptDetailDialog.tsx` | tokens; kit (card) |
| Feature touch points | generator progress/status component(s) in `src/features/generator/` (not SaveToStoreDialog), `src/features/library/{LibraryPage,LibraryList}.tsx` (chip style, row motion) | tokens, kit |
- Not touched: `bridge/`, `shared/` (GSPLIT), `src/features/categories/*` (no tree, no `group=`, no Parent field, no cascade rename, no category counts).

## Decision log
- 2026-12-10 · free-form tags per prompt for sub-types; category stays flat; tree, `group=`, Parent field and cascade rename dropped · user decision ("Tags thay cây")
- 2026-12-10 · selected tag chips combine with AND; counts = rows left if the chip is added; unselected 0-count chips hidden · user approved the architect plan ("Duyệt, AND"); narrows step by step like the other facets
- 2026-12-10 · tag limits and normalization from the system design (≤ 10 per prompt, 1–32 chars, lowercase, NFC, single spaces, no comma); comma = separator in the field · one source of truth in `tags.ts`, DB check as backstop
- 2026-12-11 · pending Tags text commits on blur and before submit; invalid text blocks submit with the inline error · typed text must never be lost silently; same validation path as Enter
- 2026-12-10 · chip style = DESIGN Chips, Library chips aligned to it · filled chips add a second primary per screen; `opacity-70` count is dimmed text
- 2026-12-10 · derived facets client-side (kind, source, refs, favorites), positive chips only, URL `replace` · data already loaded; binary facets need one chip
- 2026-12-10 · keep `view=favorites` beats `category` (PROM-D20) · user decision: no business-logic change beyond tags
- 2026-12-10 · no bulk tagging, tag rename/merge or generator tag suggestions in this story · system design: needs an RPC or N writes; follow-ups
