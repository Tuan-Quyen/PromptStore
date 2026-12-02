# ui-refresh — frontend design

Follows: `frontend-design/DESIGN.md`

> **Budget:** ≤ 150 lines. Visual-only refresh: no route, data, copy-of-record, role, accessible name or `data-testid` changes. Priority: **M** = must (this pass), **S** = should (same pass if it fits; skip, never half-do).

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin | Scan the prompt grid, copy or open a prompt | daily |
| Admin | Fill a template, edit a prompt, generate one from an idea | weekly |
| Admin | Sync and browse the Library, clear the Inbox, review Generator history | weekly |

## Flows
- FL0 every flow, state and keyboard path stays as built; only classes, tokens, the font, header layout and button variants change.
- Build order: P1 tokens + font (T*) → P2 shared kit and shell (K*, SH*) → P3 screens (one row group each) → P4 checks (V*). Each row is independent after P2.

## Screens
| Screen | Route | Primary action (the one `default` Button) | Covers ACs |
|---|---|---|---|
| Shell (sidebar + inset panel) | all protected | none | UIR-AC1–AC4 |
| Prompt list (All, Favorites, category) | `/prompts` | New prompt | UIR-AC1–AC5 |
| Prompt editor | `/prompts/new`, `/prompts/:id` | Save prompt | UIR-AC1–AC5 |
| Builder | `/prompts/:id/build` | Copy | UIR-AC1–AC5 |
| Library (list, detail, picker dialog) | `/library` | Sync (only primary on the page) | UIR-AC1–AC5 |
| Inbox | `/inbox` | Save all (n) when ≥ 2 drafts, else the single draft's Save | UIR-AC1–AC5 |
| Generator idea | `/generator` | Analyze idea | UIR-AC1–AC5 |
| Generator session: idea, clarify, progress | `/generator/:sessionId` | Analyze idea / Continue | UIR-AC1–AC5 |
| Generator result | `/generator/:sessionId` | Save to store | UIR-AC1–AC5 |
| Generator history | `/generator/history` | New session | UIR-AC1–AC5 |
| Login | `/login` | Sign in | UIR-AC1–AC5 |
| Not found, config error, error boundary | `*` | Go to prompts | UIR-AC1–AC4 |

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| Prompt list | K6 EmptyState; header keeps the primary, empty-state copy of it becomes `outline` (K9b) | 6 Skeleton `h-44 rounded-lg` in GRID | P1 card grid + count `tabular-nums` | n/a | K7 ErrorState | RequireAdmin → /login (unchanged) |
| Editor / Builder | Builder "No variables" K6 | skeleton fields (unchanged shapes) | split panes E1/B1 | FormMessage under field (unchanged) | K7 | unchanged |
| Library | K6 "Nothing synced yet" + Sync | ListSkeleton; detail "Loading…" → 3 Skeleton rows `h-5` + sr-only text kept (S) | L1–L3 | n/a | K7 + warning Alert | unchanged |
| Inbox | K6 | "Loading inbox…" stays as sr-only text + 3 Skeleton `h-24 rounded-lg` (S) | I1 | n/a | K7 | unchanged |
| Generator | "No items selected." muted | BridgeProgress card G4 | G1–G6 | FormMessage | TurnErrorAlert (K7 style) | health Alert (unchanged) |
| History | K6 + New session | 5 Skeleton `h-12` → wrap in H1 container | H1 table | n/a | K7 | unchanged |
| Login | n/a | button "Signing in…" | redirect | FormMessage | destructive Alert | other account → signed out (unchanged) |

## Layout
| Screen | 1024 × 768 | 1440 × 900 |
|---|---|---|
| Shell | Inset panel `m-2`, sidebar 256 px (rail 48 px); panel = viewport − 16 px, scrolls inside (SH2) | same; content fills panel, no max width |
| Prompt list | panel ≈ 752 px → 2 card columns | 3 columns (4 when sidebar collapsed) |
| Editor / Builder / Result | 2 equal panes, each scrolls (`lg:` = 1024 applies) | same |
| Library | list + detail 2 columns | same |
| Generator idea / session, Inbox | centered column `max-w-[720px]` (Inbox `max-w-4xl`) | same, centered |
| Login, 404 | centered card `max-w-sm` on `bg-sidebar` canvas | same |

## Components
- Reuse: everything in DESIGN.md Components; no new UI kit. New dependency: `@fontsource-variable/inter` (self-hosted woff2, no CDN). New file (S): shadcn `kbd` (`npx shadcn@latest add kbd` → `src/components/ui/kbd.tsx`).

| ID | Pri | Where | Change |
|---|---|---|---|
| T1 | M | `src/index.css` `:root`, `.dark` | Replace every color value with DESIGN.md Foundations; keep all token names; `--radius` stays `0.5rem` |
| T2 | M | `src/index.css`, `src/main.tsx` | Add `@theme { --font-sans: "Inter Variable", ui-sans-serif, system-ui, sans-serif; --font-mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace; }`; `import '@fontsource-variable/inter'` in `main.tsx` above `./index.css` |
| T3 | M | `src/index.css` `@layer base` | `* { @apply border-border outline-ring; }` (drop `/50`); `body { @apply bg-background text-foreground antialiased; }` |
| K1 | M | `src/components/ui/*`, `LibraryList.tsx`, `RefChip.tsx` | Focus: `focus-visible:ring-[3px] focus-visible:ring-ring/50` → `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background` |
| K1b | M | `ui/input.tsx`, `ui/textarea.tsx`, `ui/select.tsx` trigger | Focus: keep `focus-visible:border-ring`, ring becomes `focus-visible:ring-[3px] focus-visible:ring-ring/20` (the border carries the 3:1) |
| K2 | M | `ui/button.tsx` default, destructive | default `bg-primary text-primary-foreground shadow-xs hover:bg-primary/90`; destructive `bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90` (drop `text-white`, `dark:bg-destructive/60`) |
| K2b | M | `ui/button.tsx` outline | `border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-transparent dark:hover:bg-accent` (drop `dark:border-input`, `dark:bg-input/30`, `dark:hover:bg-input/50`) |
| K3 | M | `ui/input.tsx`, `ui/textarea.tsx`, `ui/select.tsx` | Remove `dark:bg-input/30` and `dark:hover:bg-input/50` (→ `dark:bg-transparent`); border stays `border-input` (now ≥ 3:1) |
| K4 | M | `ui/card.tsx` `Card` | `rounded-xl … shadow-sm` → `rounded-lg border bg-card text-card-foreground shadow-xs` |
| K5 | S | `ui/badge.tsx` base; `ui/dialog.tsx`, `ui/alert-dialog.tsx` content | Badge `rounded-full` → `rounded-md`. Dialog contents `bg-background` → `bg-popover text-popover-foreground` |
| K6 | M | `src/components/EmptyState.tsx` | Root `flex flex-col items-center gap-3 px-4 py-16 text-center`; icon tile `div.grid size-10 place-items-center rounded-lg border bg-card shadow-xs` holding the icon `size-5 text-muted-foreground` |
| K6b | M | `src/components/EmptyState.tsx` | Title `h2.text-sm font-semibold`; hint `max-w-sm text-sm text-muted-foreground`; action wrapper `mt-1` |
| K7 | S | `ui/alert.tsx` variants | destructive add `border-destructive/40`; warning add `border-warning/40` (text colors unchanged) |
| K8 | M | `ui/sidebar.tsx` `sidebarMenuButtonVariants` | Active: `data-[active=true]:bg-sidebar-accent` → `data-[active=true]:bg-background data-[active=true]:shadow-xs dark:data-[active=true]:bg-sidebar-accent data-[active=true]:[&>svg]:text-primary`; keep `font-medium` |
| K8b | M | `ui/sidebar.tsx` `SidebarGroupLabel` | `text-sidebar-foreground/70` → `text-muted-foreground` (70 % opacity text is not a checked token) |
| K9 | M | `RefineChat.tsx`, `InboxPage.tsx` | One primary per screen: RefineChat Send → `variant="secondary"`; Inbox card Save → `secondary` when Save all shows (≥ 2 drafts), else `default`; Discard → `ghost` |
| K9b | M | `PromptListPage.tsx` empty states | "New prompt" inside EmptyState → `variant="outline"` (the header already holds the primary) |
| K10 | M | counters, times, elapsed | Add `tabular-nums` to: list counts, Library "Last synced", History time cell, BridgeProgress and Sync elapsed, IdeaPage character count, editor counters |
| SH1 | M | `src/app/Layout.tsx` | `<Sidebar variant="inset" collapsible="icon">`. Brand tile before the "Prompt Store" span: `span.grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background` holding `SquareTerminal` `size-4` `aria-hidden` |
| SH2 | M | `Layout.tsx` `SidebarInset` | className `outline-none md:h-[calc(100svh-1rem)] md:overflow-y-auto md:border md:border-sidebar-border` (panel is rounded + shadow by the inset variant; pages with `min-h-0 flex-1 overflow-y-auto` bodies now keep the header fixed) |
| SH3 | S | `Layout.tsx` `SidebarFooter` | `border-t border-sidebar-border pt-2`; email `text-xs text-muted-foreground` (unchanged) |
| SH4 | M | `src/app/PageHeader.tsx` props | Add `description?: ReactNode`, `leading?: ReactNode` (both optional; existing calls unchanged) |
| SH4b | M | `PageHeader.tsx` markup | `header.flex min-h-16 shrink-0 items-center justify-between gap-4 border-b px-6 py-3` → left `div.flex min-w-0 items-center gap-3` = `leading` + `div.min-w-0` → right `div.flex shrink-0 items-center gap-2` = actions |
| SH4c | M | `PageHeader.tsx` text | h1 `truncate text-xl leading-7 font-semibold tracking-tight outline-none` with `tabIndex={-1}`; description `p.truncate text-sm text-muted-foreground` |
| P1 | M | `PromptCard.tsx` | Card `group/card relative min-w-0 gap-3 p-4 transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-sm` (drop `shadow-none`, `hover:bg-accent/50`). Title `h2.min-w-0 text-sm leading-5 font-semibold` (keep link, `after:inset-0`, ring) |
| P2 | M | `PromptCard.tsx` Copy, More | Add `opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100` |
| P2b | M | `PromptCard.tsx` FavoriteToggle | Same classes as P2 plus `aria-pressed:opacity-100` (a starred star always shows). Tab still reaches all three buttons in today's order |
| P3 | M | `PromptCard.tsx` body | Description `line-clamp-2 text-sm text-muted-foreground`. Excerpt `line-clamp-3 rounded-md border border-border/60 bg-muted/50 px-2.5 py-2 font-mono text-xs leading-5 text-muted-foreground whitespace-pre-wrap` (keep `font-mono`: test) |
| P4 | M | `PromptCard.tsx` meta row | Row `flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground`. Category: no Badge; `span.inline-flex min-w-0 items-center gap-1` = `Folder` `size-3.5` `aria-hidden` + `span.truncate` name |
| P4b | M | `PromptCard.tsx` badges, menu | Template: `Badge variant="outline"` with `Braces` icon. Missing badge unchanged. Menu "Use template" icon `WandSparkles` → `Braces` |
| P5 | S | `PromptSearch.tsx` | `Search` icon `pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground`, input `pl-8`; empty field shows `Kbd` "/" (`aria-hidden`) at `absolute top-1/2 right-2 -translate-y-1/2` |
| P6 | M | `PromptListPage.tsx` | Count `mb-4 text-sm text-muted-foreground tabular-nums`; Skeleton `h-44 rounded-lg` |
| E1 | M | `PromptEditor.tsx` header | Use `PageHeader` (title as now, `leading` = existing Back button, `actions` = Copy, Delete, Save) instead of the hand-built header. Delete: `variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive"` |
| E2 | M | `PromptEditor.tsx` panes | Preview section keeps `lg:border-l`, no tint. Content textarea `font-mono text-sm leading-6`. Variable chips `rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs` |
| B1 | M | `BuilderPage.tsx` | Header → `PageHeader` (`leading` Back; title row keeps the Template Badge → `outline` + `Braces`); panes as E2; skeleton/empty/error branches unchanged except K6/K7 |
| L1 | M | `LibraryPage.tsx` | Detail pane `rounded-lg border bg-card shadow-xs`; search gets P5 icon + kbd (S), `max-w-md` stays; "Last synced" `tabular-nums` |
| L2 | M | `LibraryList.tsx` | Row `rounded-md px-3 py-2 hover:bg-accent/60`; selected `bg-accent shadow-xs ring-1 ring-border`; section `h2.mb-1 px-3 text-xs font-medium text-muted-foreground`; plugin children list `ml-7 border-l pl-2` unchanged |
| L3 | S | `LibraryDetail.tsx`, `LibraryPicker.tsx` | Detail `dt` `text-xs font-medium text-muted-foreground`; `pre` `rounded-md border bg-muted/50 px-3 py-2 text-xs leading-5`. Picker check icon `text-primary` |
| I1 | M | `InboxPage.tsx` | Card title `text-sm font-semibold`; category as P4 meta span; `summary` `cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground`; `pre` `rounded-md border bg-muted/50 p-3 font-mono text-xs leading-5`; K9 variants |
| G1 | M | `IdeaPage.tsx` | Replace the inline h1 row with `PageHeader title="Generate with Claude"` + action History `Button asChild variant="outline" size="sm"` with `History` icon; body `mx-auto w-full max-w-[720px] p-6` |
| G2 | S | `IdeaPage.tsx` form | Form inside `rounded-lg border bg-card p-6 shadow-xs space-y-6`; submit row `flex justify-end border-t pt-4` |
| G3 | M | `SessionPage.tsx` `Heading` | Same `PageHeader` as G1; content wrappers keep `max-w-[720px]` |
| G4 | S | `BridgeProgress.tsx`, `SessionPage` idea section | Keep `rounded-lg border bg-card p-4`, add `shadow-xs`; elapsed `tabular-nums` |
| G5 | S | `ClarifyQuestion.tsx` `ToggleGroupItem` | Selected `data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:font-semibold data-[state=on]:text-foreground` (border + weight + fill, not color alone) |
| G6 | M | `ResultView.tsx` | h1 `text-xl leading-7 font-semibold tracking-tight` (was `text-2xl`); Preview and Library items sections `rounded-lg border bg-card shadow-xs`; RefineChat box `rounded-lg` |
| H1 | M | `HistoryPage.tsx` | Wrap `Table` in `div.overflow-hidden rounded-lg border bg-card shadow-xs`; header row `bg-muted/50`, `TableHead` `h-10 text-xs font-medium text-muted-foreground`; first/last cells `px-4`; time cell `tabular-nums` |
| A1 | M | `LoginPage.tsx` | `main` add `bg-sidebar`; above the card: `div.mb-6 flex items-center gap-2` with SH1 brand tile + `span.text-sm font-semibold` "Prompt Store" (`main` becomes `flex-col`); Card `w-full max-w-sm shadow-sm`; add `CardDescription` |
| A2 | S | `NotFound.tsx`, `ConfigErrorScreen.tsx`, `ErrorBoundary.tsx` | `main` add `bg-sidebar`; NotFound adds K6-style tile with `FileQuestion` above the h1 |
| V1 | M | `npm run check` | typecheck + lint + all tests pass, no test edited for roles/names (UIR-AC5) |
| V2 | M | grep `src/` | 0 hits for `gradient`, `backdrop-blur`, `Sparkles`, `ring-ring/50`, `bg-input/30`, `shadow-none` (UIR-AC2, AC4) |
| V3 | M | browser, light + dark | Every route above at 1024×768 and 1440×900: `document.documentElement.scrollWidth === innerWidth`, no control clipped, panes scroll (UIR-AC3) |
| V4 | M | browser devtools contrast | Spot-check muted text on `bg-sidebar`, `bg-muted/50` excerpt, warning badge on card, focus ring on primary button, both themes (UIR-AC2) |

## Copy
| Place | Text |
|---|---|
| PageHeader description, All prompts (S) | Search, copy and edit your saved prompts. |
| PageHeader description, Favorites (S) | Starred prompts, newest first. |
| PageHeader description, Library (S) | Plugins, skills and MCP servers from your Claude Code install. |
| PageHeader description, Generator (S) | Turn an idea into one prompt that names your Library items. |
| PageHeader description, Generator history (S) | Resume or delete past Generator sessions. |
| Login CardDescription | Admin access only. |
| Rule | If a new description makes an existing test query ambiguous, drop that description; never edit the test |

## Decision log
- 2026-12-02 · shadcn inset sidebar variant + bounded scroll panel · gives the shell a canvas/surface hierarchy with the kit's own variant, and keeps page headers in view
- 2026-12-02 · card actions revealed on hover/focus, starred star always visible · cuts the 3-icon noise per card while keeping keyboard and state access
- 2026-12-02 · category shown as meta text, Template as outline badge with icon · two identical badges read as noise; different weights show different meaning
- 2026-12-02 · no tint on preview panes · warning highlight on a tinted pane drops below 4.5:1
- 2026-12-02 · no fade on the card excerpt (line-clamp only) · a fade needs a gradient (UIR-AC4)
