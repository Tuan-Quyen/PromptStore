import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { CHIP_CLASS, CHIP_COUNT_CLASS } from '@/lib/chip'
import type { PromptListItem } from './api'
import { facetChips, KIND_CHIPS, type Facets, type KindKey } from './helpers'
import { TagChip } from './TagChip'

/** Tag chips shown before "+N more" (about one line at 1024 px); selected tags are always shown. */
export const TAG_CHIPS_VISIBLE = 8

const GENERATOR_HINT = 'Saved from a Generator session that is still linked'

type Props = {
  /** Rows of the current view (category, favorites and search applied by the server), before the facets. Absent while loading (or after a failure with nothing loaded): the chips stay, without counts. */
  rows?: readonly PromptListItem[]
  facets: Facets
  favoritesView: boolean
  onChange: (facets: Facets) => void
  onClear: () => void
  /** Focus this tag's chip once it is on (a tag clicked on a card moved the focus away); `onFocusDone` follows. */
  focusTag?: string | null
  onFocusDone?: () => void
}

type Pending = { tags: { tag: string; count?: number; pressed: boolean }[]; kinds: { key: KindKey; label: string; count?: number; pressed: boolean }[] }

/** Chips before the rows are known: every derived chip, enabled, and the selected tags, none with a count. */
function pendingChips(facets: Facets, favoritesView: boolean): Pending {
  return {
    tags: facets.tags.map((tag) => ({ tag, pressed: true })),
    kinds: KIND_CHIPS.filter(({ key }) => !(key === 'favorites' && favoritesView)).map(({ key, label }) => ({ key, label, pressed: facets[key] })),
  }
}

/**
 * Facet bar under the page header (UIMF): chips for the derived facets, then a Tags row. Everything is AND; a chip's
 * count is the rows left if it is added (a pressed chip shows the current result size) and unselected chips at 0
 * are hidden. Presentational: the URL and the counts' inputs are the page's.
 */
export function FacetBar({ rows, facets, favoritesView, onChange, onClear, focusTag, onFocusDone }: Props) {
  const [expanded, setExpanded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  // Chips reorder when one flips (a browser drops focus on a moved node): the chip that was toggled gets focus back.
  const keepFocus = useRef<{ tag: string; pressed: boolean } | null>(null)
  useEffect(() => {
    const want = keepFocus.current ?? (focusTag ? { tag: focusTag, pressed: true } : null)
    if (!want || facets.tags.includes(want.tag) !== want.pressed) return
    keepFocus.current = null
    const chip = [...(root.current?.querySelectorAll<HTMLElement>('button[aria-pressed]') ?? [])].find(
      (el) => el.getAttribute('aria-label') === `Filter by tag ${want.tag}`,
    )
    chip?.focus()
    if (focusTag === want.tag) onFocusDone?.()
  })
  const chips = rows ? facetChips(rows, facets, { favoritesView }) : pendingChips(facets, favoritesView)
  const hasTags = chips.tags.length > 0
  const limit = Math.max(TAG_CHIPS_VISIBLE, facets.tags.length)
  const shown = expanded ? chips.tags : chips.tags.slice(0, limit)
  const hidden = chips.tags.length - shown.length
  const active = chips.tags.some((c) => c.pressed) || chips.kinds.some((c) => c.pressed)
  if (!hasTags && chips.kinds.length === 0) return null

  const toggleTag = (tag: string) => {
    keepFocus.current = { tag, pressed: !facets.tags.includes(tag) }
    onChange({ ...facets, tags: facets.tags.includes(tag) ? facets.tags.filter((t) => t !== tag) : [...facets.tags, tag] })
  }
  const toggleKind = (key: KindKey, on: boolean) => onChange({ ...facets, [key]: on })

  return (
    <div ref={root} className="flex flex-col gap-2 border-b px-6 py-2">
      <div className="flex items-center justify-between gap-3">
        <div role="group" aria-label="Filter prompts" className="flex flex-wrap items-center gap-1.5">
          {chips.kinds.map(({ key, label, count, pressed }) => (
            <Toggle
              key={key}
              variant="outline"
              size="sm"
              pressed={pressed}
              onPressedChange={(on) => toggleKind(key, on)}
              title={key === 'generator' ? GENERATOR_HINT : undefined}
              aria-describedby={key === 'generator' ? 'facet-generator-hint' : undefined}
              className={CHIP_CLASS}
            >
              {label}
              {count !== undefined && <span className={CHIP_COUNT_CLASS}>{count}</span>}
            </Toggle>
          ))}
          <span id="facet-generator-hint" className="sr-only">
            {GENERATOR_HINT}
          </span>
        </div>
        {active && (
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        )}
      </div>
      {hasTags && (
        <div className="flex items-start gap-2">
          <span className="pt-1 text-xs font-medium text-muted-foreground">Tags</span>
          <div role="group" aria-label="Filter by tags (all selected must match)" className="flex flex-wrap items-center gap-1.5">
            {shown.map(({ tag, count, pressed }) => (
              <TagChip key={tag} tag={tag} count={count} pressed={pressed} onSelect={toggleTag} />
            ))}
            {(hidden > 0 || expanded) && chips.tags.length > limit && (
              <Button type="button" variant="ghost" size="xs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Show fewer' : `+${hidden} more`}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
