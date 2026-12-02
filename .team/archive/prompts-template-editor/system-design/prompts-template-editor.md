# prompts-template-editor — system design

Status: draft

> Budget: ≤ 200 lines. Requirements: `.team/requirements/prompts-template-editor.md` (PTE-AC1..AC33, PTE-E1..E17). UI layout, copy and glass tokens: designer (`.team/frontend-design/`). ADR-0008.

## Approach
- Template editing moves into the prompt editor; the Builder feature is deleted. The pieces quick-use still needs (`template.ts`, `VariableForm`, `TemplatePreview`, preview segments) move into the only feature that uses them: `src/features/prompts/template/`.
- Defaults stay inline in Content as `{{name|default}}` (requirements decision); the editor rewrites the text through pure `template.ts` helpers that share the one parse regex.
- Hint and Example live in a new `prompts.variables jsonb` (`{ "<name>": { "hint", "example" } }`), migration `0003_prompt_variables.sql`, additive only. The DB checks the shape is an object; the app owns the inner shape (ADR-0008).
- Form state holds the metadata as an array of entries, never as an object keyed by name: names like `__proto__` / `constructor` are valid template names (`known.qa.test.ts` F1), and RHF dot paths on user-chosen keys are unsafe. Object ↔ array only at the api boundary.
- Chosen trade-off: a jsonb column without per-key DB validation (simple, one write per save, no join) over a `prompt_variables` table with typed columns; the cost is that the inner shape is checked only in the app, so reads must tolerate bad data (E9).

## Components and files
| Area | Files | Change |
|---|---|---|
| data | `supabase/migrations/0003_prompt_variables.sql` (new), `supabase/tests/rls.live.test.ts` | Add column + check; live test: default `{}`, non-object refused, owner-only (existing policies) |
| template core | `src/features/prompts/template/{template,preview,variableMeta}.ts` + tests | Moved `template.ts`; `preview.ts` = `toSegments`, `unfilledMessage`, `PreviewSegment` from `builder/model.ts`; new `variableMeta.ts`; new edit helpers in `template.ts` |
| template UI | `src/features/prompts/template/{VariableForm,TemplatePreview}.tsx` | Moved; `VariableForm` gains hint line + `e.g.` placeholder |
| prompts data | `src/features/prompts/{api,schema,editorModel,fakePromptsDb}.ts` | `variables` selected, typed, carried in form values, pruned on save; fake row default `{}` |
| editor | `src/features/prompts/PromptEditor.tsx`, new `src/features/prompts/VariablePanel.tsx` | Template config split (list + Content/refs), quick-add, Default/Hint/Example per row; builder entry removed |
| quick-use | `src/features/prompts/QuickUseDialog.tsx` | "Open in Builder" removed; passes metadata to `VariableForm` |
| list card | `src/features/prompts/PromptCard.tsx` | "Use template" item removed; import path of `parseTemplate` |
| router | `src/app/router.tsx`, `src/app/router.test.tsx` | `prompts/:id/build` route and `builderRoute` removed; falls to `*` NotFound |
| removed | `src/features/builder/**` | Whole folder gone after the moves (list in § Builder removal) |
| glass | `src/index.css`, `src/app/Layout.tsx`, `src/app/PublicLayout.tsx`, `src/components/ui/*` | Designer-owned tokens; architecture impact only (§ Glass) |
| docs | `.team/ARCHITECTURE.md` | builder row, prompts data line, ADR-0008 (done with this design) |

## Contracts

### DB column (migration 0003)
- `public.prompts.variables jsonb not null default '{}'::jsonb`, constraint `prompts_variables_check check (jsonb_typeof(variables) = 'object')`.
- No other DB rule (BA: "DB checks only that the value is a jsonb object"). RLS: unchanged; the four `prompts_*` row policies (`0001_init.sql`) cover the new column; no column grants exist on `prompts`, so nothing to grant.
- `prompts_set_updated_at` (`0001_init.sql`) bumps `updated_at` when `variables` changes (it ignores only `is_favorite`, `category_id`): a Hint edit is an edit (E7). `search_text` unchanged: hints are not searchable.
- Inserts that omit the column (Inbox, Generator save, `create` without `variables`) get `{}` (E12).

### Types and pure functions (`src/features/prompts/template/`)
- `variableMeta.ts`:
  - `type VariableMeta = { hint: string; example: string }`; `type VariableMetaEntry = VariableMeta & { name: string }`; `VARIABLE_META_MAX = 200`.
  - `readVariableMeta(raw: unknown): VariableMetaEntry[]` — tolerant read (E9): non-object `raw` → `[]`; keys that fail `isValidName` dropped; a non-object value dropped; a non-string `hint`/`example` read as `''`; both empty dropped; sorted by name; own keys only (`Object.entries`).
  - `toStoredVariables(entries, content): Record<string, VariableMeta>` — keeps names in `parseTemplate(content)` (E2, E15); line breaks → one space, trim (E10); drops both-empty entries.
    - Built with `Object.fromEntries` (own data property, safe for `__proto__`); nothing kept → `{}` (AC24).
  - `setVariableMeta(entries, name, patch: Partial<VariableMeta>): VariableMetaEntry[]` — updates or appends; removes the entry when both fields end up empty, so typing then clearing is not dirty.
  - `metaFor(entries, name): VariableMeta` — `{hint:'',example:''}` when absent.
- `template.ts` (moved, one regex stays private):
  - `isValidName(name: string): boolean` — same name rule as `variablePattern` (AC10).
  - `isValidDefault(value: string): boolean` — no `}`, `\r`, `\n` (AC14).
  - `placeholder(name: string): string` → `{{name}}` (AC7).
  - `setDefault(content: string, name: string, value: string): string` — every valid occurrence of `name` (any spacing, any old default, E6) → `{{name|value}}`, or `{{name}}` when `value === ''` (AC12, AC13, AC15, E5).
    - Precondition `isValidDefault(value)`; other names and invalid forms untouched (E3); one `replace` with a replacer function (no `$` patterns).
- `preview.ts`: `toSegments`, `unfilledMessage`, `PreviewSegment` exactly as today (`builder/model.ts`).

### Prompts api / form (`src/features/prompts/`)
- `api.ts:LIST_COLUMNS` adds `variables` (the quick-use dialog reads it from the list item); `ROW_COLUMNS` inherits it.
- `PromptListItem.variables?: unknown` — raw jsonb, read only through `readVariableMeta` (optional so fixtures elsewhere, e.g. generator tests, need no change). `PromptInput.variables?: Record<string, VariableMeta>`; omitted = DB default.
- `PromptFormValues.variables: VariableMetaEntry[]`. Zod in `schema.ts`: array of `{ name, hint, example }`, each text field: collapse line breaks to a space, then `max(VARIABLE_META_MAX)` with the requirements' message (AC17, E10). Errors reach the row as `errors.variables[i].hint|example`.
- `editorModel.ts`: `toFormValues` → `variables: readVariableMeta(row.variables)` (new prompt `[]`); `toCreateInput` / `toUpdatePatch` add `variables: toStoredVariables(values.variables, values.content)`. Pruning happens here, at save only (E1 keeps hidden metadata until then).
- `insertAtSelection` (`editorModel.ts`) is the one insertion helper for both Insert from Library and quick-add (AC8, AC9, E4: `null` → "Content would exceed 100,000 characters").

### Editor (`PromptEditor.tsx` + `VariablePanel.tsx`)
- Rows: `parseTemplate(useDeferredValue(content))`, memoised (AC1, AC3, AC4, E16). Shown only while `isTemplate` (AC5); empty state per AC6.
- `VariablePanel` props: `variables: TemplateVariable[]`, `meta: VariableMetaEntry[]`, meta field `errors`, `onDefault(name, value)`, `onMeta(name, patch)`, `onQuickAddOpen()`, `onQuickAdd(name): string | null` (error message or null).
  - It owns only the quick-add input state; it never touches the textarea.
- PromptEditor owns the textarea, `touched`, `insertRange`, `pendingCaret` (existing). Refactor `openPicker`'s selection capture into one `captureSelection()` used by both "Insert from Library" and "Add variable" — captured on the opener click, before focus leaves Content (AC7, AC9).
- Quick-add submit: `isValidName` else AC10 message; `insertText(placeholder(name))`; `null` → E4 message; else `setValue('content', …, { shouldDirty: true })`, `pendingCaret` → focus + caret after `}}` (existing effect).
- Default change: `isValidDefault` else AC14 message, content unchanged; else `setValue('content', setDefault(content, name, value), { shouldDirty: true })`. Field value = `variable.default ?? ''` (first occurrence wins, AC13).
- Hint/Example change: `setValue('variables', setVariableMeta(…), { shouldDirty: true })` → unsaved guard and Ctrl+S work unchanged (E7); failed save keeps the form (E8, existing).
- Layout stability: Content + Library references keep the same tree position whether the panel shows or not (toggle a grid class, render the panel conditionally beside it). Moving the textarea between branches would remount it and drop caret and focus.
- Removed: `showBuilderEntry`, the chips + "Open in Builder" + "Save first" block (AC27); the Switch description copy changes (designer).

### Quick-use (`QuickUseDialog.tsx`, `VariableForm.tsx`)
- `VariableForm` new optional prop `meta?: VariableMetaEntry[]`. Per field: hint → helper line with an id in `aria-describedby` (AC19, AC21, AC22).
  - Example → `placeholder="e.g. <example>"` only when non-empty (AC19–AC21); neither → today's markup (AC23).
  - The value is never filled from the example, so Copy cannot contain it (AC20). "Default: x" line and `data-testid="builder-preview"` stay (AC33).
- `QuickUseDialog` passes `readVariableMeta(prompt.variables)`; footer = Cancel + Copy (AC26).

### Errors (UI copy from requirements, single declaration in code)
- AC10 name message and AC14 default message: constants in `VariablePanel.tsx`; AC17 length message in `schema.ts`; E4 message beside the LIB-E9 one in `editorModel.ts`.

## Builder removal
- Delete: `builder/BuilderPage.tsx`, `BuilderPage.test.tsx`, `SaveAsNewDialog.tsx`, `api.ts`, `hooks.ts` (`useCreateFromTemplate`), `index.ts`, `route.test.tsx`, `builder.qa.test.tsx`, `focus.qa.test.tsx`; `src/features/prompts/tests/builderLink/BuilderLink.test.tsx`.
- `builder/model.ts`: drop `copyTitle`, `validateSave`, `toFromTemplateInput`, `TITLE_*`, `RENDERED_TOO_LONG`; the rest moves to `preview.ts`. `model.test.ts`: keep the `toSegments` block as `preview.test.ts`, delete the rest.
- Move with `git mv` (history kept): `template.ts`, `template.test.ts`, `template.qa.test.ts`, `known.qa.test.ts` (import `./preview`), `VariableForm.tsx`, `TemplatePreview.tsx` (import `./preview`).
- Rewrite: `PromptListPage.test.tsx:125-136` (menu = Edit, Delete only, AC25); `QuickUse.test.tsx:152-165` (drop the Use template half), `:189` (assert no Builder link, AC26), `:291-295` (delete); `QuickUse.test.tsx:23` stub route removed.
- Add: `router.test.tsx` case `/prompts/<uuid>/build` → NotFound, no redirect (AC28, E13).
- Kept and unused: `prompts.source_template_id`, its FK and index (E14); `rls.live.test.ts` AC13 cases still valid (they insert the column directly).
- Check for AC28 "gone from the build": `grep -r "features/builder\|SaveAsNewDialog\|useCreateFromTemplate" src` empty and `vite build` emits no Builder chunk.

## Glass (architecture impact only; owner designer)
- Background: one decorative layer for every screen. Preferred: CSS on `body` / `body::before` in `src/index.css` (no DOM change).
  - If a DOM node is needed: one `aria-hidden`, `pointer-events-none`, `fixed inset-0 -z-10` element rendered once in `App`, not per layout, so Layout and PublicLayout (login, 404) share it.
- Surfaces: tokens + `src/components/ui/*` only; `backdrop-filter` behind `@supports` with opaque fallback, and a reduced-transparency media query (AC32; `prefers-reduced-transparency` browser support `unverified`).
- Performance (E17): `backdrop-filter` costs a compositing layer per element; prefer blur on large containers (sidebar, panels, dialogs) and a cheaper translucent fill on the many cards. Measured by qa at 1440 px; no code-level budget.
- No test impact expected: roles and names unchanged (AC33); jsdom ignores the CSS.

## Data and migrations
| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand (additive) | add column `variables` (§ Contracts, DB column) | ACCESS EXCLUSIVE on `prompts`; default metadata-only (PG ≥ 11), check scans rows: ms [assumed size] | `drop column if exists variables` (loses hints); after `db push` delete its `schema_migrations` row |
- Header must follow `0002_library_catalog.sql`: purpose, target, locks, rollback, verification status, "apply only after explicit user OK; no agent applies it".
- Order: apply 0003 before starting the new build (new build selects `variables`; without the column every list/get fails with PostgREST 42703). The old build keeps working on 0003 (it never names the column), so applying early is safe.
- 0003 needs only `prompts` from 0001; it does not depend on 0002 objects, but is applied after 0002 in file order.
- Verify on a scratch DB if one exists (up → down → up); else mark `unverified` as 0002 did. `npm run test:live` gets the new assertions.
- Not done: dropping `source_template_id` (user: keep); no backfill (E: default `{}`).

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| New build runs before 0003 is applied | List, editor, quick-use all fail (42703) | Release order above; runbook line (writer) |
| `__proto__` / `constructor` names in metadata | Lost or polluted hints | Array in form; `Object.fromEntries` + `Object.entries` at the boundary; unit test with both names |
| Default rewrite on a 100k body per keystroke | Typing lag in Default field | One regex pass (O(n)); rows from deferred content; qa checks E16 |
| `setValue('content')` from Default / quick-add | Native textarea undo stack lost for that step | Accepted (same as Insert from Library today) |
| Textarea remount on template toggle | Caret/focus lost | Stable tree position (§ Editor) |
| Shared working tree, many test files touched by removal | Merge conflicts between tickets | Removal ticket first; disjoint files per group (§ Plan) |
| Glass contrast over a tinted background | AC31 fail | Designer token pass; qa measures worst case in both themes |

## Rejected alternatives
- Default stored in `variables` as well — two sources of truth with Content; `renderTemplate` already reads the inline default.
- Table `prompt_variables(prompt_id, name, hint, example)` — two writes per save with no client transaction; rename/prune needs diffing; jsonb matches `refs` (ADR-0007).
- DB function checking the inner jsonb shape (like `library_refs_valid`) — BA scoped the DB check to "object"; app already reads tolerantly (E9). Revisit if another writer appears.
- Keep `src/features/builder/` with only the kept files — a feature folder named after a removed screen, imported by file across features against the convention.
- Object keyed by name in RHF form state — unsafe paths for `__proto__`-like names, dynamic field registration.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 (dba) | Migration 0003 + live test assertions; not applied | `supabase/migrations/0003_prompt_variables.sql`, `supabase/tests/rls.live.test.ts` | – | PTE-AC18, AC24, E12, E14 |
| 2 (dev) | Builder removal + moves (§ Builder removal); router 404; card menu; quick-use footer; editor builder block out | files listed in step 2 files below | – | PTE-AC25–AC29, AC33, E13, E14 |
| 3 (dev) | Pure helpers + data layer: edit helpers, `variableMeta.ts`, api columns/types, schema, mapping + pruning, fake DB | files listed in step 3 files below | 2 | PTE-AC10, AC12–AC15, AC17, AC18, AC24, E2, E3, E5, E6, E9, E10, E12 |
| 4 (dev) | Editor Template config: `VariablePanel`, split, quick-add, Default/Hint/Example | `prompts/{PromptEditor,VariablePanel}.tsx`, `prompts/PromptEditorPage.test.tsx`, new `prompts/tests/templateConfig/**` | 3 | PTE-AC1–AC15, AC17, AC18, E1, E4, E7, E8, E11, E15, E16 |
| 5 (dev) | Quick-use hint and `e.g.` placeholder | `src/features/prompts/template/VariableForm.tsx`, `src/features/prompts/QuickUseDialog.tsx`, `src/features/prompts/QuickUse.test.tsx` | 3 | PTE-AC16, AC19–AC23, AC29 |
| 6 (dev, designer tokens) | Glass: tokens, background layer, ui kit surfaces, fallbacks | `src/index.css`, `src/app/{App,Layout,PublicLayout}.tsx`, `src/components/ui/*` | – (after designer spec) | PTE-AC30–AC32, E17 |
| 7 (dev) | Glass touch-ups in feature files the token pass cannot reach (if designer lists any) | named by designer | 4, 5, 6 | PTE-AC30, AC31 |
- `prompts/` = `src/features/prompts/`.
- Step 2 files: `src/features/builder/**`; moved files under `prompts/template/`; `src/app/router.tsx`, `src/app/router.test.tsx`; `prompts/{PromptCard,QuickUseDialog,PromptEditor}.tsx`; `prompts/{PromptListPage,QuickUse}.test.tsx`; `prompts/tests/builderLink/**`.
- Step 3 files: `prompts/template/{template,variableMeta}.ts` + tests; `prompts/{api,schema,editorModel,fakePromptsDb}.ts`; `prompts/{api,schema,editorModel}.test.ts`.
- Parallel groups: {1, 2, 6} → 3 → {4, 5} → 7. Files of 4 and 5 are disjoint; 6 never touches `src/features/**`.
- Release: user applies 0003 (explicit OK) → new build. qa live check AC18 needs 0003 applied.

## Decision log
- 2026-12-02 · Kept template pieces move to `src/features/prompts/template/`; `src/features/builder/` deleted · only prompts uses them; removes a cross-feature by-file import
- 2026-12-02 · Hint/Example in `prompts.variables jsonb`, object check only; app reads tolerantly and prunes on save · user decision + BA scope; ADR-0008
- 2026-12-02 · Form holds metadata as an entry array, object only at the api boundary · `__proto__`-like names are valid variable names
- 2026-12-02 · `PromptListItem.variables` typed `unknown`, parsed by `readVariableMeta` · DB shape not enforced beyond object (E9)
- 2026-12-02 · Glass background as one global layer (CSS first), surfaces via tokens and ui kit only · keeps feature files out of the theme work
