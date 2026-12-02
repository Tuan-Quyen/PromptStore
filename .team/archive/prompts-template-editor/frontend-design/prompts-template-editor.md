# prompts-template-editor — frontend design

Follows: `frontend-design/DESIGN.md` (glass system), `frontend-design/prompts-quick-use.md` (dialog layout stays unless changed here)

> **Budget:** ≤ 150 lines. Desktop only, verified at 1024 × 768 and 1440 × 900. Parsing = `builder/template.ts:parseTemplate` (first default wins).
> Data shape, state and file names: `.team/system-design/prompts-template-editor.md` (architect) wins on non-visual points.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin | Write a template and manage its variables (add, default, hint, example) beside the text | weekly |
| Admin | Fill a template from the card and copy it, guided by hint and `e.g.` | daily |

## Flows
- FL1 template config: editor → "Use as template" on → Variables panel (left 40%) lists names in first-appearance order, updating as Content is typed (AC1, AC3, AC4). Off → panel leaves, Content takes the full width (AC5).
- FL2 quick-add: "Add variable" (keeps the Content selection, as `PromptEditor.tsx:openPicker`) → inline field, focused → name → Enter or "Add" → `{{name}}` replaces the selection / at the caret / at the end if Content never focused → field closes, focus to Content after `}}` (AC7–AC9, AC11).
- FL2 Cancel: Esc or X → field closes, focus back to "Add variable", nothing changes. Error: invalid name or 100,000-char limit → message under the field, focus stays, nothing inserted (AC10, E4). Retry: fix the name, Enter.
- FL3 default: type in a row's Default → every occurrence of that name in Content is rewritten at once (`{{city|Hue}}`; empty → `{{city}}`), form dirty, preview follows (AC12, AC13, AC15). Refused char (`}` or line break) → value unchanged + message (AC14).
- FL4 hint/example: type in Hint / Example → form dirty (E7); Save → stored; > 200 chars → Save refused, message under the field, focus to the first invalid field (AC17, E10). Save error → toast, input kept (E8).
- FL5 fill: card click (template with variables) → QuickUse dialog: each field shows its Hint under the label and `e.g. <Example>` as placeholder while empty → type → Copy (AC16, AC19–AC23, AC29). Footer = Cancel + Copy only (AC26).
- FL6 removed paths: card More menu = Edit, Delete (AC25); editor has no "Open in Builder"/"Save first" (AC27); `/prompts/:id/build` → NotFound page, no redirect (AC28, E13).

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| Editor — Details card | `/prompts/new`, `/prompts/:id` | Save prompt (header, unchanged) | AC5, AC27 |
| Editor — Template config (Variables 40% \| Content 60%) | same | Save prompt | AC1–AC15, AC17, AC18, AC24, E1–E7, E9–E11, E15, E16 |
| Editor — Preview | same | none | AC2 (no h-scroll) |
| QuickUse dialog fields | overlay on `/prompts` | Copy | AC16, AC19–AC24, AC26, AC29 |
| Prompt card More menu | `/prompts` | n/a | AC25, AC29 |
| NotFound for old builder URL | `/prompts/:id/build` | Go to prompts | AC28, E13, E14 |
| Every screen in glass (shell, list, editor, library, inbox, generator idea/session/history, login, 404, dialogs, menus, toasts) | all | unchanged | AC30–AC33, E17 |

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| Variables panel | AC6 empty state under the header; "Add variable" stays | none: derived from Content, deferred (E16) | rows in first-appearance order; 30+ rows scroll, header sticky (E11) | message under the field, `aria-invalid` | Save failed → error toast, values kept (E8) | RequireAdmin |
| Variable row | empty Default/Hint/Example show placeholders; `{}` rows fine (AC24, E12) | n/a | values from Content (Default) and stored metadata (Hint, Example) | see Copy | ignored bad jsonb entries never shown (E9) | as editor |
| Template off | no Variables panel; hidden metadata kept (E15) | n/a | Content full width | as today | as today | as editor |
| QuickUse field | nothing set → label + empty field (AC23); only Hint → hint line, no placeholder; only Example → placeholder, no hint (AC21) | n/a | Copy never contains the Example (AC20) | none (unfilled = TemplatePreview warning) | clipboard denied → toast, dialog stays | as card |
| Glass surfaces | n/a | Skeletons use `bg-accent` (translucent token) | AC30 | n/a | n/a | n/a |
| No `backdrop-filter` / reduced transparency | n/a | n/a | same layout, opaque tokens (DESIGN Foundations "Fallback") (AC32) | same | same | same |

## Layout
| Element | 1024 × 768 (body ≈ 712 px wide) | 1440 × 900 (body ≈ 1126 px wide) |
|---|---|---|
| Body scroller (replaces `lg:grid-cols-2` div) | `@container min-h-0 flex-1 overflow-y-auto` → inner `grid gap-4 p-6 @5xl:grid-cols-[minmax(0,1fr)_22rem]` | same; `@5xl` (container ≥ 1024 px) puts Preview at the right |
| Left stack | `flex min-w-0 flex-col gap-4` = Details card, then Template config | same |
| Details card | `rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass` → `grid grid-cols-[minmax(0,1fr)_14rem] gap-4`: Title \| Category; Description `col-span-2` (`rows={2}`); switch row `col-span-2` | same |
| Template config | `grid h-[calc(100svh-10rem)] min-h-[26rem] overflow-hidden rounded-lg border bg-card shadow-xs inset-shadow-glass`; on `grid-cols-[40%_60%]`, off `grid-cols-1`; no gap (AC2) | 758 px wide → 303 / 455 px |
| Split at 1024 | 710 px → 284 / 426 px; height 608 px; page scrolls ≈ 230 px to bring it fully in view | height 740 px |
| Variables panel (left) | `section aria-labelledby` → `flex min-h-0 min-w-0 flex-col border-r`; header `shrink-0 border-b px-4 py-3 flex flex-col gap-2`; list `min-h-0 flex-1 overflow-y-auto p-4` | same |
| Panel header row | `flex items-center justify-between gap-2`: `h2.text-sm font-medium` "Variables" + `span.ml-1.5 text-xs text-muted-foreground tabular-nums` count; right `Button variant="outline" size="sm"` `Plus` + "Add variable" | same |
| Quick-add (replaces the button while open) | `div.flex flex-col gap-1.5`: `Label` "Variable name" `text-xs`; row `flex items-center gap-2` = `Input h-8 flex-1 font-mono text-sm` + `Button variant="secondary" size="sm"` "Add" + ghost `icon-sm` `X`; message `p.text-xs text-destructive` | same |
| Variable list | `ul aria-label="Template variables" className="flex flex-col gap-3"`; `li.rounded-md border bg-card p-3` (no own blur) | same |
| Row content | `h3.font-mono text-sm font-semibold [overflow-wrap:anywhere]` name; `div.mt-2 grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-2`: label `text-xs font-medium` \| `Input h-8 text-sm` (Default `font-mono`); message/counter `col-start-2` | inputs ≈ 157 px (1024), ≈ 176 px (1440) |
| Empty state | in list area: `flex flex-col items-center gap-2 px-2 py-8 text-center`; K6 tile with `Braces`; `p.max-w-60 text-sm text-muted-foreground`, `{{name}}` in `code.font-mono` | same |
| Content panel (right) | `flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto p-4`; Content FormItem (label row + "Insert from Library", Textarea, counter, message) then Library references — inner markup unchanged | same |
| Preview | below the split: `section aria-label="Preview"` `min-w-0 rounded-lg border bg-card p-6 shadow-xs inset-shadow-glass`, natural height | right column: add `@5xl:h-0 @5xl:min-h-full @5xl:overflow-y-auto` (left stack's height, own scroll) |
| Horizontal scroll | none: every track `minmax(0,…)`/`min-w-0`, names and hints wrap | same |

## Components
- Reuse: `Button`, `Input`, `Label`, `Form*`, `Switch`, `Textarea`, `CopyButton`, `LibraryPicker`, `RefChip`, `MarkdownPreview`, EmptyState tile (K6), `CharCounter` (`PromptEditor.tsx`), `insertAtSelection` (`editorModel.ts`).
- Reuse (template): `parseTemplate`, `VariableForm`, `TemplatePreview`, `Dialog*`. Icons: `Plus`, `X`, `Braces`.
- New: Variables panel component in `src/features/prompts/` (header, quick-add, rows) — keeps `PromptEditor.tsx` readable; name per system-design.
- Change `VariableForm`, per field: `Label` → hint `p#var-<name>-help.text-xs text-muted-foreground [overflow-wrap:anywhere]` (only if Hint non-empty) → Textarea with `placeholder` `e.g. <Example>` (only if Example non-empty) → existing "Default: x" line (`#var-<name>-hint`).
- `aria-describedby` = the ids present, help first.
- Change `QuickUseDialog`: drop the footer `Link` "Open in Builder" (footer = Cancel, Copy); Tab order: fields → Reset to defaults → Cancel → Copy → X.
- Change `PromptCard`: remove the "Use template" menu item. `PromptEditor`: remove the `builder-entry` block (chips, Open in Builder, Save first) and the Builder copy in the switch description.
- Remove: `BuilderPage`, `SaveAsNewDialog`, builder route, `useCreateFromTemplate` (per requirements as-is table).

## Focus, keys, a11y
- Quick-add: opening focuses its input; Enter = add (must `preventDefault`, never submits the editor form); Esc = cancel (must `stopPropagation`, no other effect). After add, focus Content with caret after `}}`.
- Row inputs have unique names via visible label + `span.sr-only`: "Default for city", "Hint for city", "Example for city" (WCAG 2.5.3: name starts with the visible label).
- Default refusal: message has `aria-live="polite"`, linked by `aria-describedby`; clears on the next accepted change or blur.
- Save with an invalid Hint/Example: focus that input (scrolls into view inside the panel); hidden-name metadata (E1, E2) never blocks Save.
- DOM order = visual: Title, Category, Description, switch, Variables (Add variable, rows), Insert from Library, Content, ref chips. Title keeps `autoFocus` on new.
- QuickUse: hint is the field's description; the placeholder carries the Example only while empty (user: "khi trống"), never mistaken for a value. Placeholder `text-muted-foreground` ≥ 4.5:1 on `bg-control` (DESIGN).

## Copy
| Place | Text |
|---|---|
| Panel heading / button | Variables · Add variable |
| Quick-add | label "Variable name" · placeholder "e.g. topic" · "Add" · X `aria-label="Cancel adding a variable"` |
| Quick-add errors | Use letters, digits and _, not starting with a digit · Content would exceed 100,000 characters |
| Empty list | No variables yet. Type {{name}} in the content or use Add variable. |
| Row labels / placeholders | Default "None" · Hint "What to enter" · Example "A sample value" |
| Row errors | A default cannot contain } or a line break · Use 200 characters or fewer (Hint, Example; counter from 160 `n / 200`) |
| Switch description | Variables like {{name}} or {{tone\|formal}} become fields when you use the prompt from the list. |
| QuickUse field | placeholder `e.g. <Example>`; hint line = Hint text; dialog description unchanged |
| Card menu | Edit · Delete |

## AC map
| AC | Where |
|---|---|
| AC1, AC3, AC4 | FL1; Variables panel; Variable list |
| AC2 | Layout: Template config, Split at 1024, Preview, Horizontal scroll |
| AC5, E15 | FL1; State "Template off" |
| AC6 | State Variables panel Empty; Copy |
| AC7–AC11, E4 | FL2; Quick-add; Focus, keys |
| AC12–AC15, E5, E6 | FL3; Row content (Default `font-mono`; `{{name\|}}` shows empty; `x\|y` shown as is) |
| AC16, AC22 | FL5; VariableForm change (prefill unchanged; hint stays when filled) |
| AC17, AC18, E10 | FL4; Row errors; Focus (Save) |
| AC19–AC21, AC23, AC24, E9, E12 | VariableForm change; State QuickUse field / Variable row |
| AC25–AC28, E13, E14 | FL6; Components Change/Remove |
| AC29 | FL5 (PQU flow unchanged) |
| AC30–AC32, E17 | DESIGN.md Foundations, Glass rules, Fallback; State "Glass surfaces" |
| AC33 | All roles and names kept (Preview region, Title, Content, Save prompt, Use as template, Copy); new names listed in Copy |
| E1, E2, E7, E8 | FL4; State Variables panel; no visible UI for hidden metadata |
| E11, E16 | Sticky header; list deferred; names wrap |

## Decision log
- 2026-12-02 · Editor body = Details card above a full-width Template config split; Preview below at 1024, right column when the body container ≥ 1024 px (1440) · a 40/60 split inside the old half-width pane leaves ~130 px for the list at 1024; tests need Preview and Content rendered together
- 2026-12-02 · Exact 40/60 via `grid-cols-[40%_60%]` with a border, no gap · AC2 ±1 px
- 2026-12-02 · Quick-add is an inline field in the panel header, not a popover · Enter/Esc flow of AC7 in one place, stays reachable while the list scrolls (E11)
- 2026-12-02 · Hint = always-visible line under the label; Example = `e.g.` placeholder only while empty · user: hint and e.g. "khi trống"; a placeholder-only hint would vanish while typing and is not announced reliably
- 2026-12-02 · Row labels inline (4rem column), names unique via sr-only suffix · 3 rows visible at 1024 instead of 2; tests can query each field by name
