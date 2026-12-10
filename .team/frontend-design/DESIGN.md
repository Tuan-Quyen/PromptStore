# Design system

> Owner: **team-designer**. UI rules for every screen; per-item screens in `frontend-design/<slug>.md` (glass rollout + template editor: `prompts-template-editor.md`).
> **Budget:** ≤ 150 lines. Tables; no per-screen detail; change → rewrite in place.
> Basis: MVP + ui-refresh + glass (PTE-AC30–AC32). Stack: Tailwind v4 + shadcn/ui (Radix) + Lucide + Inter.
> Style: calm, dense liquid glass — frosted translucent surfaces over a softly tinted backdrop; cool-gray (hue 264), one blue accent (hue 258), coloured icons (Icon colours); no glows or emoji; motion = state changes + the hover ripple.

## Foundations
Colors (OKLCH) live in `src/index.css` `:root` (light) and `.dark`, exposed via `@theme inline`.
Ratios (light / dark) = worst case over the backdrop: base and each tint peak, incl. two tints overlapping; alpha composited in sRGB, WCAG 2.x. Blur ignored: it only averages toward the base, never past a peak.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--backdrop` | `0.975 0.008 258` | `0.165 0.012 264` | `body` background color (base of the page backdrop) |
| `--tint-1/2/3` | `0.8 0.1 258 / .55`, `0.82 0.08 300 / .45`, `0.86 0.07 195 / .45` | `0.42 0.12 258 / .5`, `0.4 0.1 300 / .4`, `0.42 0.08 195 / .35` | Three soft color fields: `body::before` fixed radial gradients (top-left, top-right, bottom-center), each fading to transparent at 70 % |
| `--sidebar` | `1 0 0 / .4` (veil) | `transparent` | Sidebar column, Login/404/error `main`; text on it: fg 13.8 / 10.8, muted 5.0 / 5.3, primary 5.1 / 5.9 |
| `--glass` (new) | `1 0 0 / .62` | `0.2 0.01 264 / .62` | Level-1 surfaces with blur: inset main panel, Login card. fg 15.3 / 14.2, muted 5.5 / 6.9 |
| `--card` | `1 0 0 / .5` | `1 0 0 / .05` | Level-2 surfaces inside a glass panel, no own blur: cards, panes, tables, Alerts, variable rows. fg 16.7 / 12.3, muted 6.0 / 6.0 |
| `--popover` | `1 0 0 / .86` | `0.23 0.01 264 / .86` | Overlays with blur: dialogs, menus, popovers, select lists, toasts. Over `bg-black/40`: fg 15.8 / 15.2, muted 5.7 / 7.4 |
| `--control` (new) | `1 0 0 / .55` | `0.12 0.01 264 / .35` | Input, textarea, select trigger, outline button fill. fg 16.8 / 15.8, muted (placeholder) 6.1 / 7.7 |
| `--background` | `1 0 0` | `0.185 0.006 264` | Opaque: ring offset, skip link, switch thumb, kbd only (no longer a page or panel fill) |
| `--foreground` (+ all `-foreground` text pairs) | `0.2 0.012 264` | `0.96 0.003 264` | Body text; ≥ 10.8 on every surface |
| `--muted-foreground` | `0.48 0.014 264` | `0.74 0.012 264` | Hints, meta, placeholders, labels of rows. Lowest: light 4.9 on hover tint, dark 5.2 on muted fill |
| `--muted` | `0.94 0.008 264` (used `/50`) | `1 0 0 / .1` (used `/50`) | Code/excerpt fill; muted text on it 5.7 / 5.2, warning 5.5 / 7.1 |
| `--secondary` / `--accent` | `0.2 0.02 264 / .06` | `1 0 0 / .08` | Secondary buttons, hover rows, selected row, skeleton (tint, not a fill) |
| `--sidebar-accent` | `1 0 0 / .7` | `1 0 0 / .07` | Nav hover, ripple fill and active (active adds `shadow-xs`, `font-medium`; icon keeps its colour); fg 15.9 / 8.8, primary 5.8 / 4.7 |
| `--primary` / `--ring` / `--sidebar-primary` / `--sidebar-ring` | `0.48 0.15 258` | `0.77 0.12 258` | The one primary button, focus ring, selected card border, links. Text/ring ≥ 5.1 / 4.7 |
| `--primary-foreground` (+ sidebar) | `0.99 0 0` | `0.17 0.02 264` | On primary: 6.5 / 9.2 |
| `--sidebar-foreground` | `0.36 0.014 264` | `0.82 0.01 264` | Nav text: 8.3 / 7.0 |
| `--border` / `--sidebar-border` | `0.2 0.02 264 / .1` / `1 0 0 / .55` | `1 0 0 / .1` / `1 0 0 / .1` | Decorative 1 px surface edges (not a control boundary) |
| `--glass-edge` (new) | `1 0 0 / .75` | `1 0 0 / .08` | 1 px top inner highlight: `--inset-shadow-glass: inset 0 1px 0 var(--glass-edge)` in `@theme inline` → `inset-shadow-glass` |
| `--input` | `0.58 0.012 264` | `0.58 0.01 264` | Control borders: ≥ 3.6 / 3.2 on every surface |
| `--destructive` / `-foreground` | `0.54 0.2 27.3` / `1 0 0` | `0.7 0.18 25.3` / `0.185 0.006 264` | Delete, field errors: text ≥ 4.7 / 4.8; button 5.6 / 6.4 |
| `--warning` / `-foreground` | `0.5 0.13 49` / `0.987 0.021 95.3` | `0.837 0.164 84.4` / `0.279 0.074 45.6` | Missing refs, unfilled vars: text ≥ 4.7 / 7.5; badge fill 6.1 / 9.0 |
| `--success` | `0.49 0.13 150.1` | `0.8 0.182 151.7` | Health `ok`: ≥ 5.0 / 7.9 |
| `--radius` | `0.5rem` | same | `rounded-md` controls, `rounded-lg` cards/panes, `rounded-xl` inset panel |
| shadow | `shadow-xs` + `inset-shadow-glass` cards, controls; `shadow-sm` inset panel, Login card, card hover; `shadow-lg` overlays | same | No colored shadows |
| font | sans Inter Variable (self-hosted) → system; mono `ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas` | same | Mono for prompt content, variable names, defaults, refs, JSON |
| type | xs 12/16 meta · sm 14/20 UI default · base 16/24 preview · xl 20/28 semibold H1 (one per screen) | same | No size above `text-xl`; changing numbers `tabular-nums` |
| space / size | page `p-6`, header `px-6 py-3 min-h-16`, card `p-4`, `gap-4`; sidebar `w-64`, rail `w-12`, icon `size-4`, icon button `size-8/9` | same | Targets ≥ 24 × 24 |
| motion | 150 ms ease-out: hover colors, reveal, dialog fade/zoom, sidebar collapse; ripple 380 ms, status icon 200 ms (Patterns) | same | Off under `prefers-reduced-motion` |

## Icon colours
Tokens in `:root` / `.dark` (unchanged in the opaque fallback), exposed as `--color-icon-*` → `text-icon-<hue>` on the `svg`. Non-text contrast ≥ 3:1 (est. Y ≈ L³, worst backdrop as above; qa confirms in devtools): light ≥ 4.3 (amber 3.8) on the veil over two tint peaks; dark ≥ 5 at rest, ≥ 3.4 on nav hover over a tint peak.

| Token | Light | Dark | Icons |
|---|---|---|---|
| `--icon-blue` | `0.52 0.15 258` | `0.8 0.11 258` | All prompts `FileText`, Copy, Settings, command `SquareSlash` |
| `--icon-violet` | `0.52 0.17 300` | `0.8 0.12 300` | Library, plugin `Package` |
| `--icon-pink` | `0.52 0.17 355` | `0.8 0.12 355` | Favorites and favorite toggle `Heart` |
| `--icon-amber` | `0.55 0.12 75` | `0.82 0.13 80` | Category `Folder`, Edit `Pencil`, skill `BookOpen` |
| `--icon-teal` | `0.52 0.09 190` | `0.8 0.1 190` | Inbox, Bridge `Cable`, MCP `Plug` |
| `--icon-green` | `0.52 0.13 140` | `0.8 0.13 140` | Generator `Bot`, Generator history `History`, Supabase `Database` |
- Not recoloured: icons in filled buttons, badges, Alerts, status (success / warning / destructive); Delete `Trash2` = destructive; More, chevrons, Sign out, ThemeToggle = muted; disabled = kit opacity.
- Heart: unpressed outline muted, hover pink; pressed `fill-current text-icon-pink` + `aria-pressed` (shape carries the state). Never `Star` for favorites.

## Glass rules
| Rule | Detail |
|---|---|
| Layers | Backdrop (body + tints) → level 1 `bg-glass backdrop-blur-xl backdrop-saturate-150` (24 px) → level 2 `bg-card`, no blur. Overlays: `bg-popover backdrop-blur-2xl backdrop-saturate-150` (40 px) |
| Blur budget | At most one blurred layer between any text and the backdrop, plus one overlay on top. Never `backdrop-blur` on cards, rows, inputs, chips or sidebar (E17 scroll cost) |
| Who blurs | `SidebarInset` (replace `bg-background`), Login card, `DialogContent`, `AlertDialogContent`, `PopoverContent`, `DropdownMenuContent`/`SubContent`, `SelectContent`, Sonner toast (`toastOptions.classNames.toast`) |
| Edges | Every glass surface: `border` (token `--border`) + `inset-shadow-glass`; inset panel border `md:border-sidebar-border` |
| Shell | `sidebar.tsx` wrapper drops `has-data-[variant=inset]:bg-sidebar` (backdrop shows once); sidebar column = `bg-sidebar` veil; nav active `data-[active=true]:bg-sidebar-accent data-[active=true]:shadow-xs` both themes |
| Overlay scrim | `bg-black/40` (was `/50`), no blur (contrast was computed with `/40`) |
| Controls | `Input`, `Textarea`, `SelectTrigger`: `bg-transparent dark:bg-transparent` → `bg-control`; outline Button `bg-background … dark:bg-transparent` → `bg-control` |
| Opaque elements | Tooltip (`bg-foreground`), primary/destructive buttons, switch thumb, kbd, badges' text — unchanged |
| Fallback (AC32) | One token block, repeated in `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` and `@media (prefers-reduced-transparency: reduce)`, for `:root` and `.dark`; layout unchanged |
| Fallback light | `--tint-*: transparent`; `--sidebar 0.965 0.006 264`; `--glass 0.995 0.002 264`; `--card`, `--popover`, `--control`, `--sidebar-accent` `1 0 0`. Lowest: muted 5.7, input 4.2 |
| Fallback dark | `--tint-*: transparent`; `--sidebar 0.165 0.012 264`; `--glass 0.195 0.008 264`; `--card 0.225 0.008 264`; `--popover`, `--sidebar-accent` `0.235 0.008 264`; `--control 0.18 0.008 264`. Lowest: muted 6.4, input 4.0 |
| Performance check | 1440 × 900, list with 60+ cards, scroll: no frame > 50 ms in Chrome Performance; if it fails, inset panel blur → `backdrop-blur-lg`, never lighter tokens |

## Components
| Component | Source | Variants | Notes |
|---|---|---|---|
| Button | `ui/button.tsx` | default, secondary, outline, ghost, destructive, link; xs, sm, default, lg, icon* | One `default` per screen; repeated row/card actions `secondary`/`ghost`; loading = verb-ing label + `disabled` + `aria-busy` |
| Input, Textarea, Select, Label | `ui/` | — | `bg-control border-input`; focus `border-ring` + `ring-[3px] ring-ring/20`; label always visible; counter from 80 % `text-xs tabular-nums` |
| Form | `ui/form.tsx` (RHF + Zod) | — | `FormMessage` under field; `aria-invalid` + `aria-describedby` |
| Switch, ToggleGroup | `ui/` | chip = outline | Selected chip `border-primary bg-primary/10 font-semibold`; arrow keys |
| Checkbox | `ui/checkbox.tsx` (shadcn, Radix; new) | tri-state | Multi-select; 16 px box in a 24 px hit area; `aria-checked="mixed"` for select all |
| Command | `ui/command.tsx` | grouped | LibraryPicker; disabled rows keep a visible reason |
| Card | `ui/card.tsx` | — | `rounded-lg border bg-card shadow-xs inset-shadow-glass`; interactive hover `border-foreground/20 shadow-sm` |
| Badge | `ui/badge.tsx` | secondary, outline, warning outline + icon | `rounded-md`; Template = outline + `Braces` |
| Dialog, AlertDialog | `ui/` | destructive confirm | Glass overlay (Glass rules); focus starts on Cancel for destructive |
| DropdownMenu, Popover, Select list, Toaster | `ui/`, `ui/sonner.tsx` | — | Glass overlay; toasts bottom-right, max 3, success 4 s, error 8 s |
| Tooltip, Kbd | `ui/` | — | Opaque; tooltips only repeat a visible or aria label |
| Skeleton | `ui/skeleton.tsx` | — | Final shape; `bg-accent` tint |
| Alert | `ui/alert.tsx` | default, destructive, warning | `bg-card`, border `/40` of its color |
| Sidebar | `ui/sidebar.tsx` | `inset`, `collapsible="icon"` | Veil column + glass inset panel; active `aria-current`; `Ctrl+B` |
| Table | `ui/table.tsx` | — | In `rounded-lg border bg-card shadow-xs` wrapper; head `bg-muted/50 text-xs` |
| PageHeader | `src/app/PageHeader.tsx` | `title`, `description?`, `leading?`, `actions?` | Every protected screen's H1 row |
| Icons | `lucide-react` | 16 px, `aria-hidden` | Colour per Icon colours; icon-only buttons need `aria-label`; no `Sparkles`/`WandSparkles` |
| App components | `src/components/` | EmptyState, ErrorState, CopyButton, FavoriteToggle, HealthBadge, ThemeToggle, MarkdownPreview, LibraryPicker, RefChip, RippleLayer, SelectionBar, ConnectionStatus | Split panes are layout classes |

## Layout
- Desktop only, verified at 1024 × 768 and 1440 × 900; no horizontal page scroll; every grid track `minmax(0,…)`.
- Shell: transparent wrapper over the backdrop; sidebar 256 px (rail 48 px) on the veil; main = glass inset panel `m-2 rounded-xl border shadow-sm`, height `100svh − 1rem`, scrolls inside; headers stay when the body is the `min-h-0 flex-1 overflow-y-auto` scroller.
- Header: `PageHeader` `min-h-16 border-b px-6 py-3`; H1 + optional description left, actions right (primary last); wraps actions to a second line when narrow.
- Editor: responsive to 375 px, no fixed heights, one scroller; Details card, then Template config split variables | content 2fr/3fr at `@2xl/editor`, stacked below; Preview below, or right `22rem` at `@5xl`, flowing (see `prompts-editor-layout.md`).
- Two-pane screens (QuickUse dialog, Generator result, Library): equal columns, each pane scrolls, right pane `border-l`, no extra tint.
- Card grid: `grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4` → 2 columns at 1024, 3 at 1440.
- Reading columns (generator idea/session): `mx-auto max-w-[720px]`; Inbox `max-w-4xl`. Login, 404: centered on the veil.
- Navigation: sidebar groups "Prompts" and "Tools"; Back restores the last list URL; route change focuses the H1; first Tab stop "Skip to content".

## Patterns
| Pattern | Rule |
|---|---|
| Hierarchy | Backdrop < glass panel < card by translucency + edge highlight; one strong element per card (title semibold) |
| Hover-revealed actions | Per-item actions show on `group-hover`/`group-focus-within` (opacity); state-bearing controls always visible; always visible on `(hover: none)` |
| Loading | Skeleton in final shape; bridge calls `Loader2` + status + elapsed (`tabular-nums`) + Cancel; no spinner < 300 ms |
| Empty state | `EmptyState`: 40 px bordered tile, muted icon, `text-sm` semibold title, one-line hint, one action (`outline` if the header holds the primary) |
| Error | Panel: Alert destructive with what failed + what to do + Retry, input kept. Action: error toast, form keeps input |
| Validation | On submit, then on change; message under the field; focus first invalid field; submit stays enabled. Refused keystrokes keep the old value and say why (`aria-live="polite"`) |
| Optimistic update | Heart toggles at once; failure reverts + error toast |
| Multi-select | Checkbox per item, hover-revealed until one is ticked; sticky `SelectionBar` (count, tri-state select all, Clear, Delete selected); one confirm with count + up to 5 names; partial failure keeps the failed items selected |
| Ripple hosts | Prompt card, Library row, sidebar nav item (incl. categories, Settings), Settings popover row. Not buttons, inputs, menu items, active or selected items. Mouse/pen `pointerenter` only, never touch or focus |
| Ripple motion | Circle from the entry point, scale 0 → farthest corner, 380 ms `cubic-bezier(0.2,0,0,1)`, held while hovered; `pointerleave` → opacity 0 in 200 ms ease-out; one per host; `transform`/`opacity` only |
| Ripple layer | `RippleLayer`: `span` `aria-hidden pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]` under the content; host `relative isolate`, never `overflow-hidden` (clips the card focus ring) |
| Ripple fill | The host's existing hover token (`--accent` cards and rows, `--sidebar-accent` nav), so text contrast is the checked hover value; `prefers-reduced-motion: reduce` → no ripple, static hover fill |
| Connection status | `ConnectionStatus`, icon + text: Not connected `CircleDashed` muted · Connecting `Loader2` spin · Connected `CircleCheck` success (scale 0.8 → 1, 200 ms) · warning `TriangleAlert` · error `CircleX` destructive |
| Destructive confirm | AlertDialog: title names the object, body states the consequence, Cancel (focused) + destructive verb |
| Unsaved changes | Dirty editor or result → "Discard unsaved changes?" (Keep editing / Discard); `beforeunload` too |
| Copy | `CopyButton`: `Copy` → `Check` 2 s + toast "Copied"; denied → error toast |
| Field guidance | Hint = helper line under the label (`aria-describedby`); Example = `e.g. …` placeholder only while empty; never copied |
| Status announce | `aria-live="polite"` for counts, selection, favorite changes, bridge progress, unfilled-variable warning, health, connection status |
| Disabled with reason | Visible reason nearby, not only a tooltip |

## Copy and accessibility
- Voice: short, neutral, sentence case; buttons are verbs; errors say what happened and what to do; no exclamation marks, no emoji.
- Product nouns: "prompt", "template", "variable", "default", "hint", "example", "category", "Favorites", "Generator", "bridge", "Claude CLI", "Library", "Sync", "plugin", "command", "skill", "MCP server", "reference", "Settings", "connection", "Supabase". ("Builder" is retired; favorites use the heart, never "star".)
- WCAG 2.2 AA: text ≥ 4.5:1 and controls/focus ≥ 3:1 against the worst-case backdrop behind each surface, both themes and the fallback (values above); no opacity-reduced text; targets ≥ 24 px; focus not obscured (2.4.11).
- Focus: `ring-2 ring-ring ring-offset-2 ring-offset-background` on buttons, toggles, links, rows; inputs `border-ring` + `ring-ring/20`.
- Every input has a visible `Label`; repeated fields get unique names via `sr-only` suffix ("Hint for city"); icon-only buttons name the object.
- Dialogs trap focus, close on Esc, return focus to the trigger. Menus and chip groups use arrow keys.
- Meaning never by color alone: icon + text for warnings and health; selected chip adds weight and border; active nav adds `aria-current` + weight.
- Keys: `/` search, `Esc` clear/close, `Ctrl+S` save, `Ctrl+Enter` submit in generator, `Ctrl+B` sidebar. Theme Light / Dark / System, persisted.

## Decision log
- 2026-12-02 · cool-gray neutrals (hue 264) + one blue accent (hue 258), Inter self-hosted, shadcn inset sidebar · polished, non-generic, no new UI kit
- 2026-12-02 · `--warning`, `--success` tokens and Alert warning variant · unfilled variables and health states
- 2026-12-02 · shadcn Table for history, Command for the Library picker · semantics and keyboard come from the kit
- 2026-12-02 · `--input` ≥ 3:1 and solid focus ring · faint borders and `ring-ring/50` failed 3:1
- 2026-12-02 · liquid glass on every screen: tinted radial backdrop, translucent tokens, blur only on the inset panel, Login card and overlays · user decision (PTE S6); supersedes "no gradients/blur" (UIR-AC4) for this aspect only
- 2026-12-02 · text tokens darkened (light) / lightened (dark) and `--input` 0.58 · keep ≥ 4.5 / 3:1 over the darkest tint peak under translucent surfaces
- 2026-12-02 · one fallback token block for no `backdrop-filter` and `prefers-reduced-transparency` · same layout, opaque fills of the same hue (PTE-AC32)
- 2026-12-02 · cards, rows and inputs translucent without own blur · frosted look from the parent panel, one blur layer, smooth scroll (PTE-E17)
- 2026-12-02 · Builder page retired; templates filled from the card dialog, edited in the editor's Template config · user decision (prompts-template-editor)
- 2026-12-09 · six hue-named icon tokens mapped per icon, active nav icon keeps its colour; favorites `Star` → `Heart` · user decisions (UISET); few tokens, meaning stays in text, weight and `aria-current`
- 2026-12-09 · hover ripple on cards, rows, nav items only, fill = existing hover token · user decision (UISET); no new colour to check, buttons keep plain hover