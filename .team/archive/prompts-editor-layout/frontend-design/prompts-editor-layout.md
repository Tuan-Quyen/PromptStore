# prompts-editor-layout — frontend design

Follows: `frontend-design/DESIGN.md` · Story PELAY · Screen: Edit/New prompt (`PromptEditor.tsx`)

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Owner | Write/edit a prompt or template on desktop, tablet or phone | daily |

## Flows
- none (layout only; editor behaviour, variables, save unchanged)

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| Prompt editor | `/prompts/new`, `/prompts/:id` | Save prompt | PTE-AC1, PTE-AC2, PELAY contract accept 1–2 |

## State matrix
- Unchanged (out of scope). Variables empty state keeps its natural height (no min-height).

## Layout
Container: left column (`PromptEditor.tsx:338`) becomes `@container/editor`; VariablePanel section becomes `@container/vars`. Queries read the column, not the page, so the split adapts when Preview sits beside.

| Region | Rule | Why |
|---|---|---|
| Scroll | One scroller: body div `:336` (md+, main is height-fixed); below md the document scrolls. Remove `overflow-*`, `h-[calc(100svh-10rem)]`, `min-h-[26rem]` at `:419`, `:435`, `:509`, `VariablePanel.tsx:252` | User: no fixed heights; contract: no inner scrollbars; keeps PageHeader (Save) in view on desktop |
| Details card | `grid-cols-1`; `@lg/editor:grid-cols-[minmax(0,1fr)_14rem]`; Description + Template `col-span-full` (not `col-span-2`) | Title needs ~12rem beside a 14rem Category; `col-span-2` would add an implicit column in 1-col mode |
| Config split | Stacked (Variables, then Content); `@2xl/editor:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]` when template | Same 40/60 ratio; at 42rem Variables gets ≥ 17rem; DOM order = visual order (focus order) |
| Split divider | Variables `border-b`; at `@2xl/editor` `border-b-0 border-r` | Divider follows the stacking direction |
| Content textarea | `field-sizing-content min-h-64`, `supports-[field-sizing:content]:resize-none` | Grows with text; min-h-64 keeps a usable writing area when empty; browsers without field-sizing keep `resize-y` |
| Description | `field-sizing-content min-h-16` | Same no-fixed-height rule |
| Variables list | Grows with its cards; header not sticky; header row `flex-wrap` | No inner scroller to stick to; wrap stops "Add variable" overlapping the label |
| Variable card | `li` gets `relative`; fields `grid-cols-1` (label above), `@2xs/vars:grid-cols-[4rem_minmax(0,1fr)]`; counters/messages `@2xs/vars:col-start-2` | `relative` contains the sr-only message (758px ghost scroll); label beside needs ≥ 10rem input |
| Preview | Stacked under the editor; at `@5xl` beside, `22rem`, `self-start`, not sticky, no own scroll | Sticky taller than the viewport hides its middle; a capped sticky pane needs its own scrollbar (contract forbids); preview length ≈ content length, so scrolling together keeps them aligned |
| PageHeader | Header `flex-wrap`; left group `min-w-0 flex-1 basis-48`; actions `flex-wrap justify-end` (drop `shrink-0`) | Actions wrap to a 2nd line instead of overlapping Back/H1; wide screens render as today, so other pages are safe; icon-only rejected (hides labels, changes other pages) |

| Width | Result |
|---|---|
| 375 | All stacked; header 2 lines; labels above in variable cards |
| 768 (sidebar open) | All stacked; header 1 line |
| 1024 | Details 2-col, split 40/60, Preview below |
| 1440 | Split 40/60 + Preview beside (left col ≈ 47rem) |

## Components
- Reuse: PageHeader, VariablePanel, MarkdownPreview. New: none.

## Copy
- none

## Decision log
- 2026-12-10 · No viewport-fixed heights or inner scrollers in the editor; one page scroller · user: "không set cố định size height UI"
- 2026-12-10 · Named containers per column, not the page · split and fields must react to the width they actually get
- 2026-12-10 · Preview flows, not sticky · sticky long preview hides content; capped one needs an inner scrollbar
- 2026-12-10 · PageHeader wraps, keeps text buttons · safe for every page using it
