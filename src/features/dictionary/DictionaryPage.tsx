import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CORE_SLUG, type Dictionary } from '@shared/dictionary'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CHIP_CLASS } from '@/lib/chip'
import { DomainList } from './DomainList'
import { useDictionary } from './hooks'
import { KeywordSection } from './KeywordSection'
import { describeCounts, groupResults, pickDomain } from './model'

const focusHeading = () => document.querySelector<HTMLElement>('h1')?.focus()

/** Read-only Dictionary (DICT, S1): domains on the left, keyword chips on the right, a search over every domain. Click a chip for its Vietnamese meaning. */
export function DictionaryPage() {
  const dictionary = useDictionary()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState<string | null>(null)
  const [coreOpen, setCoreOpen] = useState<string | null>(null)
  const [stillEmpty, setStillEmpty] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const q = params.get('q') ?? ''
  // The box holds what was typed; the URL follows. Router updates lag fast typing, so the box never reads the URL back
  // unless the URL changed by something other than this box (Back/Forward, a link).
  const [text, setText] = useState(q)
  const written = useRef<string[]>([])
  useEffect(() => {
    const at = written.current.indexOf(q)
    if (at >= 0) written.current = written.current.slice(at + 1)
    else {
      written.current = []
      setText(q)
    }
  }, [q])
  const dict = dictionary.data
  const isEmpty = dict !== undefined && dict.domains.length === 0

  // "/" focuses the search, as the placeholder says, unless the user is typing somewhere.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (search.current && !search.current.disabled) {
        e.preventDefault()
        search.current.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const setQuery = (value: string) => {
    setText(value)
    written.current.push(value)
    const next = new URLSearchParams(params)
    if (value === '') next.delete('q')
    else next.set('q', value)
    setOpen(null)
    setParams(next, { replace: true })
  }
  const toggle = (key: string) => setOpen((current) => (current === key ? null : key))
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open !== null) {
      e.stopPropagation()
      setOpen(null)
    }
  }

  async function checkAgain() {
    const result = await dictionary.refetch()
    setStillEmpty(result.data !== undefined && result.data.domains.length === 0)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <PageHeader
        title="Dictionary"
        description={dict && !isEmpty ? `${describeCounts(dict)} Click a keyword to see its meaning. The Generator uses these keywords.` : undefined}
      />
      {dictionary.isError ? (
        <div className="p-6">
          <ErrorState
            title="Couldn't load the dictionary"
            description="Check your connection and try again."
            onRetry={() => {
              focusHeading()
              void dictionary.refetch()
            }}
            retrying={dictionary.isFetching}
          />
        </div>
      ) : isEmpty ? (
        <EmptyState
          icon="book-a"
          title="The dictionary is empty"
          hint="No keywords have been added to Supabase yet."
          action={
            <div className="flex flex-col items-center gap-2">
              <Button type="button" variant="outline" disabled={dictionary.isFetching} aria-busy={dictionary.isFetching} onClick={() => void checkAgain()}>
                {dictionary.isFetching && <Icon name="loader-circle" play="loop" aria-hidden="true" />}
                Check again
              </Button>
              <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
                {stillEmpty && !dictionary.isFetching ? 'The dictionary is still empty.' : ''}
              </p>
            </div>
          }
        />
      ) : (
        <>
          <div className="shrink-0 border-b px-6 py-3">
            <Input
              ref={search}
              type="search"
              aria-label="Search keywords"
              placeholder="e.g. coroutine, socket, smoke test (press / to focus)"
              className="max-w-md"
              value={text}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {dict === undefined ? <DictionarySkeleton /> : <Body dict={dict} q={text} params={params} open={open} toggle={toggle} coreOpen={coreOpen} setCoreOpen={setCoreOpen} clearSearch={() => setQuery('')} />}
        </>
      )}
    </div>
  )
}

function DictionarySkeleton() {
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-auto p-6 md:grid-cols-[16rem_minmax(0,1fr)]" aria-busy="true">
      <p className="sr-only">Loading the dictionary…</p>
      <div className="flex flex-col gap-2">
        {Array.from({ length: 10 }, (_, i) => (
          <Skeleton key={i} className="h-8" />
        ))}
      </div>
      <div className="flex flex-col gap-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 8 }, (_, j) => (
                <Skeleton key={j} className="h-8 w-24" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

type BodyProps = {
  dict: Dictionary
  q: string
  params: URLSearchParams
  open: string | null
  toggle: (key: string) => void
  coreOpen: string | null
  setCoreOpen: (section: string | null) => void
  clearSearch: () => void
}

function Body({ dict, q, params, open, toggle, coreOpen, setCoreOpen, clearSearch }: BodyProps) {
  const searching = q.trim() !== ''
  const domain = pickDomain(dict, params.get('domain'))
  const core = dict.domains.find((d) => d.slug === CORE_SLUG)
  const results = searching ? groupResults(dict, q) : null

  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-auto p-6 md:grid-cols-[16rem_minmax(0,1fr)] md:overflow-hidden">
      <div className="md:overflow-auto">
        <DomainList dict={dict} current={searching ? null : domain.slug} />
      </div>
      <div className="flex min-w-0 flex-col gap-6 md:overflow-auto">
        {results ? (
          results.total === 0 ? (
            <EmptyState
              icon="search-x"
              title={`No keyword matches “${q.trim()}”`}
              action={
                <Button type="button" variant="outline" onClick={clearSearch}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <>
              <h2 aria-live="polite" className="text-lg font-semibold">
                {results.total === 1 ? '1 result' : `${results.total} results`}
              </h2>
              {results.groups.map((g) => (
                <KeywordSection key={g.domain.slug} title={g.domain.name} keywords={g.keywords} scope={`search:${g.domain.slug}`} open={open} onToggle={toggle} />
              ))}
            </>
          )
        ) : (
          <>
            <h2 aria-live="polite" tabIndex={-1} className="text-lg font-semibold outline-none">
              {domain.name}
            </h2>
            {core && domain.core.length > 0 && (
              <section className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-4">
                <h3 className="text-sm font-semibold">Shared from Core technical</h3>
                <div className="flex flex-wrap gap-2">
                  {domain.core.map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-expanded={coreOpen === name}
                      data-state={coreOpen === name ? 'on' : 'off'}
                      className={`inline-flex h-8 items-center rounded-md border border-input px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${CHIP_CLASS}`}
                      onClick={() => setCoreOpen(coreOpen === name ? null : name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {core.sections
                  .filter((s) => s.name === coreOpen && domain.core.includes(s.name))
                  .map((s) => (
                    <div key={s.name} className="flex flex-col gap-2">
                      <KeywordSection title={s.name} keywords={s.keywords} scope={`core:${s.name}`} open={open} onToggle={toggle} />
                      <Link to={`/dictionary?domain=${CORE_SLUG}`} replace className="text-sm font-medium underline-offset-4 hover:underline">
                        Open Core technical
                      </Link>
                    </div>
                  ))}
              </section>
            )}
            {domain.sections.map((s) => (
              <KeywordSection key={s.name} title={s.name} keywords={s.keywords} scope={`${domain.slug}:${s.name}`} open={open} onToggle={toggle} />
            ))}
          </>
        )}
      </div>
    </div>
  )
}
