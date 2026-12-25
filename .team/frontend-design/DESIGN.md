# Design system

> Owner: **team-designer**. UI rules for every screen; per-item screens in `frontend-design/<slug>.md`, closed ones in `.team/archive/<slug>/` (glass + template editor: `prompts-template-editor.md`; motion, material, theme, tag filter row: `ui-motion-material-facets.md`, its derived facet chips retired by TAGU).
> **Budget:** ≤ 150 lines. Tables; no per-screen detail; change → rewrite in place. Stack: Tailwind v4 + shadcn/ui (Radix) + tw-animate-css + Lucide + Inter. No motion library: CSS + View Transitions API (React Router `viewTransition`).
> Style: calm, dense liquid glass on warm paper. Warm stone neutrals (hue 60), one ink-teal accent (hue 215), soft petrol / apricot / sage backdrop fields; coloured icons; no neon, glow, gradient text, purple-blue "AI" gradients, sparkles or emoji.

## Foundations
Colors (OKLCH) live in `src/index.css` `:root` (light) and `.dark`, exposed via `@theme inline`. Ratios (light / dark) = worst case over the backdrop (base and each tint peak, two tints overlapping; sRGB compositing, WCAG 2.x; blur ignored). The UIMF theme changed hue and chroma only, never L, so the ratios below hold (est. ± 0.2); qa re-measures in devtools.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--backdrop` | `0.975 0.007 80` | `0.165 0.01 60` | `body` background (warm paper / warm charcoal) |
| `--tint-1/2/3` | `0.8 0.07 215 / .55`, `0.82 0.07 65 / .45`, `0.86 0.05 150 / .45` | `0.42 0.08 215 / .5`, `0.4 0.07 60 / .4`, `0.42 0.05 150 / .35` | Petrol, apricot, sage fields: `body::before` fixed radial gradients (top-left, top-right, bottom-center), fade to transparent at 70 % |
| `--sidebar` | `1 0 0 / .4` (veil) | `transparent` | Sidebar column, Login/404 `main`; fg 13.8 / 10.8, muted 5.0 / 5.3, primary 5.1 / 5.9 |
| `--glass` | `1 0 0 / .62` | `0.2 0.008 60 / .62` | Level 1 (Elevation). fg 15.3 / 14.2, muted 5.5 / 6.9 |
| `--card` | `1 0 0 / .5` | `1 0 0 / .05` | Level 2. fg 16.7 / 12.3, muted 6.0 / 6.0 |
| `--popover` | `1 0 0 / .86` | `0.23 0.008 60 / .86` | Levels 3–4. Over `bg-black/40`: fg 15.8 / 15.2, muted 5.7 / 7.4 |
| `--control` | `1 0 0 / .55` | `0.12 0.008 60 / .35` | Input, textarea, select trigger, outline button, chip. fg 16.8 / 15.8, placeholder 6.1 / 7.7 |
| `--background` | `1 0 0` | `0.185 0.006 60` | Opaque: ring offset, skip link, switch thumb, kbd |
| `--foreground` (+ `-foreground` pairs) | `0.2 0.01 60` | `0.96 0.004 80` | Body text; ≥ 10.8 everywhere |
| `--muted-foreground` | `0.48 0.012 60` | `0.74 0.01 70` | Hints, meta, counts. Lowest: 4.9 light on hover tint, 5.2 dark on muted fill |
| `--muted` | `0.94 0.008 75` (used `/50`) | `1 0 0 / .1` (`/50`) | Wells (excerpt, code); muted text 5.7 / 5.2, warning 5.5 / 7.1 |
| `--secondary` / `--accent` | `0.2 0.02 60 / .06` | `1 0 0 / .08` | Secondary buttons, hover rows, selected row, skeleton |
| `--sidebar-accent` | `1 0 0 / .7` | `1 0 0 / .07` | Nav hover, ripple, active (+ `shadow-xs`, `font-medium`); fg 15.9 / 8.8, primary 5.8 / 4.7 |
| `--primary` / `--ring` / sidebar pair | `0.48 0.11 215` | `0.78 0.09 210` | Ink teal: the one primary button, focus ring, selected card / chip, links. ≥ 5.1 / 4.7 |
| `--primary-foreground` | `0.99 0 0` | `0.17 0.02 215` | On primary 6.5 / 9.2 |
| `--sidebar-foreground` | `0.36 0.012 60` | `0.82 0.008 70` | Nav text 8.3 / 7.0 |
| `--border` / `--sidebar-border` | `0.2 0.02 60 / .1` / `1 0 0 / .55` | `1 0 0 / .1` both | Decorative 1 px edges |
| `--glass-edge` | `1 0 0 / .75` | `1 0 0 / .08` | `inset-shadow-glass` = `inset 0 1px 0 var(--glass-edge)` |
| `--input` | `0.58 0.012 60` | `0.58 0.01 60` | Control borders ≥ 3.6 / 3.2 |
| `--destructive`, `--warning`, `--success` | unchanged (`src/index.css`) | unchanged | Text ≥ 4.7; status always icon + text |
| `--elev-shadow-xs/sm/md/lg` | `oklch(0.3 0.02 60 / …)` | `oklch(0 0 0 / …)` (≈ 2.5× alpha) | Neutral-tinted, never accent. Exposed as Tailwind `shadow-xs…lg` via `@theme inline` |
| `--radius` | `0.5rem` | same | `rounded-md` 6 px controls/wells · `rounded-lg` 8 px cards/menus · `rounded-xl` 12 px panel/dialogs |
| font / type | Inter Variable; mono `ui-monospace…`; xs 12 · sm 14 (UI) · base 16 · xl 20 semibold H1 | same | Mono for prompt content, variables, refs; no size above `text-xl`; numbers `tabular-nums` |
| space / size | page `p-6`, header `px-6 py-3 min-h-16`, card `p-4`, `gap-4`; sidebar `w-64`, rail `w-12`, icon `size-4`, icon button `size-8/9` | same | Targets ≥ 24 × 24 |
- Opaque fallback (no `backdrop-filter`, or `prefers-reduced-transparency`): one token block repeated in both conditions, `:root` and `.dark`, same L as before with hue 60: light `--tint-*` transparent, `--sidebar 0.965 0.006 60`, `--glass 0.995 0.002 60`, card/popover/control/sidebar-accent `1 0 0`; dark `--sidebar 0.165 0.01 60`, `--glass 0.195 0.008 60`, `--card 0.225 0.008 60`, popover/sidebar-accent `0.235 0.008 60`, `--control 0.18 0.008 60`. Lowest: muted 5.7 / 6.4, input 4.2 / 4.0.
- Icon colours (unchanged, UISET): `--icon-blue/violet/pink/amber/teal/green` → `text-icon-<hue>`; blue = All prompts, Copy, Settings, command, Dictionary `BookA` · violet = Library, plugin · pink = Favorites `Heart` · amber = category `Folder`, Edit, skill · teal = Inbox, Bridge, MCP · green = Generator `Bot`, History, Supabase. Not recoloured in filled buttons, badges' status, Alerts; Delete = destructive; More, chevrons, Sign out = muted. Non-text ≥ 3:1.

## Motion
Tokens in `src/styles/motion.css` `:root`; Tailwind defaults point at them (`--default-transition-duration: var(--motion-duration-fast)`, `--default-transition-timing-function: var(--motion-ease-out)`, `--ease-in/out/in-out`). Components use `duration-(--motion-duration-*)`, never literal ms.
| Token | Value | Reduced motion | Use |
|---|---|---|---|
| `--motion-duration-instant` | 100 ms | 0ms | Press, colour hover, exits of menus/tooltips |
| `--motion-duration-fast` | 150 ms | 0ms | Default transition; menus/popover/select enter; dialog exit; chips; copy and heart |
| `--motion-duration-base` | 200 ms | 0ms | Dialog/sheet enter, crossfade, list item enter, selection bar, tree expand |
| `--motion-duration-slow` | 300 ms | 0ms | Route view enter, sidebar collapse |
| `--motion-ease-out` / `-in` / `-in-out` | `cubic-bezier(0.2,0,0,1)` / `(0.4,0,1,1)` / `(0.4,0,0.2,1)` | `linear` | Arrive / leave / move |
| `--motion-stagger` | 30 ms, capped at 8 items | 0ms | List enter |
| `--motion-shift` / `--motion-shift-route` | 4 px / 8 px | 0px | Enter offset: menus, list, dialog / new route view |
| `--motion-lift` | -1 px | 0px | Interactive card hover `translateY` |
| `--motion-press-scale` / `--motion-pop-scale` | 0.97 / 1.2 | 1 | Button `:active` / heart on user toggle |
- Only `transform` and `opacity` animate. Elevation change = opacity of a `::before` layer that carries the next shadow; never animate `box-shadow`, width, height, top or left (one exception: shadcn sidebar width collapse, `--motion-duration-slow` in-out; if the 60-card scroll check drops a frame > 50 ms it becomes instant).
- Exit ≈ 0.7 × enter. Never block input; a new state cancels the running one; correctness never waits for `animationend`.
- Under `prefers-reduced-motion: reduce` every `--motion-*` token collapses (table), `::view-transition-*` get `animation: none`, ripple is off, `animate-pulse` / spin stop; the global `0.01ms !important` block stays as a backstop. Contract: `src/styles/motion.test.ts`.

| Touch point | Motion |
|---|---|
| Route change (pathname only) | View Transition: old view fades out (instant, ease-in), new view fades in + rises `--motion-shift-route` (slow, ease-out); only `view-transition-name: main-view` (the routed panel content) animates, sidebar and root static. Links get `viewTransition`; same-path search changes (category, tag filter, q) do not |
| List view change | Grid keyed by view (category + tags + q): cards fade in + rise `--motion-shift`, delay `min(i,8) × --motion-stagger`; not on refetch, optimistic update or favorite reorder |
| Skeleton → content | Content fades in (base); skeleton pulse unchanged |
| Card | Hover: lift + `shadow-md` layer (fast); ripple unchanged; no press scale on cards |
| Buttons, chips, toggles | `:active` scale `--motion-press-scale` (instant); colours fast |
| Favorite toggle | On user toggle to pressed: heart pops 1 → `--motion-pop-scale` → 1 (base); never on mount |
| Copy | `Copy` → `Check` crossfade + scale 0.8 → 1 (fast) |
| Dialog, AlertDialog | Overlay fade; content fade + zoom 0.96 + rise `--motion-shift` (enter base ease-out, exit fast ease-in) |
| Menus, popover, select, tooltip | Fade + zoom 0.96 + slide `--motion-shift` from the trigger side (enter fast, exit instant) |
| Tag chips | Added chip fades + scales 0.9 → 1 (fast); removal instant; "+N more" row expands with a fade (base), height snaps |
| Selection bar | Appears: fade + slide down `--motion-shift` (base) |
| Toasts | Sonner's own slide; reduced motion via the backstop |
| Generator / bridge progress | Status text crossfade (fast) on change; elapsed `tabular-nums`, no motion; spinner stops under reduced motion, text stays |
| Tabs / segmented content | Crossfade in place (fast) |

## Elevation
| Level | Surfaces | Fill + blur | Edge | Shadow | Radius |
|---|---|---|---|---|---|
| 0 Backdrop | `body` + tints | `--backdrop` | — | — | — |
| 1 Panel | Inset main panel, Login card | `bg-glass backdrop-blur-xl backdrop-saturate-150` | `border` + `inset-shadow-glass` (panel `md:border-sidebar-border`) | `shadow-sm` | `xl` |
| 2 Surface | Card, pane, table wrapper, Alert, EmptyState tile, variable rows | `bg-card`, no blur | `border` + `inset-shadow-glass` | `shadow-xs`; interactive hover `shadow-md` layer + lift | `lg` |
| 2w Well (recessed) | Card excerpt, code, `pre`, Markdown blocks | `bg-muted/50` | `border border-border/60`, no highlight | none | `md` |
| C Control | Input, Textarea, SelectTrigger, outline Button, filter chip | `bg-control` | `border-input` (chip `border`) + `inset-shadow-glass` | `shadow-xs` | `md` |
| 3 Float | Dropdown, Popover, Select list, Command popover, toast, SelectionBar | `bg-popover backdrop-blur-2xl backdrop-saturate-150` | `border` + `inset-shadow-glass` | `shadow-md` | `lg` |
| 4 Modal | Dialog, AlertDialog, Sheet | as 3, over `bg-black/40` scrim (no blur) | as 3 | `shadow-lg` | `xl` |
| Opaque | Tooltip (`bg-foreground`), primary/destructive buttons, switch thumb, kbd | solid | none | Tooltip `shadow-md`, else none | `md` |
- Blur budget: at most one blurred layer between text and backdrop, plus one level 3/4 on top. Never blur cards, rows, inputs, chips or the sidebar column. Shell: `sidebar.tsx` wrapper drops `bg-sidebar`; sidebar column = veil.
- Performance check: 1440 × 900, 60+ cards, scroll and hover: no frame > 50 ms (Chrome Performance); else panel blur → `backdrop-blur-lg`, never lighter tokens.

## Components
| Component | Source | Variants | Notes |
|---|---|---|---|
| Button | `ui/button.tsx` | default, secondary, outline, ghost, destructive, link; xs–lg, icon* | One `default` per screen; transitions list colour/border/shadow/transform, not `all`; loading = verb-ing label + `disabled` + `aria-busy` |
| Input, Textarea, Select, Label, Form | `ui/` | — | Level C; focus `border-ring` + `ring-[3px] ring-ring/20`; label always visible; `FormMessage` under field |
| Switch, Toggle, ToggleGroup, Checkbox | `ui/` | chip = Toggle outline sm | Pressed chip `border-primary bg-primary/10 font-semibold` + `aria-pressed`; checkbox 16 px in 24 px hit area, tri-state select all |
| Card, Alert, Table, EmptyState tile | `ui/`, `components/` | Card `interactive` | Level 2 (Elevation) |
| Badge | `ui/badge.tsx` | secondary, outline, warning outline + icon | `rounded-md`; Template = outline + `Braces`; Generator = outline + `Bot`; refs = outline + Library icon |
| Dialog, AlertDialog, Sheet | `ui/` | destructive confirm | Level 4; close button = ghost icon button, `focus-visible` ring, muted icon (no opacity) |
| DropdownMenu, Popover, Select list, Command, Toaster | `ui/`, `ui/sonner.tsx` | — | Level 3; toasts bottom-right, max 3, success 4 s, error 8 s |
| Tooltip, Kbd, Skeleton | `ui/` | — | Opaque tooltip; skeleton = final shape, `bg-accent` |
| Sidebar | `ui/sidebar.tsx` | `inset`, `collapsible="icon"` | Veil column + glass panel; categories flat; `Ctrl+B` |
| PageHeader | `src/app/PageHeader.tsx` | `title`, `description?`, `leading?`, `actions?` | Every protected screen's H1 row |
| Icons | `lucide-react` | 16 px, `aria-hidden` | Icon-only buttons need `aria-label`; no `Sparkles`/`WandSparkles`; no opacity-dimmed icons |
| App components | `src/components/` | EmptyState, ErrorState, CopyButton, FavoriteToggle, HealthBadge, ThemeToggle, MarkdownPreview, LibraryPicker, RefChip, RippleLayer, SelectionBar, ConnectionStatus | Features add FacetBar (tag filter row), TagInput (prompts) |

## Layout
- Desktop only, verified at 1024 × 768 and 1440 × 900; editor responsive to 375 px; no horizontal page scroll; grid tracks `minmax(0,…)`.
- Shell: sidebar 256 px (rail 48 px) on the veil; main = level 1 panel `m-2 rounded-xl`, `100svh − 1rem`, scrolls inside; headers and the tag filter row stay outside the scroller.
- Card grid `grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4` (2 cols at 1024, 3 at 1440). Two-pane screens: equal columns, right `border-l`. Reading columns `max-w-[720px]`; Inbox `max-w-4xl`.
- Editor: Details, then Template config variables | content 2fr/3fr at `@2xl/editor`; Preview below or right `22rem` at `@5xl` (`prompts-editor-layout.md`).
- Navigation: groups "Prompts" (All, Favorites, Categories) and "Tools" (Library, Inbox, Generator, Generator history: local only; Dictionary: both builds); Back restores the last list URL incl. `tag` filters; route change focuses the H1; first Tab stop "Skip to content".

## Patterns
| Pattern | Rule |
|---|---|
| Tags | Describe use: one task + ≤ 2 domains (`shared/tags.ts` `TAG_TASKS`, `TAG_DOMAINS`), e.g. `fix`, `front-end`; free-form allowed; ≤ 10, rule `checkTag`. `TagInput`: chips + combobox (own tags by count, then vocabulary, then `Create`). Generator: ≤ 3, same rule, `Bot` hint (`prompts-tag-assist.md`) |
| Facets (tags) | Row under the header: "Tags" + tag chips only, multi-select, AND with category and search; selected first, then by count; 8 + "+N more"; count = rows left if added, 0 hidden; URL `tag` (`replace`), old `kind`/`source`/`refs`/`fav` ignored; "Clear filters". No derived chips: they describe the system |
| Chips | Filter chips (prompts and Library alike): outline sm; pressed `border-primary bg-primary/10 font-semibold` + `aria-pressed`; count `text-muted-foreground tabular-nums`, never opacity-dimmed |
| Card identity | Footer: category name + at most 3 badges (Template, Generator, refs; missing refs replaces refs); tag chips ≤ 3 + "+N" (clicking a tag adds it to the filter) |
| Hover-revealed actions | Per-item actions on `group-hover`/`group-focus-within`; state-bearing controls always visible; always visible on `(hover: none)` |
| Loading | Skeleton in final shape; bridge calls `Loader2` + status + elapsed + Cancel; no spinner < 300 ms |
| Empty state | `EmptyState`: tile, muted icon, `text-sm` semibold title, one-line hint, one action (`outline` if the header holds the primary) |
| Error | Panel: Alert destructive with what failed + what to do + Retry, input kept. Action: error toast, form keeps input |
| Validation | On submit, then on change; message under the field; focus first invalid; submit stays enabled; refused keystrokes say why (`aria-live`) |
| Optimistic update | Heart toggles at once; failure reverts + error toast |
| Multi-select | Checkbox per item, hover-revealed until one is ticked; sticky `SelectionBar` (secondary bulk actions `outline sm` before Delete selected, bar wraps); destructive = one confirm with count + up to 5 names; bulk result = one toast with counts, success clears the selection, failed/skipped stay selected; cleared when search, category or a tag filter changes |
| Ripple | Hosts: prompt card, Library row, sidebar nav item (incl. category rows), Settings popover row; not buttons, inputs, menu items, active/selected. Circle from the entry point, 380 ms `cubic-bezier(0.2,0,0,1)`, leave 200 ms; fill = host's hover token; `RippleLayer` `aria-hidden` under content; off under reduced motion |
| Connection status | Icon + text: Not connected `CircleDashed` · Connecting `Loader2` · Connected `CircleCheck` success · warning `TriangleAlert` · error `CircleX` |
| Destructive confirm | AlertDialog: title names the object, body states the consequence, Cancel focused + destructive verb |
| Unsaved changes | "Discard unsaved changes?" (Keep editing / Discard); `beforeunload` too |
| Copy | `CopyButton`: `Copy` → `Check` 2 s + toast "Copied"; denied → error toast |
| Field guidance | Hint under the label (`aria-describedby`); Example = `e.g. …` placeholder only while empty |
| Status announce | `aria-live="polite"`: counts ("9 of 24 prompts"), selection, favorites, bridge progress, health, connection |
| Disabled with reason | Visible reason nearby, not only a tooltip |

## Copy and accessibility
- Voice: short, neutral, sentence case; buttons are verbs; errors say what happened and what to do; no exclamation marks, no emoji.
- Nouns: prompt, template, variable, default, hint, example, category, tag, filter, Favorites, Generator, bridge, Claude CLI, Library, Sync, plugin, command, skill, MCP server, reference, Settings, connection, Supabase, Dictionary, domain, keyword, meaning, Core technical, call line. Favorites use the heart, never "star".
- WCAG 2.2 AA: text ≥ 4.5:1, controls/focus ≥ 3:1 against the worst-case backdrop, both themes and the fallback; no opacity-reduced text or icons; targets ≥ 24 px; focus not obscured by the sticky bar or tag filter row (2.4.11); motion off under reduced motion (2.3.3 good practice).
- Focus: `ring-2 ring-ring ring-offset-2 ring-offset-background` on buttons, toggles, links, rows; inputs `border-ring` + `ring-ring/20`. Dialogs trap focus, Esc closes, focus returns to the trigger.
- Meaning never by colour alone: pressed chip adds weight + border + `aria-pressed`; active nav `aria-current` + weight; "+N more" `aria-expanded`.
- Keys: `/` search, `Esc` clear/close, `Ctrl+S` save, `Ctrl+Enter` generator submit, `Ctrl+B` sidebar. Theme Light / Dark / System, persisted.

## Decision log
- 2026-12-02 · shadcn inset sidebar, Inter, Table, Command; `--warning`, `--success`, `--input` ≥ 3:1, solid ring · no new UI kit; faint borders failed 3:1
- 2026-12-02 · liquid glass: tinted backdrop, translucent tokens, blur only on panel, Login card, overlays; opaque fallback block · user decision (PTE S6, AC32); one blur layer for smooth scroll (E17). Builder retired; templates filled from the card dialog
- 2026-12-09 · six hue icon tokens; favorites `Heart`; hover ripple on cards, rows, nav items with the hover token · user decisions (UISET)
- 2026-12-10 · warm stone neutrals (hue 60) + ink-teal primary (215) + petrol/apricot/sage fields replace cool gray + blue + violet field · user: no AI slop; skill palette "Productivity Tool" (teal focus, warm accent) fits a personal writing store; hue/chroma only, L kept, so AA ratios hold
- 2026-12-10 · motion tokens in `src/styles/motion.css`, CSS + View Transitions, no motion library · transform/opacity only; RR `viewTransition` covers route changes; one place collapses under reduced motion
- 2026-12-10 · one elevation scale (0, 1, 2, 2w, C, 3, 4) with neutral-tinted shadow tokens · kit drifted (menus `shadow-md rounded-md` vs dialogs, Alert and EmptyState without highlight, SelectionBar without edge)
- 2026-12-10 · flat categories + free-form tags (AND chips) + derived facets · user decisions UIMF: multi-angle browsing; "Tags thay cây"; "Duyệt, AND" (ADR-0021)
- 2026-12-11 · tags describe use (one task + ≤ 2 domains from `shared/tags.ts`); filter row = tag chips only, derived facet chips (Template, From Generator, Uses Library, Favorites) removed, old params ignored · user TAGU: those chips "chỉ để cho project hiểu chứ user đâu quan tâm"; Favorites stays in nav