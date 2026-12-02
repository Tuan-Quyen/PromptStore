# prompts-quick-use — frontend design

Follows: `frontend-design/DESIGN.md`, `frontend-design/ui-refresh.md` (P1–P4 card classes stay unless changed here)

> **Budget:** ≤ 80 lines. Template = `prompt.is_template && parseTemplate(prompt.content).length > 0` (`builder/template.ts:parseTemplate`); else "plain". List rows already carry full `content` (`prompts/api.ts:LIST_COLUMNS`): no fetch, no loading state.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin | Copy a saved prompt from the grid in one click | daily |
| Admin | Fill a template's variables and copy the result without leaving the grid | daily |

## Flows
- FL1 plain: click card / Tab to card + Enter or Space → `content` on clipboard → success toast `copiedMessage(missing)`; no navigation, focus stays on the card. Error: clipboard denied → existing error toast. Retry: click again.
- FL2 template: activate card → QuickUse dialog, focus in first field → type → live preview → Copy → rendered text on clipboard, toast, dialog closes, focus → card.
- FL2 Cancel / Esc / X / overlay click → closes, clipboard untouched, focus → card. Error: clipboard denied → error toast, dialog stays open with values, focus stays on Copy. Retry: Copy again.
- FL3 edit: More (…) > Edit → `/prompts/:id` (unchanged); More > Use template → `/prompts/:id/build` (unchanged). Star, Copy icon and More sit above the activator (`relative z-10`) and never trigger it.
- FL4 (S) dialog "Open in Builder" → `/prompts/:id/build`; values typed in the dialog are not carried over.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| Prompt card (in list grid) | `/prompts` (+ Favorites, category) | Card surface = copy (plain) / open QuickUse (template) | PQU-AC1, AC2, AC5, E1 |
| QuickUse dialog | overlay on `/prompts` | Copy (the one `default` Button) | PQU-AC2, AC3, AC4, E1, E2 |

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| Card | `is_template` with 0 variables → behaves as plain (AC1) | n/a (instant; no spinner < 300 ms) | success toast; card unchanged | n/a | clipboard denied/missing → existing error toast | = system error; route guard unchanged |
| QuickUse | never opens with 0 variables | n/a | toast, dialog closes, focus → card | none; unfilled vars: TemplatePreview warning Alert + dashed `mark` (E2); Copy `disabled` only when `rendered.trim() === ''`, reason = that Alert | error toast; dialog open, values kept | as card |

## Layout (desktop only, 1024 × 768 and 1440 × 900)
| Element | Classes / structure |
|---|---|
| Card | P1 classes + `cursor-pointer`. Rest of the card unchanged |
| Activator (replaces title `Link`) | `h2` keeps P1; child `button type="button"` `ref={activatorRef}`, text = `prompt.title` |
| Activator classes | `cursor-pointer rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-offset-2 focus-visible:after:ring-offset-background` (ring wraps the whole card) |
| Activator a11y | Accessible name = the title (visible label; WCAG 2.5.3). Not `Copy "<title>"`: that is the Copy icon's name and tests query it exactly (`PromptListPage.test.tsx`). `aria-describedby` → hint id. Template adds `aria-haspopup="dialog"`. Native button gives Enter/Space |
| Hover hint (new, last in meta row) | `span` with `useId()` id, `ml-auto inline-flex items-center gap-1` + P2 reveal classes (minus `data-[state=open]`); icon `size-3.5` `aria-hidden` (`Copy` plain, `Braces` template) + text (Copy table); muted `text-xs` from the row |
| Dialog content | `DialogContent className="flex max-h-[calc(100svh-4rem)] flex-col gap-0 p-0 sm:max-w-4xl"` (896 px; fits 1024 − 32) |
| Header | `DialogHeader className="border-b px-6 py-4 pr-12"`: `DialogTitle className="text-base leading-6 [overflow-wrap:anywhere]"` = title; `DialogDescription` (Copy table) |
| Body | `div.grid min-h-0 flex-1 grid-cols-2`; each pane scrolls on its own |
| Left pane | `section aria-label="Variables" className="min-h-0 min-w-0 overflow-y-auto p-6"` = `VariableForm` |
| Right pane | `section aria-label="Preview" className="min-h-0 min-w-0 overflow-y-auto border-l p-6"` = `TemplatePreview` (no tint) |
| Footer | `DialogFooter className="border-t px-6 py-4"`, in order: (S) `Button asChild variant="link" className="mr-auto px-0"` → `Link` "Open in Builder"; Cancel `Button variant="outline"` in `DialogClose asChild`; Copy |
| Copy button | `CopyButton variant="default" text={rendered} label={\`Copy "${title}"\`} disabled={blank} message={copiedMessage(missing)} onCopied={close}`, text "Copy" |

- Two columns, not stacked: same mental model as Builder (`lg:grid-cols-2`, DESIGN Layout "Split screens"), and the preview stays in view while typing; stacked pushes the preview below the fold once there are 3+ fields at 768 px height.

## Focus and keys
- Open: Radix autofocus → first variable textarea (first focusable in DOM; X renders last). Tab: fields → Reset to defaults → Open in Builder → Cancel → Copy → X. Focus trapped.
- Close (any path, incl. after Copy): `onCloseAutoFocus={(e) => { e.preventDefault(); activatorRef.current?.focus() }}` (dialog is opened by state, not `DialogTrigger`, so set it explicitly).
- Enter in a field = newline (textarea); no Ctrl+Enter shortcut in this pass. Esc closes (AC4). Values reset on every open (mount dialog only while open).

## Components
- Reuse: `Dialog*` (`ui/dialog.tsx`), `VariableForm`, `TemplatePreview`, `CopyButton`, `Button`, `copiedMessage`, `parseTemplate`/`renderTemplate`/`unfilledVariables` (as `BuilderPage.tsx:Builder` computes `rendered`, `unfilled`, `blank`), `useMissingRefs` (card already has `missing`).
- New: `QuickUseDialog` (`src/features/builder/QuickUseDialog.tsx`; props `prompt`, `missing`, `onOpenChange`, `onCloseAutoFocus`) — the Builder body without the page.
- Change: `CopyButton` gets optional `onCopied?: () => void`, called only after a successful write (not on failure → E1 keeps the dialog open).
- Change: export the write + toast logic from `CopyButton.tsx` as `copyText(text, message): Promise<boolean>`; the card's plain copy calls it (no second copy of the toast strings).
- Remove from card: title `Link` to `/prompts/:id` (Edit stays in More menu). Test `PromptListPage.test.tsx:100` (link "SEO brief" → `/prompts/a`) changes with the behaviour: assert the activator button + More > Edit instead.

## Copy
| Place | Text |
|---|---|
| Hint, plain | Click to copy |
| Hint, template | Click to fill and copy |
| Dialog title | `<prompt title>` |
| Dialog description | Fill in the variables, then copy the result. |
| Footer | Open in Builder · Cancel · Copy |
| Toasts | unchanged: `copiedMessage(missing)`; error "Couldn't copy. Allow clipboard access and try again." |

## AC map
| AC | Where |
|---|---|
| PQU-AC1 | FL1, Card row |
| PQU-AC2 | FL2, QuickUse layout |
| PQU-AC3 | FL2 Copy, `onCopied` close |
| PQU-AC4 | FL2 Cancel/Esc, Focus and keys |
| PQU-AC5 | Activator a11y, FL3 |
| PQU-E1 | State matrix System error, `onCopied` |
| PQU-E2 | State matrix Validation |

## Decision log
- 2026-12-02 · card surface is a button named by the title, not a link · user wants click-to-copy; title-only name avoids clashing with the Copy icon's `Copy "<title>"`
- 2026-12-02 · QuickUse dialog two-column, 896 px, panes scroll · matches Builder; preview visible while typing at 1024 × 768
- 2026-12-02 · visible hover hint "Click to copy" / "Click to fill and copy" · a card click that copies is not discoverable otherwise
