import { Icon } from '@/components/Icon'
import { memo, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isValidDefault, type TemplateVariable } from './template/template'
import { VARIABLE_META_MAX, type VariableMeta, type VariableMetaEntry } from './template/variableMeta'

// UI copy of the Template config panel (PTE-AC10, AC14, E4), declared once.
export const NAME_ERROR = 'Use letters, digits and _, not starting with a digit'
export const DEFAULT_ERROR = 'A default cannot contain } or a line break'
export const CONTENT_WOULD_EXCEED = 'Content would exceed 100,000 characters'

/** Messages under a row's Hint and Example (from the form's validation). */
export type RowErrors = { hint?: string; example?: string }

type Props = {
  /** Rows, in first-appearance order. Derived from the deferred content (PTE-E16). */
  variables: readonly TemplateVariable[]
  /**
   * Default per name read from the CURRENT content, never the deferred copy: a controlled input fed from a lagging
   * value reverts what is typed (PTE-AC12, E16).
   */
  defaults: ReadonlyMap<string, string | null>
  meta: ReadonlyMap<string, VariableMetaEntry>
  errors: ReadonlyMap<string, RowErrors>
  /** Rewrites every occurrence of `name` to carry `value` as its default. */
  onDefault: (name: string, value: string) => void
  onMeta: (name: string, patch: Partial<VariableMeta>) => void
  /** Called on the opener click, before focus leaves Content: the editor remembers the selection. */
  onQuickAddOpen: () => void
  /** Inserts `{{name}}`; returns the message to show, or null when it was inserted. */
  onQuickAdd: (name: string) => string | null
}

/** Counter shown from 80% of the limit (DESIGN Components: Input). */
function Counter({ length }: { length: number }) {
  if (length < VARIABLE_META_MAX * 0.8) return null
  return (
    <p className={`text-xs tabular-nums @2xs/vars:col-start-2 ${length > VARIABLE_META_MAX ? 'text-destructive' : 'text-muted-foreground'}`}>
      {length} / {VARIABLE_META_MAX}
    </p>
  )
}

type RowProps = {
  name: string
  defaultValue: string
  hint: string
  example: string
  errors: RowErrors | undefined
  onDefault: Props['onDefault']
  onMeta: Props['onMeta']
}

// Memoised: with hundreds of variables a keystroke in Content must not re-render every row (PTE-E16).
const VariableRow = memo(function VariableRow({ name, defaultValue, hint, example, errors, onDefault, onMeta }: RowProps) {
  const id = useId()
  const [defaultError, setDefaultError] = useState<string | null>(null)
  const defaultMessageId = `${id}-default-message`

  return (
    <li className="relative rounded-md border bg-card p-3">
      <h3 className="font-mono text-sm font-semibold [overflow-wrap:anywhere]">{name}</h3>
      <div className="mt-2 grid grid-cols-1 items-center @2xs/vars:grid-cols-[4rem_minmax(0,1fr)] gap-2">
        <Label htmlFor={`${id}-default`} className="text-xs">
          Default<span className="sr-only"> for {name}</span>
        </Label>
        <Input
          id={`${id}-default`}
          className="h-8 font-mono text-sm"
          autoComplete="off"
          spellCheck={false}
          placeholder="None"
          value={defaultValue}
          aria-invalid={defaultError ? true : undefined}
          aria-describedby={defaultError ? defaultMessageId : undefined}
          onChange={(event) => {
            // A single-line input already strips line breaks; this keeps a pasted one out as well (PTE-AC14).
            const next = event.target.value.replace(/[\r\n]/g, '')
            if (!isValidDefault(next)) {
              setDefaultError(DEFAULT_ERROR)
              return
            }
            setDefaultError(null)
            onDefault(name, next)
          }}
          onBlur={() => setDefaultError(null)}
        />
        <p id={defaultMessageId} aria-live="polite" className={defaultError ? 'text-xs text-destructive @2xs/vars:col-start-2' : 'sr-only'}>
          {defaultError}
        </p>

        <Label htmlFor={`${id}-hint`} className="text-xs">
          Hint<span className="sr-only"> for {name}</span>
        </Label>
        <Input
          id={`${id}-hint`}
          className="h-8 text-sm"
          autoComplete="off"
          placeholder="What to enter"
          value={hint}
          aria-invalid={errors?.hint ? true : undefined}
          aria-describedby={errors?.hint ? `${id}-hint-message` : undefined}
          onChange={(event) => onMeta(name, { hint: event.target.value })}
        />
        <Counter length={hint.length} />
        {errors?.hint && (
          <p id={`${id}-hint-message`} className="text-xs text-destructive @2xs/vars:col-start-2">
            {errors.hint}
          </p>
        )}

        <Label htmlFor={`${id}-example`} className="text-xs">
          Example<span className="sr-only"> for {name}</span>
        </Label>
        <Input
          id={`${id}-example`}
          className="h-8 text-sm"
          autoComplete="off"
          placeholder="A sample value"
          value={example}
          aria-invalid={errors?.example ? true : undefined}
          aria-describedby={errors?.example ? `${id}-example-message` : undefined}
          onChange={(event) => onMeta(name, { example: event.target.value })}
        />
        <Counter length={example.length} />
        {errors?.example && (
          <p id={`${id}-example-message`} className="text-xs text-destructive @2xs/vars:col-start-2">
            {errors.example}
          </p>
        )}
      </div>
    </li>
  )
})

/**
 * Left half of the Template config split (PTE-AC1): the template's variables with a sticky "Add variable" header.
 * Names are read-only here (rename and delete are Content edits). It owns only the quick-add input state and never
 * touches the textarea (system design § Editor).
 */
export function VariablePanel({ variables, defaults, meta, errors, onDefault, onMeta, onQuickAddOpen, onQuickAdd }: Props) {
  const headingId = useId()
  const messageId = useId()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const refocusOpener = useRef(false)

  // Esc closes the field and returns focus to the button that opened it; a successful add hands focus to Content instead.
  useEffect(() => {
    if (adding || !refocusOpener.current) return
    refocusOpener.current = false
    opener.current?.focus()
  }, [adding])

  function open() {
    onQuickAddOpen()
    setName('')
    setMessage(null)
    setAdding(true)
  }

  function cancel() {
    refocusOpener.current = true
    setAdding(false)
    setMessage(null)
  }

  function add() {
    const error = onQuickAdd(name.trim())
    if (error) {
      setMessage(error)
      return
    }
    setAdding(false)
    setMessage(null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Enter adds; it must never submit the editor form (PTE-AC7).
      event.preventDefault()
      event.stopPropagation()
      add()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
  }

  return (
    <section aria-labelledby={headingId} className="@container/vars flex min-w-0 flex-col border-b @2xl/editor:border-r @2xl/editor:border-b-0">
      <div className="flex shrink-0 flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline">
            <h2 id={headingId} className="text-sm font-medium">
              Variables
            </h2>
            <span aria-hidden="true" className="ml-1.5 text-xs text-muted-foreground tabular-nums">
              {variables.length}
            </span>
          </div>
          {!adding && (
            <Button ref={opener} type="button" variant="outline" size="sm" onClick={open}>
              <Icon name="plus" play="hover" aria-hidden="true" />
              Add variable
            </Button>
          )}
        </div>
        {adding && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${messageId}-name`} className="text-xs">
              Variable name
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={`${messageId}-name`}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="h-8 flex-1 font-mono text-sm"
                placeholder="e.g. topic"
                value={name}
                aria-invalid={message ? true : undefined}
                aria-describedby={message ? messageId : undefined}
                onChange={(event) => {
                  setName(event.target.value)
                  setMessage(null)
                }}
                onKeyDown={onKeyDown}
              />
              <Button type="button" variant="secondary" size="sm" onClick={add}>
                Add
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Cancel adding a variable" onClick={cancel}>
                <Icon name="x" aria-hidden="true" />
              </Button>
            </div>
            {message && (
              <p id={messageId} role="alert" className="text-xs text-destructive">
                {message}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="p-4">
        {variables.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-2 py-8 text-center">
            <div className="grid size-10 place-items-center rounded-lg border bg-card shadow-xs inset-shadow-glass">
              <Icon name="braces" aria-hidden="true" className="size-5 text-muted-foreground" />
            </div>
            <p className="max-w-60 text-sm text-muted-foreground">
              No variables yet. Type <code className="font-mono">{'{{name}}'}</code> in the content or use Add variable.
            </p>
          </div>
        ) : (
          <ul aria-label="Template variables" className="flex flex-col gap-3">
            {variables.map((variable) => {
              const stored = meta.get(variable.name)
              return (
                <VariableRow
                  key={variable.name}
                  name={variable.name}
                  defaultValue={defaults.get(variable.name) ?? ''}
                  hint={stored?.hint ?? ''}
                  example={stored?.example ?? ''}
                  errors={errors.get(variable.name)}
                  onDefault={onDefault}
                  onMeta={onMeta}
                />
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
