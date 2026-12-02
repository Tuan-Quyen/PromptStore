# prompts-template-editor — requirements

Status: draft

## Goal
Admin edits a template's variables where the text is: a 40/60 split (variable list | content) with quick-add, a default value, and a Hint and Example per variable that guide whoever fills the template later. The separate Builder page is removed; the whole UI gets a glass look.

## Out of scope
- Bridge, Generator, Library, Inbox behaviour; card layout and the quick-use copy flow beyond the field hints.
- Mobile and tablet widths (verified at 1024 and 1440 only).
- Dropping the `prompts.source_template_id` column; renaming a variable from the list (rename stays a content edit).

## User stories
- S1 — As the admin, I want a variable list beside the content so that I see and manage a template's variables while I write it.
- S2 — As the admin, I want to add a variable in one step so that `{{name}}` lands in the text without typing braces.
- S3 — As the admin, I want a default value per variable so that most fills need no typing.
- S4 — As the admin, I want a Hint and an Example per variable so that the fill form tells me what to type when a field is empty.
- S5 — As the admin, I want one way to use a template (card click) so that no redundant Builder page exists.
- S6 — As the admin, I want a glass look on every screen so that the app feels modern, with text still readable.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| PTE-AC1 | S1 | Editor open (new or saved), "Use as template" on, content `Hi {{name}}, from {{city|Hue}}` | View the Template config area | Left panel (list) shows rows `name`, `city` in first-appearance order; right panel shows the Content field and the "Library references" block |
| PTE-AC2 | S1 | AC1 at 1024 px and at 1440 px viewport | Measure the area | Left panel width = 40% and right = 60% of the area (±1 px); no horizontal page scroll; each panel scrolls on its own; no clipped control |
| PTE-AC3 | S1 | AC1 state | Type ` {{tone}}` at the end of Content | Row `tone` appears in the list after the content edit settles (same commit, the list may be deferred), without needing Save or reload; the other rows keep their values |
| PTE-AC4 | S1 | Content has `{{city|Hue}}` and `{{city}}` | Delete both occurrences from Content | Row `city` leaves the list |
| PTE-AC5 | S1 | "Use as template" off | View the editor | No variable list; Content uses the full width; Library references still shown; text `{{x}}` stays plain text |
| PTE-AC6 | S1 | Template on, content has no valid variable | View the list | Empty state: "No variables yet. Type {{name}} in the content or use Add variable." |
| PTE-AC7 | S2 | Template on, caret after `Hi ` in `Hi  there` | Click "Add variable", type `name`, press Enter | Content becomes `Hi {{name}} there`; caret is right after `}}`; focus returns to Content; row `name` is in the list; form is dirty |
| PTE-AC8 | S2 | Content never focused, content `Hello` | Quick-add `topic` | `{{topic}}` is appended at the end (same rule as Insert from Library) |
| PTE-AC9 | S2 | Text `foo` selected in Content | Quick-add `bar` | The selection is replaced: `{{bar}}` |
| PTE-AC10 | S2 | Quick-add input | Enter `1bad`, `a b`, `` (empty) | Nothing is inserted; message under the input: "Use letters, digits and _, not starting with a digit"; focus stays in the input |
| PTE-AC11 | S2 | Content already has `{{name}}` | Quick-add `name` | Another `{{name}}` is inserted; the list still shows one `name` row |
| PTE-AC12 | S3 | Row `city`, content `{{city}}` | Type `Hue` in its Default field | Every `{{city}}` in Content becomes `{{city|Hue}}`; clearing the field turns each back into `{{city}}` |
| PTE-AC13 | S3 | Content `{{city|Hue}} and {{city|Hanoi}}` | View row `city`; set Default to `Da Nang` | Field first shows `Hue` (first occurrence wins, template.ts `parseTemplate`); after the edit both occurrences read `{{city|Da Nang}}` |
| PTE-AC14 | S3 | Default field (single-line input) | Type `a}b` | The `}` is refused; message "A default cannot contain } or a line break"; Content unchanged. Line breaks: the single-line input strips them before onChange (no message); `isValidDefault` in the helper also rejects any value with `}`, `\n` or `\r`, so Content never gets one |
| PTE-AC15 | S3 | Content `{{ city }}` (spaces) | Set Default `Hue` | Occurrence is rewritten as `{{city|Hue}}` |
| PTE-AC16 | S3 | Template with `{{tone|formal}}` saved, quick-use dialog opened | View field `tone` | Prefilled `formal`; Copy renders `formal` (unchanged behaviour of `renderTemplate`) |
| PTE-AC17 | S4 | Row `city` | Type Hint `City the guest lives in` and Example `Da Nang` | Both inputs accept up to 200 characters each; counter shows from 160; over 200 is refused on Save with a message |
| PTE-AC18 | S4 | AC17 values, press Save | Save succeeds; reload the editor | Hint and Example are back in row `city`; `prompts.variables` = `{"city":{"hint":"City the guest lives in","example":"Da Nang"}}` |
| PTE-AC19 | S4 | Saved template with `city` Hint+Example and no default; open the card quick-use dialog | View field `city` while empty | Field has placeholder `e.g. Da Nang`; the hint `City the guest lives in` shows under the label |
| PTE-AC20 | S4 | AC19 dialog | Type `Hue` | Placeholder disappears; Copy output contains `Hue` and never the Example text |
| PTE-AC21 | S4 | Variable with only a Hint (no Example) / only an Example (no Hint) | Open quick-use | Only the hint line / only the `e.g.` placeholder is shown; no empty label or `e.g.` with nothing after it |
| PTE-AC22 | S4 | Variable with default `formal` and an Example | Open quick-use, clear the prefilled value | Empty field shows the `e.g.` placeholder; hint line stays visible while filled or empty |
| PTE-AC23 | S4 | Template whose variable has no Hint, Example or default | Open quick-use | Field looks as today: label, empty field, no extra text |
| PTE-AC24 | S4 | Old prompt row with `variables` = `{}` (migration default) | Open editor and quick-use | Rows show empty Hint/Example; no error; Save without touching them keeps `{}` |
| PTE-AC25 | S5 | Any prompt card | Open the More menu | Items: Edit, Delete only; no "Use template" |
| PTE-AC26 | S5 | Quick-use dialog | View footer | No "Open in Builder"; only Cancel and Copy |
| PTE-AC27 | S5 | Saved template, editor | View the editor | No "Open in Builder" button or "Save first" hint; the old variable chips are replaced by the Template config list |
| PTE-AC28 | S5 | Signed in | Open `/prompts/<any id>/build` | The app's 404 page (NotFound); no redirect; the Builder page, "Save as new prompt" dialog and `useCreateFromTemplate` are gone from the build |
| PTE-AC29 | S5 | Prompt list | Click a template card with variables / a plain card | Dialog opens / content copies at once (PQU-AC1, AC2 unchanged) |
| PTE-AC30 | S6 | Each screen: list, editor, library, inbox, generator idea/session/history, login, 404; light and dark theme | View | Page background is tinted; surfaces are translucent glass with an edge highlight (border + top inner highlight). Blur sits only on the main panel, the login card and overlays (dialogs, menus, popovers, select lists, toasts); cards, rows, inputs, selects and sidebar are translucent without their own blur (`DESIGN.md` Layers; E17) |
| PTE-AC31 | S6 | Every text/control state of AC30 | Measure | Text ≥4.5:1 against the worst-case (lightest and darkest) background behind its surface in each theme; control borders and focus ring ≥3:1 |
| PTE-AC32 | S6 | Browser without `backdrop-filter` or with reduced-transparency preference | View | Surfaces fall back to opaque fills of the same hue; same layout; contrast rules of AC31 still hold |
| PTE-AC33 | S6 | Current test suite after the change | Run | Tests for kept behaviour pass with roles and accessible names unchanged; tests of removed Builder pieces are deleted, not skipped |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| PTE-E1 | Rename in Content: `{{name}}` → `{{nam}}` while typing | List row follows the text. Metadata of `name` stays in form state, hidden, and returns if the name comes back before Save |
| PTE-E2 | Save with metadata for names no longer in Content | Those entries are dropped from `variables` on save; entries with empty Hint and Example are not stored |
| PTE-E3 | Content has an invalid form: `{{1bad}}`, `{{a b}}`, `{{name`, `{{}}` | Literal text; not in the list (template.ts regex) |
| PTE-E4 | Quick-add would push Content past 100,000 characters | Not inserted; message "Content would exceed 100,000 characters" (as LIB-E9); nothing changes |
| PTE-E5 | `{{name|}}` (explicit empty default) | Row shows empty Default; renders as empty text, not "unfilled". The UI cannot create this form: clearing a Default removes the `|` |
| PTE-E6 | Default contains `|`, e.g. `{{a|x|y}}` | Default shown `x|y`; setting `p|q` is allowed |
| PTE-E7 | Hint or Example edited, then leave without Save | "Discard unsaved changes?" guard fires (metadata counts as an edit); Ctrl+S saves it |
| PTE-E8 | Save fails (network/DB) | Toast error; content, defaults, Hint and Example stay in the form |
| PTE-E9 | `variables` jsonb holds an entry whose hint or example is not a string, or a key not in Content | Ignored at read, never shown, dropped on next Save |
| PTE-E10 | Hint or Example has line breaks or 200+ chars | Line breaks collapse to a space on Save; >200 chars refused with a message under the field |
| PTE-E11 | 30 variables | List scrolls inside the left panel; Add variable stays reachable (sticky) |
| PTE-E12 | Prompt created by Inbox or Generator (no `variables` sent) | Row gets `{}`; works as today |
| PTE-E13 | Old bookmarked `/prompts/:id/build` | 404 (AC28); the list and editor still work |
| PTE-E14 | Prompts previously saved from the Builder (`source_template_id` set) | Remain valid ordinary prompts; the column stays, nothing writes it |
| PTE-E15 | Template toggle turned off after variables were set | Content keeps `{{...}}` text and defaults; list hides; metadata stays stored until names leave Content |
| PTE-E16 | Content has 500+ short variables or very long names | List renders without freezing typing (deferred like the preview); long names wrap, no horizontal scroll |
| PTE-E17 | Many cards with blur on the list at 1440 px | Scrolling stays usable; blur may be reduced by designer, never by dropping the contrast rule |

## As-is and impact
| Area | Today (file:line) | Change | Regression risk |
|---|---|---|---|
| Editor variables | `PromptEditor.tsx:399-423` chips + "Open in Builder" under the preview | Replaced by the Template config split view around Content (`:329-395`) | Ctrl+S, unsaved guard, Insert from Library caret logic, ref chips unchanged |
| Editor schema | `schema.ts:9` form values have no variables | Adds `variables` (name → hint, example) | `toFormValues`/`toUpdatePatch`/`toCreateInput` must carry it; create from Inbox/Generator still valid |
| Quick-use | `QuickUseDialog.tsx:65-67` link to Builder; `VariableForm.tsx:17-45` label + textarea + "Default: x" | Remove link; fields show hint and `e.g.` placeholder | `VariableForm`, `TemplatePreview`, `template.ts` stay (used here); PQU-AC1–AC5 unchanged |
| Card menu | `PromptCard.tsx:115-122` "Use template" | Removed | Edit/Delete, card click, hover reveal unchanged |
| Router | `router.tsx:21-24,55` builder route | Removed; falls to `*` NotFound | Other routes and lazy editor route |
| Builder feature | `src/features/builder/*` (page, SaveAsNewDialog, hooks, api, model) | Delete all but `template.ts`, `VariableForm`, `TemplatePreview`, `index` exports still imported | `QuickUse.test.tsx:152-164,189,291-295`, `PromptListPage.test.tsx:136`, `tests/builderLink/*`, `builder/*test*` must be rewritten or deleted |
| DB | `0001_init.sql:79-102` prompts, no variables; `source_template_id` written only by `builder/model.ts:33` | Migration `0003_prompt_variables.sql`: `variables jsonb not null default '{}'` + `jsonb_typeof = 'object'`; the user applies it by hand after an explicit OK, as with 0002 | Live DB stays on 0001/0002 until then; list/select columns and fake DBs must include the column |
| Theme | `DESIGN.md:5,49` forbid blur, gradients, glows | Glass allowed for surfaces and background; WCAG AA kept; designer rewrites DESIGN.md | `UIR-AC4` (no gradients/blur) is superseded for this aspect only; no emoji, no decorative motion |

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Glass look on all surfaces (cards, panels, inputs) over a tinted blurred background; AA text contrast still required | C | user, 2026-12-02 |
| Builder page removed; Save as new prompt removed with it | C | user, 2026-12-02 |
| Split view: variable list left 40%, content right 60%; area = Content + Library references | C | user, 2026-12-02 |
| Quick-add inserts a variable into the prompt; default value per variable; hint + e.g. when the field is empty | C | user, 2026-12-02 |
| Hint and Example stored per variable in a new `variables jsonb` column (Supabase migration) | C | user, 2026-12-02 |
| Variable syntax `{{name}}`, `{{name|default}}`; name `[A-Za-z_][A-Za-z0-9_]*`; default after first `|` up to `}}`, no `}` or line break; first occurrence's default wins | E | `builder/template.ts:13-23` |
| Default is stored inside Content as `{{name|default}}`, not in `variables` | A | orchestrator; fits the existing syntax and `renderTemplate`, no second source of truth |
| `variables` shape `{ "<name>": { "hint": string, "example": string } }`; a key is omitted when both are empty | A | BA |
| Hint and Example each ≤200 chars, single line | A | BA, like title limit style; DB checks only that the value is a jsonb object |
| Hint shows as a helper line under the label (always visible, read by screen readers); Example shows as placeholder `e.g. <text>` only while the field is empty | A | BA; a placeholder alone is lost on typing and is weak for contrast; user said "khi trống" (when empty) |
| Variable list is read-only for names; rename and delete happen in Content | A | BA; avoids a second place that edits the text |
| Metadata of a removed name is kept in the form until Save, then dropped | A | BA; typing `{{na` en route to `{{name}}` must not lose a hint |
| Quick-add of an existing name inserts one more occurrence | A | BA; same variable, no error |
| Variable list is shown only while "Use as template" is on | A | BA; matches today's builder entry gate (`PromptEditor.tsx:201`) |
| The existing Preview pane (`PromptEditor.tsx:398`) stays; how it fits with the 40/60 split at 1024 px is the designer's call | A | BA; user did not mention it |
| `/prompts/:id/build` gives the 404 page, no redirect | A | BA; single local admin, no external links to keep |
| Glass applies to every screen in light and dark theme | A | BA; user said "Toàn bộ" and the theme toggle exists (PROM-AC47) |
| Column `source_template_id` stays, unused | A | BA; dropping needs a destructive migration the user did not ask for |
| Existing prompts get `variables = {}`; no data backfill | E | migration default |

## Open questions
none

## Decision log
- 2026-12-02 · Default value = `{{name|default}}` in Content, not a stored field · fits template.ts, no sync problem
- 2026-12-02 · Hint and Example in `variables jsonb` (migration 0003, user applies) · user decision
- 2026-12-02 · Builder, Save as new prompt, "Use template", "Open in Builder" removed; `/prompts/:id/build` = 404 · user decision; route choice BA
- 2026-12-02 · qa pre-check fixes: AC14 UI message covers `}` only (newline stripped by single-line input, rejected in `isValidDefault`); E12 drops non-existent "Duplicate" flow; AC3 "after the edit settles"; AC30 aligned to DESIGN.md (blur on panel/login/overlays only) · orchestrator decision, qa evidence
- 2026-12-02 · Glass theme everywhere; supersedes UIR-AC4 and DESIGN.md "no blur/gradient" for this aspect only; WCAG AA kept · user decision
