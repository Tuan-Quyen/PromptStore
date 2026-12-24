import { Icon } from '@/components/Icon'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useDeferredValue, type BaseSyntheticEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form'
import { Link, useBlocker, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { refKey, referenceText, type PromptRef } from '@shared/library'
import { PageHeader } from '@/app/PageHeader'
import { CopyButton } from '@/components/CopyButton'
import { MarkdownPreview } from '@/components/MarkdownPreview'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCategories } from '@/features/categories'
import { copiedMessage, LibraryPicker, RefChip, refStatus, useLibrary, useLibraryScan } from '@/features/library'
import type { PromptRow } from './api'
import { DeletePromptDialog } from './DeletePromptDialog'
import {
  addRef,
  insertAtSelection,
  removeRef,
  saveErrorMessage,
  toCreateInput,
  toFormValues,
  toUpdatePatch,
} from './editorModel'
import { useCreatePrompt, useUpdatePrompt } from './hooks'
import { isTagsRefused, TAGS_SAVE_REFUSED } from './tags'
import { TagInput, type TagInputHandle } from './TagInput'
import { CONTENT_MAX, DESCRIPTION_MAX, promptFormSchema, TITLE_MAX, type PromptFormValues } from './schema'
import { isValidName, offsetAfterSetDefault, parseTemplate, placeholder, setDefault } from './template/template'
import { setVariableMeta, VARIABLE_META_MAX, type VariableMeta, type VariableMetaEntry } from './template/variableMeta'
import { CONTENT_WOULD_EXCEED, NAME_ERROR, VariablePanel, type RowErrors } from './VariablePanel'

const NO_META: readonly VariableMetaEntry[] = []

const schemaResolver = zodResolver(promptFormSchema) as Resolver<PromptFormValues>

/**
 * The schema's resolver, except that Hint and Example of a name no longer in Content are not validated: nothing shows
 * them and Save drops them, so they must never block Save (PTE-E1, E2).
 */
const resolver: Resolver<PromptFormValues> = (values, context, options) => {
  const inContent = new Set(parseTemplate(values.content ?? '').map((v) => v.name))
  const visible = (values.variables ?? []).map((entry) => (inContent.has(entry.name) ? entry : { ...entry, hint: '', example: '' }))
  return schemaResolver({ ...values, variables: visible }, context, options)
}

/** Select value for "No category": Radix items cannot have an empty value. */
const NO_CATEGORY = '__none__'

type Props = {
  /** The stored prompt, or null for `/prompts/new`. */
  row: PromptRow | null
  /** Category preselected on a new prompt (PROM-D20); ignored for an existing one. */
  defaultCategoryId?: string | null
}

/** True for the entry a created prompt replaced when the user opened `/prompts/new` directly (nothing before it). */
function isFirstEntry(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { firstEntry?: unknown }).firstEntry === true
}

/** Counter shown from 80% of the limit (DESIGN Components: Input). */
function CharCounter({ length, max }: { length: number; max: number }) {
  if (length < max * 0.8) return null
  return (
    <p className={`text-xs tabular-nums ${length > max ? 'text-destructive' : 'text-muted-foreground'}`}>
      {length.toLocaleString('en-US')} / {max.toLocaleString('en-US')}
    </p>
  )
}

/**
 * Prompt editor (S-Editor): form on the left, live preview on the right (PROM-AC50). One body for every prompt
 * (LIB-AC25), plus "Insert from Library" at the caret and the reference chips under Content (LIB-AC13-AC18).
 * RHF + Zod, `Ctrl+S` saves, leaving with unsaved edits asks first (FL3), and a failed save keeps the input (PROM-E7).
 */
export function PromptEditor({ row, defaultCategoryId = null }: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const { status: categoriesStatus, categories } = useCategories()
  const createPrompt = useCreatePrompt()
  const updatePrompt = useUpdatePrompt()
  const library = useLibrary()
  const scan = useLibraryScan()
  const form = useForm<PromptFormValues>({
    resolver,
    defaultValues: toFormValues(row, defaultCategoryId),
  })
  const { isDirty: formDirty, isSubmitting } = form.formState
  // Text typed in Tags and not yet a chip counts as a change (FL1a).
  const tagsField = useRef<TagInputHandle | null>(null)
  const [pendingTag, setPendingTag] = useState(false)
  const isDirty = formDirty || pendingTag
  const [deleting, setDeleting] = useState(false)
  const [picking, setPicking] = useState(false)
  // The Content field, its selection when it last lost focus (null = never focused: insert at the end), and the caret to
  // restore once the inserted text has rendered (a new object per insert: the text may equal the selection). The blurred field's own selection is not kept by the browser once the
  // editor rewrites the content, hence the copy.
  const textarea = useRef<HTMLTextAreaElement | null>(null)
  const blurredSelection = useRef<{ start: number; end: number } | null>(null)
  const [pendingCaret, setPendingCaret] = useState<{ at: number } | null>(null)
  // The buttons that open the dialogs, to return focus to; `picked` marks a picker closed by an insert.
  const insertButton = useRef<HTMLButtonElement | null>(null)
  const deleteButton = useRef<HTMLButtonElement | null>(null)
  const picked = useRef(false)
  // What had focus when the Discard dialog opened; it has no trigger, so Radix would focus nothing on close.
  const beforeDiscard = useRef<HTMLElement | null>(null)
  // Set right before the editor itself leaves (after create or delete) so the unsaved-changes guard lets it pass.
  const leaving = useRef(false)
  // The Template config split, and whether the last failed Save left only Hint/Example errors to focus.
  const config = useRef<HTMLDivElement | null>(null)
  const focusMetaError = useRef(false)

  // A category deleted while the prompt is open leaves the form with an id that no longer exists: fall back to
  // "No category" (PROM-E11) so Save does not send it.
  const categoryId = useWatch({ control: form.control, name: 'categoryId' })
  useEffect(() => {
    if (categoriesStatus === 'ready' && categoryId && !categories.some((c) => c.id === categoryId)) {
      form.setValue('categoryId', null, { shouldDirty: true })
    }
  }, [categoriesStatus, categories, categoryId, form])

  const values = useWatch({ control: form.control })
  const content = values.content ?? ''
  const refs = (values.refs ?? []) as PromptRef[]
  // A 100,000-character body must not make every keystroke re-render the Markdown tree (PROM-E5).
  const previewText = useDeferredValue(content)
  const isTemplate = values.isTemplate ?? false
  // Rows follow the deferred text (PTE-E16); a Default input reads the current text, or typing would revert (AC12).
  const rows = useMemo(() => parseTemplate(previewText), [previewText])
  const defaults = useMemo(() => new Map(parseTemplate(content).map((v) => [v.name, v.default])), [content])
  const variableMeta = (values.variables ?? NO_META) as VariableMetaEntry[]
  const metaByName = useMemo(() => new Map(variableMeta.map((entry) => [entry.name, entry])), [variableMeta])
  const metaErrors = form.formState.errors.variables
  const rowErrors = useMemo(() => {
    const byName = new Map<string, RowErrors>()
    variableMeta.forEach((entry, index) => {
      const error = (metaErrors as FieldErrors<PromptFormValues>['variables'] | undefined)?.[index]
      if (error?.hint?.message || error?.example?.message) {
        byName.set(entry.name, { hint: error.hint?.message, example: error.example?.message })
      }
    })
    return byName
  }, [variableMeta, metaErrors])
  // Missing is known only after a complete scan (LIB-AC32, ADR-0022): `refStatus` is `unknown` while it loads, after a
  // failed scan, on the hosted build, or when the scan skipped the ref's source or was truncated.
  const missingCount = refs.filter((ref) => refStatus(ref, library.data, scan.data) === 'missing').length

  // After an insert the controlled field has taken the new value: put focus back in Content with the caret after the
  // inserted text. The picker's close leaves focus alone after an insert (see its `onCloseAutoFocus`).
  useEffect(() => {
    const field = textarea.current
    if (!pendingCaret || !field) return
    field.focus()
    field.setSelectionRange(pendingCaret.at, pendingCaret.at)
  }, [pendingCaret])

  /** `text` over the selection as it is now: the live one while Content has focus, else the remembered one. */
  function insertText(text: string) {
    const current = form.getValues('content')
    const field = textarea.current
    const range =
      field && document.activeElement === field
        ? { start: field.selectionStart, end: field.selectionEnd }
        : (blurredSelection.current ?? { start: current.length, end: current.length })
    return insertAtSelection(current, range.start, range.end, text)
  }

  /** Text at the caret and the chip together (LIB-AC13-AC16); the picker already checked the limit (LIB-E9). */
  function insertReference(item: PromptRef) {
    const inserted = insertText(referenceText(item))
    if (!inserted) return
    setPendingCaret({ at: inserted.caret })
    picked.current = true
    const validate = form.formState.isSubmitted
    form.setValue('content', inserted.content, { shouldDirty: true, shouldValidate: validate })
    form.setValue('refs', addRef(form.getValues('refs'), item), { shouldDirty: true, shouldValidate: validate })
  }

  /** Quick-add (PTE-AC7-AC11): `{{name}}` over the current selection; returns the message to show, or null when inserted. */
  function quickAdd(name: string): string | null {
    if (!isValidName(name)) return NAME_ERROR
    const inserted = insertText(placeholder(name))
    if (!inserted) return CONTENT_WOULD_EXCEED
    setPendingCaret({ at: inserted.caret })
    form.setValue('content', inserted.content, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })
    return null
  }

  // Stable callbacks: the panel's rows are memoised (PTE-E16). `form` methods are stable.
  const changeDefault = useCallback(
    (name: string, value: string) => {
      const current = form.getValues('content')
      const selection = blurredSelection.current
      if (selection) {
        blurredSelection.current = {
          start: offsetAfterSetDefault(current, name, value, selection.start),
          end: offsetAfterSetDefault(current, name, value, selection.end),
        }
      }
      form.setValue('content', setDefault(current, name, value), {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      })
    },
    [form],
  )
  const changeMeta = useCallback(
    (name: string, patch: Partial<VariableMeta>) =>
      form.setValue('variables', setVariableMeta(form.getValues('variables'), name, patch), {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      }),
    [form],
  )

  useEffect(() => {
    if (!focusMetaError.current) return
    focusMetaError.current = false
    const invalid = config.current?.querySelector<HTMLElement>('ul[aria-label="Template variables"] [aria-invalid="true"]')
    if (invalid) invalid.focus()
    else toast.error(`Use ${VARIABLE_META_MAX} characters or fewer for each Hint and Example.`)
  })

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      !leaving.current &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  )

  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  /**
   * RHF focuses only registered fields, and Hint/Example are plain controlled inputs: when they hold the only errors,
   * focus the first one after the errors have rendered (FL4).
   */
  function onInvalid(errors: FieldErrors<PromptFormValues>) {
    const other = errors.title || errors.description || errors.categoryId || errors.tags || errors.content || errors.refs
    focusMetaError.current = !other && !!errors.variables
  }

  async function onSubmit(submitted: PromptFormValues) {
    try {
      if (row) {
        const saved = await updatePrompt.mutateAsync({ id: row.id, patch: toUpdatePatch(submitted) })
        form.reset(toFormValues(saved))
        toast.success('Prompt saved')
      } else {
        const saved = await createPrompt.mutateAsync(toCreateInput(submitted))
        form.reset(toFormValues(saved))
        toast.success('Prompt created')
        leaving.current = true
        // Replace, so Back from the saved prompt still returns to the list (PROM-D3).
        // `firstEntry`: a direct visit had no earlier entry, so Back from the saved prompt must go to the list, not
        // history -1. `keepEditor`: PromptEditorPage keeps this editor mounted instead of building a new one at /prompts/:id.
        void navigate(`/prompts/${saved.id}`, { replace: true, state: { firstEntry: location.key === 'default' || isFirstEntry(location.state), keepEditor: true } })
        // The router checks the blocker synchronously inside navigate; this editor stays mounted at /prompts/:id,
        // so the pass must not outlive that one navigation or later edits would leave unguarded.
        leaving.current = false
      }
    } catch (err) {
      toast.error(isTagsRefused(err) ? TAGS_SAVE_REFUSED : saveErrorMessage(err)) // the form keeps what the user typed
    }
  }

  const submit = (event?: BaseSyntheticEvent) => {
    // Pending tag text is committed first; text that cannot be a tag stops the save with its error under the field (FL1a).
    if (tagsField.current && !tagsField.current.flush().ok) {
      event?.preventDefault()
      return Promise.resolve()
    }
    return form.handleSubmit(onSubmit, onInvalid)(event)
  }
  const busy = isSubmitting || createPrompt.isPending || updatePrompt.isPending

  // Ctrl+S / Cmd+S saves instead of opening the browser's save dialog.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (!busy) void submit()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const savedTitle = row?.title.trim()

  return (
    <Form {...form}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <PageHeader
          title={row ? 'Edit prompt' : 'New prompt'}
          leading={
            <Button asChild variant="ghost" size="sm">
              <Link
                to="/prompts"
                onClick={(event) => {
                  // Back restores the list URL the user came from (PROM-D3); a direct visit goes to /prompts.
                  if (location.key === 'default' || isFirstEntry(location.state)) return
                  event.preventDefault()
                  void navigate(-1)
                }}
              >
                <Icon name="arrow-left" aria-hidden="true" />
                Back
              </Link>
            </Button>
          }
          actions={
            <>
              {/* Copy takes the text as shown, even unsaved, and always in full (LIB-AC17, AC19). */}
              <CopyButton
                text={content}
                label={savedTitle ? `Copy "${savedTitle}"` : 'Copy prompt'}
                message={copiedMessage(missingCount)}
                variant="outline"
                disabled={content.trim() === ''}
              >
                Copy
              </CopyButton>
              {row && (
                <Button
                  ref={deleteButton}
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setDeleting(true)}
                >
                  Delete
                </Button>
              )}
              <Button type="submit" disabled={busy} aria-busy={busy}>
                {busy ? 'Saving…' : 'Save prompt'}
              </Button>
            </>
          }
        />

        <div data-editor-body className="@container min-h-0 flex-1 md:overflow-y-auto">
          <div className="grid gap-4 p-6 @5xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="@container/editor flex min-w-0 flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 @lg/editor:grid-cols-[minmax(0,1fr)_14rem] rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Title</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" autoFocus={!row} {...field} />
                      </FormControl>
                      <CharCounter length={field.value.length} max={TITLE_MAX} />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="categoryId"
                  render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Category</FormLabel>
                      <Select
                        value={field.value ?? NO_CATEGORY}
                        onValueChange={(next) => field.onChange(next === NO_CATEGORY ? null : next)}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="No category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                          {categories.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tags"
                  render={({ field }) => (
                    <FormItem className="col-span-full">
                      <FormLabel>Tags</FormLabel>
                      <FormControl>
                        <TagInput value={field.value} onChange={field.onChange} handleRef={tagsField} onPendingChange={setPendingTag} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem className="col-span-full">
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea rows={2} className="field-sizing-content min-h-16" {...field} />
                      </FormControl>
                      <CharCounter length={field.value.length} max={DESCRIPTION_MAX} />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="isTemplate"
                  render={({ field }) => (
                    <FormItem className="col-span-full">
                      <div className="flex items-center gap-2">
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <FormLabel>Use as template</FormLabel>
                      </div>
                      <FormDescription>
                        Variables like {'{{name}}'} or {'{{tone|formal}}'} become fields when you use the prompt from the list.
                      </FormDescription>
                    </FormItem>
                  )}
                />
              </div>

              {/* Template config (PTE-AC1, AC2): variables 40% | Content 60%. The Content panel keeps its tree position
                  whether the variables panel shows or not, so toggling the template never remounts the textarea. */}
              <div
                ref={config}
                data-editor-config
                className={`grid grid-cols-1 rounded-lg border bg-card shadow-xs inset-shadow-glass ${
                  isTemplate ? '@2xl/editor:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : ''
                }`}
              >
                {isTemplate && (
                  <VariablePanel
                    variables={rows}
                    defaults={defaults}
                    meta={metaByName}
                    errors={rowErrors}
                    onDefault={changeDefault}
                    onMeta={changeMeta}
                    onQuickAdd={quickAdd}
                  />
                )}
                <div className="flex min-w-0 flex-col gap-4 p-4">
                  <FormField
                    control={form.control}
                    name="content"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between gap-2">
                          <FormLabel>Content</FormLabel>
                          {__BRIDGE_ENABLED__ && (
                            <Button ref={insertButton} type="button" variant="outline" size="sm" onClick={() => setPicking(true)}>
                              <Icon name="library" play="hover" aria-hidden="true" />
                              Insert from Library
                            </Button>
                          )}
                        </div>
                        <FormControl>
                          <Textarea
                            rows={16}
                            spellCheck={false}
                            className="field-sizing-content min-h-64 font-mono text-sm leading-6 supports-[field-sizing:content]:resize-none"
                            {...field}
                            ref={(element) => {
                              field.ref(element)
                              textarea.current = element
                            }}
                            onBlur={(event) => {
                              const { selectionStart: start, selectionEnd: end } = event.currentTarget
                              blurredSelection.current = { start, end }
                              field.onBlur()
                            }}
                          />
                        </FormControl>
                        <CharCounter length={field.value.length} max={CONTENT_MAX} />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <section aria-labelledby="refs-heading" className="flex flex-col gap-2">
                    <h2 id="refs-heading" className="text-sm leading-none font-medium">
                      Library references
                    </h2>
                    {refs.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {__BRIDGE_ENABLED__ ? 'No references. Use Insert from Library to add one.' : 'No references.'}
                      </p>
                    ) : (
                      <ul aria-label="Library references" className="flex flex-wrap gap-1.5">
                        {refs.map((ref) => (
                          <li key={refKey(ref)} className="max-w-full">
                            {/* Chips change only by insert or remove, never by editing the text (LIB-AC18). */}
                            <RefChip
                              reference={ref}
                              missing={refStatus(ref, library.data, scan.data) === 'missing'}
                              onRemove={() =>
                                form.setValue('refs', removeRef(form.getValues('refs'), ref), { shouldDirty: true, shouldValidate: true })
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                    {!__BRIDGE_ENABLED__ && (
                      <p className="text-xs text-muted-foreground">Insert from Library works in the app on your machine.</p>
                    )}
                    {missingCount > 0 && (
                      <p className="text-sm text-warning">
                        {missingCount === 1
                          ? '1 referenced item is missing from the Library. The prompt text still names it.'
                          : `${missingCount} referenced items are missing from the Library. The prompt text still names them.`}
                      </p>
                    )}
                    {form.formState.errors.refs?.message && (
                      <p role="alert" className="text-sm text-destructive">
                        {form.formState.errors.refs.message}
                      </p>
                    )}
                  </section>
                </div>
              </div>
            </div>

            <section
              aria-label="Preview"
              className="min-w-0 rounded-lg border bg-card p-6 shadow-xs inset-shadow-glass @5xl:self-start"
            >
              {previewText.trim() === '' ? (
                <p className="text-sm text-muted-foreground">Preview appears as you type</p>
              ) : (
                <MarkdownPreview content={previewText} />
              )}
            </section>
          </div>
        </div>
      </form>

      <LibraryPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={insertReference}
        canInsert={(text) => insertText(text) !== null}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (!picked.current) insertButton.current?.focus()
          picked.current = false
        }}
      />

      {deleting && row && (
        <DeletePromptDialog
          prompt={row}
          onClose={() => setDeleting(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            deleteButton.current?.focus()
          }}
          onDeleted={() => {
            leaving.current = true
            void navigate('/prompts', { replace: true })
          }}
        />
      )}

      <AlertDialog open={blocker.state === 'blocked'}>
        <AlertDialogContent
          onEscapeKeyDown={() => blocker.state === 'blocked' && blocker.reset()}
          onOpenAutoFocus={() => {
            beforeDiscard.current = document.activeElement as HTMLElement | null
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            beforeDiscard.current?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>Your edits will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => blocker.state === 'blocked' && blocker.reset()}>
              Keep editing
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                beforeDiscard.current = null // leaving: focus must not be pulled back
                if (blocker.state === 'blocked') blocker.proceed()
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Form>
  )
}
