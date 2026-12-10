import { useEffect, useId, useImperativeHandle, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react'
import { TAG_DOMAINS, TAG_TASKS } from '@shared/tags'
import { cn } from '@/lib/utils'
import { useTagSuggestions } from './hooks'
import { TagChip } from './TagChip'
import { addTags, normalizeTag, TAG_DUPLICATE, TAGS_LIMIT, TAGS_MAX } from './tags'

const TAGS_HINT = 'Up to 10 words like debug or front-end. Use them to filter the list.'
const SUGGESTIONS_FAILED = "Couldn't load tags. You can still type one."
const NO_MATCH = 'No matching tags. Press Enter to add it.'
/** The counter appears from here, so the limit is never a surprise. */
const COUNTER_FROM = 8

/** What a submit needs from the field (FL1a): commit the pending text first, then know whether the save may go on. */
export type TagInputHandle = {
  /** Commits pending text like Enter. `ok` is false for text that cannot be a tag (it stays, with its error, and the field takes focus); a duplicate is dropped and `ok` stays true. `tags` is the list after the commit. */
  flush: () => { ok: boolean; tags: string[] }
}

type Props = {
  /** The id the label points at; lands on the input. */
  id?: string
  value: readonly string[]
  onChange: (tags: string[]) => void
  /** Filled with the handle a form uses at submit. */
  handleRef?: RefObject<TagInputHandle | null>
  /** True while text is typed and not yet a chip, so the form counts as changed. */
  onPendingChange?: (pending: boolean) => void
  disabled?: boolean
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

type Option = { key: string; tag: string; label: string; count?: number }

/**
 * Tag field (UIMF, design TagInput): chips plus a combobox. Enter or a comma adds, a pasted "a, b, c" adds three,
 * Backspace on empty removes the last chip, suggestions are every tag the owner uses, then the shared task and domain vocabulary (TAGU), `Create "xyz"` offers a
 * new one. Text is normalized by `tags.ts`; a refused tag keeps the typed text and says why under the field.
 */
export function TagInput({ id, value, onChange, handleRef, onPendingChange, disabled, 'aria-describedby': describedBy, 'aria-invalid': invalid }: Props) {
  const uid = useId()
  const listId = `${uid}-list`
  const hintId = `${uid}-hint`
  const messageId = `${uid}-message`
  const input = useRef<HTMLInputElement>(null)
  const suggestions = useTagSuggestions()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [error, setError] = useState<string | null>(null)

  const query = text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()
  const known = suggestions.data ?? []
  // The owner's own tags first (by count), then the shared task and domain vocabulary not already listed.
  const options: Option[] = known
    .filter((s) => !value.includes(s.tag) && s.tag.includes(query))
    .map((s) => ({ key: s.tag, tag: s.tag, label: s.tag, count: s.count }))
  for (const tag of [...TAG_TASKS, ...TAG_DOMAINS]) {
    if (!value.includes(tag) && tag.includes(query) && !known.some((s) => s.tag === tag)) options.push({ key: tag, tag, label: tag })
  }
  const created = normalizeTag(text)
  const hasMatch = options.length > 0
  if (created !== null && !value.includes(created) && !known.some((s) => s.tag === created) && !options.some((o) => o.tag === created)) {
    options.push({ key: `create:${created}`, tag: created, label: `Create "${created}"` })
  }
  const loading = suggestions.isPending
  const failed = suggestions.isError
  const visible = open && !disabled && (loading || failed || options.length > 0 || query !== '')
  const message = error ?? (value.length >= TAGS_MAX ? TAGS_LIMIT : null)

  function commit(raw: string) {
    const result = addTags(value, raw)
    const added = result.tags.length !== value.length
    if (added) onChange(result.tags)
    setError(result.error ?? null)
    // A refused tag keeps its text so it can be fixed; anything that went in is done with.
    setText(result.error && !added ? raw.replace(/,/g, ' ') : '')
    setActive(-1)
    setOpen(false)
  }

  // Arrow keys move the highlight through a list that scrolls: keep it in view.
  useEffect(() => {
    if (visible && active >= 0) document.getElementById(`${uid}-option-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [visible, active, uid])

  useEffect(() => {
    onPendingChange?.(text.trim() !== '')
  }, [text, onPendingChange])

  /** Pending text as Enter would take it; `refocus`: an invalid one pulls focus back (submit), never on blur. */
  function settle(refocus: boolean): { ok: boolean; tags: string[] } {
    if (text.trim() === '') return { ok: true, tags: [...value] }
    const tag = normalizeTag(text)
    if (tag !== null && value.includes(tag)) {
      setText('')
      setError(TAG_DUPLICATE(tag))
      return { ok: true, tags: [...value] }
    }
    const result = addTags(value, text)
    if (result.error) {
      setError(result.error)
      if (refocus) input.current?.focus()
      return { ok: false, tags: [...value] }
    }
    onChange(result.tags)
    setText('')
    setError(null)
    return { ok: true, tags: result.tags }
  }

  useImperativeHandle(handleRef, () => ({ flush: () => settle(true) }))

  function onText(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value
    if (next.includes(',')) {
      commit(next)
      return
    }
    setText(next)
    setError(null)
    setActive(-1)
    setOpen(true)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    switch (event.key) {
      case 'Enter':
        // Never submits the surrounding form.
        event.preventDefault()
        if (visible && active >= 0 && options[active]) commit(options[active].tag)
        else commit(text)
        break
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        setOpen(true)
        if (options.length === 0) break
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive(active < 0 ? (step === 1 ? 0 : options.length - 1) : (active + step + options.length) % options.length)
        break
      }
      case 'Escape':
        if (visible) {
          event.preventDefault()
          setOpen(false)
          setActive(-1)
        } else if (text !== '' || error) {
          event.preventDefault()
          setText('')
          setError(null)
        }
        break
      case 'Backspace':
        if (text === '' && value.length > 0) {
          setError(null)
          onChange(value.slice(0, -1))
        }
        break
    }
  }

  return (
    <div data-slot="tag-input" className="relative flex flex-col gap-1.5">
      <div
        data-invalid={error !== null || invalid ? 'true' : undefined}
        onClick={(event) => {
          if (event.target === event.currentTarget) input.current?.focus()
        }}
        className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-control px-2 py-1 shadow-xs inset-shadow-glass focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/20 data-[invalid=true]:border-destructive data-[invalid=true]:ring-destructive/20"
      >
        {value.map((tag) => (
          <TagChip
            key={tag}
            tag={tag}
            onRemove={disabled ? undefined : () => onChange(value.filter((t) => t !== tag))}
            className="animate-in fade-in-0 duration-(--motion-duration-fast) ease-out"
          />
        ))}
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={visible}
          aria-controls={visible ? listId : undefined}
          aria-activedescendant={visible && active >= 0 ? `${uid}-option-${active}` : undefined}
          aria-describedby={[describedBy, hintId, message ? messageId : undefined].filter(Boolean).join(' ')}
          aria-invalid={error !== null || invalid ? true : undefined}
          data-engaged={visible || text !== '' ? 'true' : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={value.length === 0 ? 'Add a tag' : undefined}
          value={text}
          onChange={onText}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setOpen(false)
            setActive(-1)
            settle(false)
          }}
          className="min-w-24 flex-1 bg-transparent py-0.5 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
        />
      </div>

      {visible && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Tag suggestions"
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md inset-shadow-glass animate-in fade-in-0 duration-(--motion-duration-fast) ease-out"
        >
          {loading && (
            <li role="presentation" className="px-2 py-1.5 text-sm text-muted-foreground">
              Loading tags…
            </li>
          )}
          {failed && (
            <li role="presentation" className="px-2 py-1.5 text-sm text-muted-foreground">
              {SUGGESTIONS_FAILED}
            </li>
          )}
          {!loading && !failed && !hasMatch && query !== '' && (
            <li role="presentation" className="px-2 py-1.5 text-sm text-muted-foreground">
              {NO_MATCH}
            </li>
          )}
          {options.map((option, index) => (
            <li
              key={option.key}
              id={`${uid}-option-${index}`}
              role="option"
              aria-selected={index === active}
              // Keep focus in the input: a click must not blur it first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                commit(option.tag)
                input.current?.focus()
              }}
              className={cn(
                'flex cursor-default items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm',
                index === active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
              )}
            >
              <span className="truncate">{option.label}</span>
              {option.count !== undefined && <span className="tabular-nums text-muted-foreground">{option.count}</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-start justify-between gap-2 text-sm">
        <div className="flex min-w-0 flex-col gap-1">
          <p id={hintId} className="text-muted-foreground">
            {TAGS_HINT}
          </p>
          <p id={messageId} aria-live="polite" className="text-destructive">
            {message}
          </p>
        </div>
        {value.length >= COUNTER_FROM && (
          <span className={cn('text-xs tabular-nums', value.length >= TAGS_MAX ? 'text-foreground' : 'text-muted-foreground')}>
            {value.length}/{TAGS_MAX}
          </span>
        )}
      </div>
    </div>
  )
}
