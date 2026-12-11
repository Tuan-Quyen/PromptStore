import { Icon } from '@/components/Icon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { SelectionBar } from '@/components/SelectionBar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/app/PageHeader'
import { Pager } from '@/components/Pager'
import { pageCount } from '@/lib/pagination'
import { useCategories } from '@/features/categories'
import type { PromptListItem } from './api'
import { DeletePromptDialog } from './DeletePromptDialog'
import { BulkTagsDialog, type BulkTagsMode } from './BulkTagsDialog'
import { DeletePromptsDialog } from './DeletePromptsDialog'
import { FacetBar } from './FacetBar'
import {
  facetCount,
  isUuid,
  NO_FACETS,
  parseFacets,
  parseListFilters,
  parseListPage,
  promptCountLabel,
  withFacets,
  withPage,
  withSearchText,
  type Facets,
} from './helpers'
import { usePromptPage, useViewTags } from './hooks'
import { PromptCard } from './PromptCard'
import { PromptSearch } from './PromptSearch'
import { useToggleFavorite } from './useToggleFavorite'

const SKELETON_CARDS = 6
/** Typing pauses this long before the text goes into the URL (PROM-AC17). */
export const SEARCH_DEBOUNCE_MS = 300
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4'

type FocusTarget = { star: string } | 'heading'
type BulkDelete = { opener: HTMLElement | null } | null
type BulkTags = { mode: BulkTagsMode; opener: HTMLElement | null } | null
type DeleteState = { prompt: PromptListItem; opener: HTMLElement | null } | null

const focusHeading = () => document.querySelector<HTMLElement>('#main-content h1')?.focus()

/** True when a key press should not start the `/` shortcut: the user is typing somewhere. */
function isTypingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/** "a", "a and b", "a, b and c". */
function joinWords(words: readonly string[]) {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** What the facets switch on, for the "no match" hint: "Tags debug and frontend". */
function describeFacets(facets: Facets) {
  return facets.tags.length ? `${facets.tags.length === 1 ? 'Tag' : 'Tags'} ${joinWords(facets.tags)}` : ''
}

/**
 * Prompt list (S-List, `/prompts`): filters live in the URL (PROM-D1, D20), cards sorted starred first, search
 * debounced 300 ms, star updates optimistic (PROM-AC15), delete behind a confirm (PROM-AC12). Ticked cards can be
 * deleted together behind one confirm (UISET-AC1); the selection is cleared when the search, a filter or the page changes.
 * The list is paged by the server (PAGE): the page lives in `?page=` and a new search or tag goes back to page 1.
 * Tag facets (UIMF, TAGU) are applied by the server, AND with category, favorites and search; the chip counts come from the tags of the whole view.
 */
export function PromptListPage() {
  const { search } = useLocation()
  const navigate = useNavigate()
  const filters = parseListFilters(search)
  const { favorites, categoryId, q } = filters
  const facets = parseFacets(search)
  const page = parseListPage(search)
  const filtersOn = facetCount(facets)
  const categories = useCategories()
  const toggleFavorite = useToggleFavorite()
  const [deleting, setDeleting] = useState<DeleteState>(null)
  const [announcement, setAnnouncement] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = useState<BulkDelete>(null)
  const [bulkTags, setBulkTags] = useState<BulkTags>(null)
  const [anchorId, setAnchorId] = useState<string | null>(null)
  // The text in the field. The URL only gets it after the debounce; a different filter starts from its own `q`.
  const [searchText, setSearchText] = useState(q)
  const filterKey = `${favorites}|${categoryId ?? ''}`
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey)
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey)
    setSearchText(q)
  }
  // The selection is ids of the cards in view: a new search or filter drops it.
  const facetKey = withFacets('', facets)
  const selectionKey = `${filterKey}|${q}|${facetKey}|${page}`
  const [focusTag, setFocusTag] = useState<string | null>(null)
  const [seenSelectionKey, setSeenSelectionKey] = useState(selectionKey)
  if (seenSelectionKey !== selectionKey) {
    setSeenSelectionKey(selectionKey)
    if (selected.size) {
      setSelected(new Set())
      setAnnouncement('Selection cleared')
    }
    setAnchorId(null)
  }
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const searchInput = useRef<HTMLInputElement>(null)
  const latestSearch = useRef(search)
  const focusAfterRender = useRef<FocusTarget | null>(null)

  useEffect(() => {
    latestSearch.current = search
  }, [search])

  // A pending write belongs to the filter it was typed under; leaving or unmounting drops it.
  useEffect(() => () => clearTimeout(searchTimer.current), [filterKey])

  // PROM-D20: `view=favorites` beats `category`; the URL is replaced, not pushed.
  useEffect(() => {
    const params = new URLSearchParams(search)
    if (params.get('view') !== 'favorites' || !params.has('category')) return
    params.delete('category')
    void navigate(`/prompts?${params.toString()}`, { replace: true })
  }, [search, navigate])

  // `/` focuses the search field when the user is not typing (DESIGN Copy and accessibility).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return
      event.preventDefault()
      searchInput.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Which part of the category filter we can trust: nothing is requested for an unknown or unvalidated id.
  const category = categoryId ? categories.categories.find((c) => c.id === categoryId) : undefined
  let gate: 'ok' | 'waiting' | 'failed' | 'unknown' = 'ok'
  if (categoryId && !category) {
    if (!isUuid(categoryId) || categories.status === 'ready') gate = 'unknown'
    else if (categories.status === 'seedFailed' || categories.status === 'error') gate = 'failed'
    else gate = 'waiting'
  }

  const query = usePromptPage({ ...filters, tags: facets.tags, page }, gate === 'ok')
  // Tags of the whole view (not the page, not the facets) for the chip counts; cached per view, so paging does not refetch it.
  const viewTags = useViewTags(filters, gate === 'ok')
  const prompts = query.data?.rows
  const total = query.data?.total ?? 0
  const servedPage = query.data?.page

  // The server served another page than the URL asked for (past the end, or a delete emptied this one): the URL follows, without a history entry.
  useEffect(() => {
    if (servedPage === undefined || query.isPlaceholderData || servedPage === page) return
    void navigate({ pathname: '/prompts', search: withPage(latestSearch.current, servedPage) }, { replace: true })
  }, [servedPage, page, query.isPlaceholderData, navigate])

  // A new page starts at the top of the list (set directly: no smooth scroll to hold back for reduced motion).
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [page])

  // D2: keep the keyboard position after a star moved or removed a card (runs after the list re-rendered).
  useEffect(() => {
    const target = focusAfterRender.current
    if (!target) return
    focusAfterRender.current = null
    if (target === 'heading') return focusHeading()
    document.querySelector<HTMLElement>(`[data-star-for="${target.star}"]`)?.focus()
  }, [prompts])

  // Only cards still in the list count (one deleted elsewhere drops out of the selection).
  const selectedPrompts = useMemo(() => (prompts ?? []).filter((p) => selected.has(p.id)), [prompts, selected])

  function clearSelection() {
    if (!selected.size) return
    setSelected(new Set())
    setAnchorId(null)
    setAnnouncement('Selection cleared')
  }

  function onSelectCard(prompt: PromptListItem, shiftKey: boolean) {
    const list = prompts ?? []
    const next = new Set(selected)
    const adding = !selected.has(prompt.id)
    const from = anchorId ? list.findIndex((p) => p.id === anchorId) : -1
    if (shiftKey && from >= 0) {
      const to = list.findIndex((p) => p.id === prompt.id)
      for (const p of list.slice(Math.min(from, to), Math.max(from, to) + 1)) {
        if (adding) next.add(p.id)
        else next.delete(p.id)
      }
    } else if (adding) next.add(prompt.id)
    else next.delete(prompt.id)
    setAnchorId(prompt.id)
    setSelected(next)
  }

  function toggleAll() {
    setAnchorId(null)
    setSelected(selectedPrompts.length === (prompts?.length ?? 0) ? new Set() : new Set((prompts ?? []).map((p) => p.id)))
  }

  /** Esc inside the grid or the bar clears the selection (a menu or dialog portalled out of them is not ours). */
  function onGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || event.defaultPrevented || !selected.size) return
    if (!event.currentTarget.contains(event.target as Node) || (event.target as HTMLElement).closest('[role="menu"]')) return
    clearSelection()
  }

  /** Bulk dialog closed: cancel returns to Delete selected; after a delete that button is gone, so the heading. */
  function returnBulkFocus(event: Event) {
    event.preventDefault()
    const opener = bulkDeleting?.opener
    if (opener?.isConnected) opener.focus()
    else focusHeading()
  }

  /** Tags dialog closed: cancel returns to its button; after a full apply the bar is gone, so the heading. */
  function returnTagsFocus(event: Event) {
    event.preventDefault()
    const opener = bulkTags?.opener
    if (opener?.isConnected) opener.focus()
    else focusHeading()
  }

  const categoryNames = useMemo(() => new Map(categories.categories.map((c) => [c.id, c.name])), [categories.categories])

  function onToggleFavorite(prompt: PromptListItem, next: boolean) {
    if (favorites && !next) {
      // The card leaves Favorites: focus goes to the next card's star, else the heading.
      const index = prompts?.findIndex((p) => p.id === prompt.id) ?? -1
      const following = index >= 0 ? prompts?.[index + 1] : undefined
      focusAfterRender.current = following ? { star: following.id } : 'heading'
    } else {
      focusAfterRender.current = { star: prompt.id }
    }
    setAnnouncement(next ? `Added "${prompt.title}" to favorites` : `Removed "${prompt.title}" from favorites`)
    toggleFavorite(prompt.id, next)
  }

  function commitSearch(value: string) {
    const next = withSearchText(latestSearch.current, value)
    if (next === (latestSearch.current || '')) return
    void navigate({ pathname: '/prompts', search: next }, { replace: true })
  }

  function typeSearch(value: string) {
    setSearchText(value)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => commitSearch(value), SEARCH_DEBOUNCE_MS)
  }

  function clearSearch() {
    clearTimeout(searchTimer.current)
    setSearchText('')
    commitSearch('')
  }

  function setFacets(next: Facets) {
    const target = withFacets(latestSearch.current, next)
    if (target === (latestSearch.current || '')) return
    void navigate({ pathname: '/prompts', search: target }, { replace: true })
  }

  /** A tag chip on a card or in the detail: adds it to the filter; already on = nothing to do. */
  function addTagFilter(tag: string) {
    if (facets.tags.includes(tag)) return
    // The grid remounts for the new view and drops focus: the facet bar gives it to the tag's chip.
    setFocusTag(tag)
    setFacets({ ...facets, tags: [...facets.tags, tag] })
  }

  function clearFacets() {
    setFacets(NO_FACETS)
  }

  function clearSearchAndFacets() {
    clearTimeout(searchTimer.current)
    setSearchText('')
    const target = withFacets(withSearchText(latestSearch.current, ''), NO_FACETS)
    void navigate({ pathname: '/prompts', search: target }, { replace: true })
  }

  /** Dialog closed: cancel returns to the menu button; after a delete the opener is gone, so the heading (FL4). */
  function returnFocus(event: Event) {
    event.preventDefault()
    const opener = deleting?.opener
    if (opener?.isConnected) opener.focus()
    else focusHeading()
  }

  const title = favorites ? 'Favorites' : category ? category.name : categoryId ? 'Prompts' : 'All prompts'
  const newPromptTo = category ? `/prompts/new?category=${encodeURIComponent(category.id)}` : '/prompts/new'

  const header = (
    <PageHeader
      title={title}
      description={favorites ? 'Your favorite prompts, newest first.' : !categoryId ? 'Search, copy and edit your saved prompts.' : undefined}
      actions={
        <>
          <PromptSearch value={searchText} onChange={typeSearch} onClear={clearSearch} inputRef={searchInput} />
          <Button asChild>
            <Link to={newPromptTo}>
              <Icon name="plus" play="hover" aria-hidden="true" />
              New prompt
            </Link>
          </Button>
        </>
      }
    />
  )

  let body
  if (gate === 'unknown') {
    body = (
      <EmptyState
        icon="folder-x"
        title="This category doesn't exist"
        action={
          <Button asChild variant="outline">
            <Link to="/prompts">Show all prompts</Link>
          </Button>
        }
      />
    )
  } else if (gate === 'failed') {
    body = <ErrorState title="Couldn't load prompts" onRetry={categories.retry} />
  } else if (gate === 'waiting' || query.isPending || (prompts?.length === 0 && page > 1 && query.isFetching)) {
    body = (
      <div className={GRID} aria-busy="true">
        <span className="sr-only">Loading prompts…</span>
        {Array.from({ length: SKELETON_CARDS }, (_, i) => (
          <Skeleton key={i} className="h-44 rounded-lg" />
        ))}
      </div>
    )
  } else if (query.isError || !prompts) {
    body = (
      <ErrorState
        title="Couldn't load prompts"
        description="Check your connection and try again."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    )
  } else if (prompts.length === 0 && filtersOn > 0) {
    body = q ? (
      <EmptyState
        icon="search-x"
        title={`No prompts match "${q}"`}
        hint={filtersOn === 1 ? '1 filter is on.' : `${filtersOn} filters are on.`}
        action={
          <Button type="button" variant="outline" onClick={clearSearchAndFacets}>
            Clear search and filters
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon="funnel-x"
        title="No prompts match these filters"
        hint={describeFacets(facets)}
        action={
          <Button type="button" variant="outline" onClick={clearFacets}>
            Clear filters
          </Button>
        }
      />
    )
  } else if (prompts.length === 0) {
    body = q ? (
      <EmptyState
        icon="search-x"
        title={`No prompts match "${q}"`}
        action={
          <Button type="button" variant="outline" onClick={clearSearch}>
            Clear search
          </Button>
        }
      />
    ) : favorites ? (
      <EmptyState icon="heart" title="No favorites yet" hint="Click the heart on a prompt to keep it here." />
    ) : category ? (
      <EmptyState
        icon="inbox"
        title={`No prompts in ${category.name}`}
        action={
          <Button asChild variant="outline">
            <Link to={newPromptTo}>New prompt</Link>
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon="inbox"
        title="No prompts yet"
        hint="Create one or generate it from an idea."
        action={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline">
              <Link to={newPromptTo}>New prompt</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/generator">
                <Icon name="bot" play="hover" aria-hidden="true" />
                Open Generator
              </Link>
            </Button>
          </div>
        }
      />
    )
  } else {
    body = (
      <>
        {selectedPrompts.length > 0 ? (
          <SelectionBar
            count={selectedPrompts.length}
            total={prompts.length}
            onToggleAll={toggleAll}
            onClear={clearSelection}
            onDelete={(opener) => setBulkDeleting({ opener })}
            onAddTags={(opener) => setBulkTags({ mode: 'add', opener })}
            onRemoveTags={(opener) => setBulkTags({ mode: 'remove', opener })}
          />
        ) : (
          <p role="status" className="mb-4 text-sm text-muted-foreground tabular-nums">
            {filtersOn > 0 && viewTags.data ? `${total} of ${promptCountLabel(viewTags.data.length)}` : promptCountLabel(total)}
          </p>
        )}
        {/* Keyed by the view: a new category, search or facet fades the cards in again; a refetch or a star does not. */}
        <div key={`${selectionKey}`} className={GRID}>
          {prompts.map((prompt, index) => (
            <PromptCard
              key={prompt.id}
              enterIndex={index}
              onSelectTag={addTagFilter}
              prompt={prompt}
              selection={{ selected: selected.has(prompt.id), anySelected: selectedPrompts.length > 0, onSelect: onSelectCard }}
              categoryName={prompt.category_id ? categoryNames.get(prompt.category_id) : undefined}
              onToggleFavorite={onToggleFavorite}
              onDelete={(p, opener) => setDeleting({ prompt: p, opener })}
            />
          ))}
        </div>
        <Pager page={page} pageCount={pageCount(total)} onPageChange={(next) => void navigate({ pathname: '/prompts', search: withPage(latestSearch.current, next) })} />
      </>
    )
  }

  return (
    <>
      {header}
      {gate === 'ok' && (
        <FacetBar rows={viewTags.data} facets={facets} onChange={setFacets} onClear={clearFacets} focusTag={focusTag} onFocusDone={() => setFocusTag(null)} />
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-6" onKeyDown={onGridKeyDown}>
        {body}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {bulkDeleting && selectedPrompts.length > 0 && (
        <DeletePromptsDialog
          prompts={selectedPrompts}
          onDeleted={(ids) => {
            const gone = new Set(ids)
            setSelected((current) => new Set([...current].filter((id) => !gone.has(id))))
          }}
          onClose={() => setBulkDeleting(null)}
          onCloseAutoFocus={returnBulkFocus}
        />
      )}
      {bulkTags && selectedPrompts.length > 0 && (
        <BulkTagsDialog
          mode={bulkTags.mode}
          prompts={selectedPrompts}
          onApplied={(remaining, message) => {
            setSelected(new Set(remaining))
            setAnchorId(null)
            setAnnouncement(message)
          }}
          onClose={() => setBulkTags(null)}
          onCloseAutoFocus={returnTagsFocus}
        />
      )}
      {deleting && (
        <DeletePromptDialog
          prompt={deleting.prompt}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </>
  )
}
