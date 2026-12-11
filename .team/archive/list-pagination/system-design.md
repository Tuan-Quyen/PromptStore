# list-pagination — system design

Status: done

> Story PAGE. Contract and user decisions: `.team/stories/PAGE.json`. Page size 20, server-side range + exact count, select all = current page, Library one merged pager.

## Approach
- Both lists ask Supabase for one page: `select(cols, { count: 'exact' })` + `.range(from, to)` (supabase-js docs: `range` is 0-based inclusive; `count: 'exact'` returns `count` with the rows). Every filter the list shows moves to the query, so the page and the count agree.
- Prompts: the tag facet moves server-side (`contains('tags', …)`). Chip counts need every row of the view, so a second lightweight query `select('tags')` (view filters, no tags, no range) feeds `facetChips` unchanged in logic.
- Library: one query ordered `type, name, plugin, id` (commands before skills, since `'command' < 'skill'`), split on the client into the two sections for the rows on this page; section headings show totals from the count. The full `useLibrary()` query stays as is for chips, detail, picker, refs, `checkRoom`, `classify`.
- Out-of-range page: the api serves the last page and returns the page it served; the screen writes that back (URL for prompts, state for Library). The same path handles "a delete emptied this page → previous page".
- Mutations keep their instant cache patch, then refetch the current page (a patch alone would leave 19 cards or a stale order).
- Trade-off chosen: one extra small query per view (prompts tags, Library command count) for correct counts, over denormalised counters or an RPC; and Library search as one tested `.or()` encoder (`library/api.ts:orSearch`) over a migration (user decision 2026-12-11), at the cost of one documented exception to PROM-E9.

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `src/lib/pagination.ts` (new) | `PAGE_SIZE` (20), `pageCount(total)` (≥ 1), `pageRange(page)` → `{ from, to }`, `parsePage(raw)` (int ≥ 1, else 1) |
| shared | `src/components/Pager.tsx` (new) | Shared pager (contract below), built from `ui/button` + lucide chevrons |
| shared | `src/lib/searchPattern.ts` (moved from `src/features/prompts/searchPattern.ts`, test moves too) | `toIlike` unchanged; prompts `api.ts` import updated; Library uses it |
| prompts api | `src/features/prompts/api.ts` | `listPage`, `listViewTags`, `tagsLiteral`; `list` removed if no caller remains (grep first) |
| prompts keys/hooks | `keys.ts`, `hooks.ts`, `useToggleFavorite.ts` | Page key + view-tags key; `usePromptPage`, `useViewTags`; cache patches read the page shape; every list mutation refetches |
| prompts UI | `helpers.ts`, `FacetBar.tsx`, `PromptListPage.tsx` | `?page=`; reset on filter change; clamp; chips from view tags; status line uses totals; `Pager` below the grid |
| library api/keys/hooks | `src/features/library/api.ts`, `hooks.ts`, `src/lib/queryKeys.ts` | `listPage`; `queryKeys.libraryPage(args)` under `['library','page']`; mutations also invalidate it |
| library UI | `LibraryPage.tsx`, `LibraryList.tsx`, `model.ts` | Page state, debounced server search, sections from page rows with total counts, `Pager` below the list |
| data | none | No migration (user decision 2026-12-11) |

## Contracts
- **`src/lib/pagination.ts`**: `PAGE_SIZE = 20`; `pageRange(p) = { from: (p-1)*PAGE_SIZE, to: p*PAGE_SIZE - 1 }`; `pageCount(total) = max(1, ceil(total / PAGE_SIZE))`.
- **`Pager`** `{ page: number; pageCount: number; onPageChange(page: number): void }` → `<nav aria-label="Pagination">` with "Previous page" / "Next page" icon buttons (disabled at the ends) and the text "Page {page} of {pageCount}". Renders nothing when `pageCount ≤ 1`. Focus stays on the pressed button.
- **Out-of-range rule (both `listPage`)**: if the page query fails with PostgREST `PGRST103` (range not satisfiable) or returns 0 rows for `page > 1`, run one head count (`select('id', { count: 'exact', head: true })`, same filters), then: total 0 → `{ rows: [], total: 0, page: 1 }`; else rerun for `pageCount(total)`. Any other error throws as today. `unverified`: whether `.range()` past the end answers 416/PGRST103 or 200 `[]` on this project; both are handled and both are unit-tested.
- **`prompts/api.ts:listPage(args)`**
  - Request `PromptPageArgs = PromptFilters & { tags: string[]; page: number }`.
  - Query: `prompts.select(LIST_COLUMNS, { count: 'exact' })`; `eq is_favorite` / `eq category_id` / `ilike search_text` exactly as `list` today; `tags.length` → `.contains('tags', tagsLiteral(tags))`; order `is_favorite desc, updated_at desc, id asc` (`id` = tie-breaker so pages never repeat or skip a row); `.range(from, to)`.
  - Response `PromptPage = { rows: PromptListItem[]; total: number; page: number }` (`page` = the page served).
  - `tagsLiteral(tags)` = `{"a","b"}`: each tag double-quoted, `\` and `"` backslash-escaped. Needed because tags may hold spaces, quotes, braces or backslashes (`shared/tags.ts:checkTag` only bans commas and control chars). Passed as a string so supabase-js sends it raw as `cs.<literal>` (`unverified` against `@supabase/postgrest-js` `contains`; developer checks the source in `node_modules`).
- **`prompts/api.ts:listViewTags(filters: PromptFilters)`** → `{ tags: string[] }[]`: `select('tags')` with the same favorites / category / `q` filters, no tags, no range, no order. `null` tags read as `[]`.
- **Prompt keys**: `promptKeys.list(args: PromptPageArgs)` (still under `lists`, so `key[2].favorites` keeps working in `useToggleFavorite`); `promptKeys.viewTags(filters)` = `[...PROMPTS_KEY_PREFIX, 'viewTags', filters]` (outside `lists`: different data shape). Helper `refreshLists(qc)` invalidates `lists` and `viewTags`.
- **Prompt hooks**: `usePromptPage(args, enabled)` with `placeholderData` = previous data only when the previous key differs by `page` alone (no skeleton flash on paging; a filter change still shows the skeleton as today). `useViewTags(filters, enabled)`.
- **Prompt mutations** (cache data is now `PromptPage`): a shared `patchPages(qc, fn)` maps `rows` of every `lists` entry.
  - Delete / bulk delete: patch out the ids (instant), then `refreshLists`.
  - Bulk tags: patch tags in place, then `refreshLists` (a tag change can move rows in or out of a tag-filtered page).
  - Star (`useToggleFavorite`): optimistic `sortPrompts` within the page as today; when the last pending star settles, always `refreshLists` (today only after a revert). This also heals a delete refetch that raced an in-flight star.
  - Create / update: unchanged (already invalidate `lists`; add `viewTags`).
- **Prompt URL** (`helpers.ts`): `parseListPage(search)` = `parsePage(params.get('page'))`; `withPage(search, n)` sets `page`, removes it for 1. `withSearchText` and `withFacets` drop `page`; category / favorites links from the sidebar carry none. Pager → `navigate` push (Back returns to the previous page); clamp → `navigate` replace with `withPage(search, data.page)` when `data.page !== requested`.
- **Prompt page UI rules**: selection key gains the page (a page change clears ticks, like a filter change); select all = `prompts` = the page rows (no code change: `toggleAll` already uses them); status line = `total` (`promptCountLabel(total)`; with tags on `"{total} of {promptCountLabel(viewTags.length)}"`); empty states use `total === 0`; `FacetBar rows` = view tags (prop typed `readonly { tags: string[] }[]`; `applyFacets` / `facetChips` generic over `{ tags }`, logic unchanged); grid scrolls to top on page change; `Pager` below the grid inside the scroll pane.
- **`library/api.ts:listPage(args)`**
  - Request `LibraryPageArgs = { q: string; type: TypeFilter; plugins: readonly string[]; page: number }`.
  - Query: `library_items.select(COLUMNS, { count: 'exact' })`, `.in('type', type === 'all' ? ['command','skill'] : [type])`, `plugins.length` → `.in('plugin', plugins)`, `q.trim()` → `.or(orSearch(q))`; order `type, name, plugin, id`; `.range`.
  - `orSearch(q)` = `name.ilike.<v>,description.ilike.<v>`, `<v>` = `toIlike(q.trim())` double-quoted per PostgREST, `\` and `"` inside backslash-escaped (commas, parentheses, dots, colons stay in the value); unit-tested in `library/api.test.ts`. The only hand-built `.or()` in the app (PROM-E9 exception).
  - Section counts: `type === 'all'` → one parallel head count with `type = 'command'`; `commands = that`, `skills = total - commands`. Otherwise the chosen type = `total`, the other 0.
  - Response `LibraryPage = { rows: LibraryRow[]; total: number; commands: number; skills: number; page: number }`. Errors as prompts.
- **Library keys/hooks**: `queryKeys.libraryPages = ['library','page']`, `queryKeys.libraryPage(args)`; `useLibraryPage(args)` (same `placeholderData` rule). `useImportItems`, `useSaveItems`, `useRemoveLibraryItems` invalidate `library` and `libraryPages`. `useLibrary` untouched.
- **Library page UI rules**: `page` is local state (the filters are local state today); `query` → request through a 300 ms debounce (`SEARCH_DEBOUNCE_MS`, as prompts; the field updates instantly); `page` resets to 1 and ticks clear when debounced query, type or plugins change, ticks also clear on page change; `data.page !== page` → `setPage(data.page)`. Sections: `model.ts:splitPage(rows)` → `{ commands, skills }` keeping server order; `LibraryList` takes `counts: { commands; skills }` and shows a section only when it has rows on this page (with a single type filter its section always shows); heading `Commands ({counts.commands})`. Select all / Shift ranges = page rows. "No items match" when `total === 0`; `matchText` from `total`. Plugin chips, detail pane, dialogs, `deletingItems`, `chosen` keep reading `useLibrary().data`. `Pager` below `LibraryList` in the list pane.

## Data and migrations
- None (user decision 2026-12-11: no migration). Library search = `.or()` of `name.ilike` / `description.ilike` (`library/api.ts:orSearch`); prompts unchanged.
- dba gate 2026-12-11, hosted (28 prompts, 37 library rows, 1 user, collation en_US.UTF-8), EXPLAIN ANALYZE as `authenticated` with JWT claims, read-only txn:
  - prompts page (fav + `search_text ilike` + `tags @>` + `count(*) over ()`): Index Scan `prompts_user_favorite_updated_idx`, Incremental Sort on `id`, 0.19 ms; unfiltered: Seq Scan + sort, 0.24 ms.
  - library page (`type in`, or-ilike, offset 20): Seq Scan + quicksort 25 kB, 0.35 ms. RLS `user_id = (InitPlan)` present on both.
- No index added: GIN `(tags)` and trigram on name/description pay off only at thousands of rows per user; revisit past ~5k prompts or if the Library cap (500, `0004 sync`) rises.
- Limits: `listViewTags` / `listTags` capped by PostgREST max-rows (Supabase default 1000) — chip counts wrong past 1000 prompts in a view.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Postgres collation orders `name` differently from JS `localeCompare` (case, accents) | Library order may shift slightly from today | Names are mostly lowercase kebab-case; accepted; qa eyeballs the live order. `unverified`: DB collation of this project |
| PostgREST `max-rows` (Supabase default 1000) caps `listViewTags` | Chip counts wrong past 1000 prompts in one view | Same cap `list` has today; accepted for a one-admin store; note in backlog |
| Extra requests: prompts 2 per view (page + tags), Library 2–3 per page (page, command count, plus the existing full list) | Small latency | Parallel; view-tags cached per filters so paging does not refetch it |
| Refetch after delete races an in-flight star | Brief star flicker | Star settle always refreshes (Contracts) |
| Library cap 500 and full list already loaded: server paging gives no load saving there | Cost without a performance gain | User decision 2026-12-11; see Rejected alternatives for the cheaper option |

## Rejected alternatives
- Library paged on the client over `useLibrary().data` (no new query, no migration, same pager) — cheaper and the rows are already loaded (≤ 500), but the user chose server-side paging for both lists; reopen only if the user wants it.
- Chip counts from the current page only — wrong counts (they must describe the whole view).
- RPC returning page + facet counts in one call — fewer requests, but a new DB function and a second query path to keep in step; not needed at this size.
- Section-aware paging (each section paged alone) — the user chose one merged pager.
- Library page in the URL — its filters are local state; one URL param alone would restore a page without its filters.
- Generated `library_items.search_text` (migration 0008) — keeps the no-`.or()` rule and mirrors prompts, but the user declined a migration (2026-12-11).

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Dropped (user decision 2026-12-11: no migration; Library search = `orSearch`, built in step 4) | – | – | – |
| 2 | Shared: `pagination.ts`, `Pager` + its test, move `searchPattern` to `src/lib` (update prompts `api.ts` import only) | `src/lib/pagination.ts`, `src/components/Pager.tsx`, `src/components/Pager.test.tsx`, `src/lib/searchPattern.ts` (+ test), `src/features/prompts/api.ts` (import line) | – | supports all |
| 3 | Prompts data: `listPage`, `listViewTags`, `tagsLiteral`, keys, hooks, page-shaped cache patches, star settle refresh; grep and fix other readers of `promptKeys.lists` / `list()` | `src/features/prompts/{api.ts,api.test.ts,keys.ts,hooks.ts,useToggleFavorite.ts}` (+ their tests) | 2 | PAGE-1, PAGE-2 |
| 4 | Library data: `listPage`, keys, hooks invalidation, `splitPage` | `src/features/library/{api.ts,api.test.ts,hooks.ts,model.ts}`, `src/lib/queryKeys.ts` | 2 | PAGE-7 |
| 5 | Prompt list UI: URL page, reset, clamp, chips from view tags, totals, Pager | `src/features/prompts/{helpers.ts,FacetBar.tsx,PromptListPage.tsx,PromptListPage.test.tsx}` (+ `helpers.test.ts`, `FacetBar.test.tsx` if present) | 2, 3 | PAGE-3, PAGE-4, PAGE-5, PAGE-6 |
| 6 | Library UI: page state, debounced search, sections with totals, Pager | `src/features/library/{LibraryPage.tsx,LibraryList.tsx,LibraryPage.test.tsx}` (+ `LibraryList.test.tsx` if present) | 2, 4 | PAGE-8, PAGE-9 |

Parallel groups: A = 2; B = 3 ∥ 4; C = 5 ∥ 6.

Acceptance tests (`contract.accept`, renamed / added):
- PAGE-1 `src/features/prompts/api.test.ts::listPage requests one page of 20 with filters and tags and returns the total count` (renamed: `list` → `listPage`, tags added)
- PAGE-2 `src/features/prompts/api.test.ts::listPage serves the last page when the requested page is past the end` (new)
- PAGE-3 `src/features/prompts/PromptListPage.test.tsx::pager moves between pages, page lives in the URL and resets on filter change`
- PAGE-4 `src/features/prompts/PromptListPage.test.tsx::select all ticks only the cards on the current page`
- PAGE-5 `src/features/prompts/PromptListPage.test.tsx::tag chip counts cover the whole view, not only the current page` (new)
- PAGE-6 `src/features/prompts/PromptListPage.test.tsx::a page emptied by a delete moves to the previous page` (new)
- PAGE-7 `src/features/library/api.test.ts::listPage requests one page of 20 with search, type and plugin filters and returns the total count`
- PAGE-8 `src/features/library/LibraryPage.test.tsx::one pager below the merged Commands and Skills list moves between pages`
- PAGE-9 `src/features/library/LibraryPage.test.tsx::sections show only the rows on the page with total counts in their headings` (new)

`ARCHITECTURE.md` Prompt list, PROM-E9 and Library rewritten after build (2026-12-11).

## Decision log
- 2026-12-11 · Range + exact count per list, served page returned by the api and written back by the screen · one rule covers out-of-range URLs and deletes that empty a page
- 2026-12-11 · Tag facet server-side with a quoted array literal; chip counts from a separate `select('tags')` of the view · counts must cover the whole view; tags may contain quotes and spaces
- 2026-12-11 · Order gains `id` as last key on both lists · ties would repeat or skip rows across pages
- 2026-12-11 · Library search = `library/api.ts:orSearch` (`.or()` of name / description `ilike`, `toIlike` pattern, double-quoted, `\` and `"` escaped, tested); no migration; PROM-E9 gains this one exception · user decision 2026-12-11 (server-side Library, no schema change)
- 2026-12-11 · Library page in local state, prompts page in the URL · Library filters are local state today
- 2026-12-11 · Every list mutation refetches the current page after its patch; star settle always refreshes · a patch alone leaves short or misordered pages
