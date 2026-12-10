# prompts-tag-assist — frontend design

Follows: `frontend-design/DESIGN.md` (Tags, Chips, Multi-select, Validation, Error, Motion are system rules; this file = flows, screens, states, copy)

> **Budget:** ≤ 150 lines. Limits and normal form from `src/features/prompts/tags.ts` (`TAGS_MAX`, `addTags`, `tagCounts`), never copied. Write path, result shape and suggestion contract: `.team/system-design/prompts-tag-assist.md` (architect, parallel).

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin (only user) | Tag or untag several prompts at once after selecting them in the list | weekly |
| Admin | Save a Generator result with sensible tags without typing them | daily |

## Flows
- FL1 Bulk add: tick cards → SelectionBar "Add tags" → dialog "Add tags to 5 prompts", focus in the Tags field (`TagInput`, suggestions from all tags) → chips → live preview line → "Add tags" → one success toast → dialog closes, selection cleared, focus to H1. Cancel/Esc: nothing written, focus back to "Add tags". Pending text: FL1a (commit on submit; invalid text blocks).
- FL1 rules: per prompt, tags it already has are ignored (no change, no error). A prompt whose result would exceed 10 tags is **skipped whole** (none of the new tags), never filled up to the limit: a partial set is one nobody chose. New tags append after the prompt's own, its order kept.
- FL2 Bulk remove: tick cards → "Remove tags" → dialog "Remove tags from 5 prompts", checklist of every tag on the selection (`tagCounts` order: count desc, then A–Z `vi`), each "debug · 3 of 5", none ticked, focus on the first checkbox → tick → "Remove 2 tags" → toast → close, selection cleared, focus to H1. Prompts without a ticked tag are untouched and not counted.
- FL1/FL2 list effect: tagging is organising: cards keep their place (no re-sort, no list enter motion, it is not a view change); tag chips on cards update in place (DESIGN Tag chips motion). Tag data changing is not a filter change, so it never clears the selection by itself (only the outcome rules below do). If an active Tags facet no longer matches (removed tag), those cards leave the view as on any data change; the count line updates.
- FL1/FL2 partial failure: the dialog **stays** with its input, scope narrows to the failed prompts (title "Add tags to 2 prompts"), error toast with counts, the failed prompts stay selected, the done ones are deselected; the button retries. Skipped (over 10) prompts also stay selected after a successful apply so the user can trim them.
- FL1/FL2 total failure: error toast, dialog stays, input kept, selection unchanged; retry = same button.
- FL3 Suggested tags, new save: Generator result carries ≤ 3 tags → Save to store (no linked prompt) → Tags field prefilled with them in the result's order + a "suggested" hint → edit freely (remove, add, type) → Save. They are ordinary tags once saved.
- FL4 Suggested tags, linked prompt (GLINK update): Tags field = the prompt's own tags, never merged. If some suggestions are not on the prompt, a line under the field offers them: "Suggested: api, debug" + "Add suggested" → appended (up to 10, via `addTags`; overflow says why with the field's limit message) → the line disappears when every suggestion is in the field; it comes back if the user removes them. "Save as new prompt" uses whatever the field holds.
- FL3/FL4 timing: while the session lookup is pending the field shows no prefill (as today: Save is disabled then); prefill or the Suggested line appears when the lookup answers. Lookup failed: treated as a new save (prefill shown); after Retry an untouched field follows the linked prompt (existing "untouched follows linked" rule), an edited one is kept.

## Screens
| Screen | Where | Primary action | Covers (story `accept`) |
|---|---|---|---|
| SelectionBar + Add tags / Remove tags buttons | `/prompts` list (any view, facets) | — (opens dialogs) | A1, A2 |
| Add tags dialog (`BulkAddTagsDialog`) | over the list | Add tags | A1, A5 |
| Remove tags dialog (`BulkRemoveTagsDialog`) | over the list | Remove N tags | A2, A5 |
| Save to store dialog: Tags field, new save (prefill + hint) | generator session | Save to store | A3, A5 |
| Save to store dialog: Tags field, update (Suggested line) | generator session, linked | Update prompt | A3 |
| Generation result schema (≤ 3 normalized tags) | no screen (data) | — | A4 → architect |
- A1..A5 = `.team/stories/PTAG.json` `contract.accept[0..4]`. A5 live check also covers reduced motion on all of the above: every new motion uses DESIGN tokens only (dialog, chips, selection bar), so OS Reduce motion collapses it; no new animation.

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| SelectionBar | hidden (no selection, today) | — | "Add tags" and "Remove tags" always enabled while ≥ 1 is selected | — | — | n/a (RequireAdmin) |
| Add dialog | field empty, placeholder "Add a tag", no preview line | "Adding…" + `aria-busy`, field and Cancel disabled, Esc/overlay don't close (as SaveToStore pending) | toast, close, selection cleared, focus H1 | submit with no tags: "Add at least one tag." under the field, focus field; invalid pending text: FL1a messages; nothing to write (all already tagged or skipped): "Nothing to add. Every selected prompt already has these tags or would go over 10." dialog stays | partial: narrowed dialog + error toast; total: error toast; DB check 23514: `TAGS_SAVE_REFUSED` toast; suggestions failed: TagInput's own message, typing works | n/a |
| Add dialog preview | — | — | `aria-live` line under the field, from the loaded rows: "Adds to 5 prompts." / "Adds to 3 prompts. 1 already has them. 1 would go over 10 tags and is skipped: <title>." (≤ 5 titles + "and N more") | — | — | — |
| Remove dialog | no tag on any selected prompt: body "None of the selected prompts has tags." + only "Close" (outline), no primary | "Removing…", checkboxes disabled, no close | toast, close, selection cleared, focus H1 | submit with none ticked: "Choose at least one tag." under the list (`aria-live`), focus first checkbox | partial / total / 23514 as Add | n/a |
| SaveToStore Tags (new) | no suggestion (none, invalid, or an older result): today's empty field, no hint | lookup pending: field empty, no hint (Save disabled, today) | prefill chips + hint "Suggested by the Generator. Edit as you like." while ≥ 1 suggested tag is still in the field; hidden once all are removed | FL1a, unchanged | lookup failed: Alert + Retry (today); prefill still shown | n/a |
| SaveToStore Tags (linked) | no suggestion, or all already on the prompt: no Suggested line | as above | Suggested line + "Add suggested"; after adding: line gone, chips added (chip fade, fast) | field at 10 before clicking: button disabled, visible reason "A prompt can have up to 10 tags." beside it | save errors unchanged | n/a |

## Layout
| Screen | 1024 × 768 | 1440 × 900 |
|---|---|---|
| SelectionBar | left: checkbox, "5 selected", Select all, Clear selection; right group (`ml-auto`): Add tags · Remove tags · Delete selected, all `outline sm`; bar gets `flex-wrap`: when the panel is too narrow the right group drops to a second line, right-aligned, never overflows | one line |
| Add / Remove dialog | Dialog level 4, default width (`sm:max-w-lg`); header title + description; body: Tags field (or checklist `max-h-64` scrolls, `role="group"`, rows 32 px, tag left truncated with `title`, count right `tabular-nums text-muted-foreground`); preview/message line; footer Cancel (outline) + primary | same |
| SaveToStore | hint = `text-sm text-muted-foreground` line between the label "Tags" and the field, `Bot` 16 px `text-icon-green` before it, linked to the input via `aria-describedby`; Suggested line under the field: `text-sm` "Suggested:" muted + compact read-only TagChips + ghost xs "Add suggested" | same |
- Desktop only (DESIGN Layout); dialogs are full width with `p-4` margins below 640 px as the kit already does.

## Components
- Reuse: `SelectionBar` (two new optional callbacks, same opener pattern as `onDelete` for focus return); `Dialog` (not Popover: it hosts a combobox with its own listbox, needs focus trap, a pending lock and a partial-failure state, same as `DeletePromptsDialog`); `TagInput` unchanged (its 10-tag limit and counter apply to the tags being added); `Checkbox` 16 px in a 24 px label row; `TagChip` compact for the Suggested line; `addTags`, `tagCounts`; Sonner toasts.
- New: `BulkAddTagsDialog`, `BulkRemoveTagsDialog` (`src/features/prompts/`) — two dialogs, one task each; names and file split are a suggestion, the developer may merge them behind one prop if simpler.
- Icons: Add tags `Plus`, Remove tags `Minus` (`aria-hidden`, inherit text colour); no `Sparkles`/`WandSparkles` anywhere for suggestions: the Generator is named by `Bot`, as its badge.
- Keyboard and a11y: the bar's buttons are in tab order after Clear selection; dialog Esc goes to the TagInput first (closes suggestions, then clears text), then closes (reuse SaveToStore's `data-engaged` guard); focus returns to the opener on cancel, to the H1 when the bar is gone; checklist: Space toggles, each checkbox labelled by the tag ("debug, on 3 of 5 prompts"); results announced by the toast and the page's existing `role=status` ("Tags added to 5 prompts"); no colour-only meaning.

## Copy
| Place | Text |
|---|---|
| SelectionBar | "Add tags" · "Remove tags" (before "Delete selected") |
| Add dialog | title "Add tags to 5 prompts" (1: "Add tags to 1 prompt"); description "Tags they already have are skipped. Their other tags stay."; label "Tags"; buttons "Cancel" · "Add tags" / "Adding…" |
| Add preview | "Adds to 5 prompts." · "1 already has them." / "2 already have them." · "1 would go over 10 tags and is skipped: <title>." / "2 would go over 10 tags and are skipped: <t1>, <t2>." |
| Add errors | none "Add at least one tag." · nothing "Nothing to add. Every selected prompt already has these tags or would go over 10." |
| Remove dialog | title "Remove tags from 5 prompts"; description "Only the tags you tick are removed."; group label "Tags on the selected prompts"; row "debug" + "3 of 5"; buttons "Cancel" · "Remove 2 tags" (0 or 1 ticked: "Remove tag") / "Removing…"; empty "None of the selected prompts has tags." + "Close"; none ticked "Choose at least one tag." |
| Success toast | "Added 2 tags to 5 prompts" · with skips "Added 2 tags to 3 prompts. 2 went over 10 tags, skipped and still selected." · "Removed 2 tags from 4 prompts" |
| Partial toast | "Updated 3 of 5 prompts. 2 couldn't be updated and are still selected. Try again." |
| Total failure toast | "Couldn't add the tags. Try again." · "Couldn't remove the tags. Try again." · DB check: `TAGS_SAVE_REFUSED` |
| SaveToStore hint | "Suggested by the Generator. Edit as you like." |
| SaveToStore linked | "Suggested:" + chips · button "Add suggested" · at 10: "A prompt can have up to 10 tags." |
- Singular/plural everywhere via one helper like `promptsLabel`; counts `tabular-nums`; no exclamation marks.

## Assumptions (architect / developer confirm)
- The preview is computed from the loaded rows; the write result (per prompt: changed, unchanged, skipped, failed) decides the toast. If they differ (another tab), the toast wins.
- The bulk write does not change the list sort key (e.g. `updated_at` if the list sorts by it), so "list order unchanged" (A1) holds; if it must, the architect says so and this spec changes.
- The Generator's ≤ 3 tags arrive normalized; the dialog still runs them through `addTags` and drops what fails, silently.

## Decision log
- 2026-12-11 · over-limit prompts are skipped whole, not filled up to 10 · a partial subset of the chosen tags is a set nobody chose; skipped prompts stay selected and are named in the preview
- 2026-12-11 · bulk tags in a Dialog, not a Popover · nested combobox, focus trap, pending lock and partial-failure state; same shape as bulk delete
- 2026-12-11 · success clears the selection; failed and skipped stay selected · matches bulk delete; leftovers are what still needs work
- 2026-12-11 · linked prompt keeps its tags; suggestions offered by an explicit "Add suggested", never merged · brief: no silent merge; one click keeps the value of a fresh suggestion
- 2026-12-11 · "suggested" marked by one hint line with `Bot`, not by a per-chip style · chips become ordinary on the first edit; a second chip style adds a meaning to track; no sparkles (DESIGN)
