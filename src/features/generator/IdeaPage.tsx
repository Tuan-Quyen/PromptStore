import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch, type SubmitHandler } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { z } from 'zod'
import { MAX_INTENT } from '@shared/generator'
import { LIBRARY_MAX_ITEMS_PER_TURN, refKey, type LibraryItemInput } from '@shared/library'
import { PageHeader } from '@/app/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Textarea } from '@/components/ui/textarea'
import { healthQueryOptions, toHealthState } from '@/lib/bridge'
import { LibraryPicker, RefChip, useLibrary } from '@/features/library'
import { createSession } from './api'
import { healthCopy } from './BridgeProgress'

export const INTENT_REQUIRED = 'Describe your idea'
export const INTENT_TOO_LONG = 'Use 4,000 characters or fewer'

const ideaSchema = z.object({
  // Trimmed: a blank idea is refused, and the trimmed text is what is stored.
  intent: z.string().trim().min(1, INTENT_REQUIRED).max(MAX_INTENT, INTENT_TOO_LONG),
})
type IdeaValues = z.input<typeof ideaSchema>
type IdeaOutput = z.output<typeof ideaSchema>

/** `/generator`: the idea and up to 10 optional Library items; Analyze creates the session and opens it (PROM-AC29, AC30, AC46, LIB-AC21). */
export function IdeaPage() {
  const navigate = useNavigate()
  const health = toHealthState(useQuery(healthQueryOptions))
  const [createError, setCreateError] = useState(false)
  const [items, setItems] = useState<LibraryItemInput[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const library = useLibrary()
  const form = useForm<IdeaValues, unknown, IdeaOutput>({
    resolver: zodResolver(ideaSchema),
    defaultValues: { intent: '' },
  })
  const { isSubmitting } = form.formState
  const intentLength = (useWatch({ control: form.control, name: 'intent' }) ?? '').length

  const submit: SubmitHandler<IdeaOutput> = async ({ intent }) => {
    setCreateError(false)
    try {
      const session = await createSession({ intent, libraryItems: items })
      await navigate(`/generator/${session.id}`, { state: { autostart: true } })
    } catch {
      setCreateError(true)
    }
  }

  const blocked = health !== 'ok'
  const reason = health === 'ok' ? null : healthCopy(health)
  return (
    <>
      <PageHeader
        title="Generate with Claude"
        description="Turn an idea into one prompt that names your Library items."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/generator/history">
              <History aria-hidden="true" />
              History
            </Link>
          </Button>
        }
      />
      <div className="mx-auto w-full max-w-[720px] p-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} noValidate className="space-y-6 rounded-lg border bg-card p-6 shadow-xs inset-shadow-glass">
          <FormField
            control={form.control}
            name="intent"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Your idea</FormLabel>
                <FormControl>
                  <Textarea rows={6} autoFocus disabled={isSubmitting} {...field} />
                </FormControl>
                <div className="flex justify-between gap-4">
                  <FormDescription>What should it do, for whom, and any constraints.</FormDescription>
                  <span className="text-xs text-muted-foreground tabular-nums" aria-label="Character count">
                    {intentLength.toLocaleString('en-US')} / {MAX_INTENT.toLocaleString('en-US')}
                  </span>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <section aria-labelledby="library-items-label" className="space-y-2">
            <h2 id="library-items-label" className="text-sm leading-none font-medium">
              Library items (optional)
            </h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No items selected.</p>
            ) : (
              <ul aria-label="Selected Library items" className="flex flex-wrap gap-2">
                {items.map((item) => (
                  <li key={refKey(item)} className="max-w-full">
                    <RefChip
                      reference={item}
                      onRemove={isSubmitting ? undefined : () => setItems((now) => now.filter((x) => refKey(x) !== refKey(item)))}
                    />
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting || library.isPending || library.isError}
                onClick={() => setPickerOpen(true)}
              >
                Add Library items
              </Button>
              {library.isPending && <span className="text-sm text-muted-foreground">Loading Library…</span>}
              {library.isSuccess && library.data.length === 0 && (
                <span className="text-sm text-muted-foreground">
                  The Library is empty.{' '}
                  <Link to="/library" className="underline">
                    Open Library
                  </Link>{' '}
                  to add items.
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Claude names these in the prompt instead of describing their steps. Up to {LIBRARY_MAX_ITEMS_PER_TURN}.
            </p>
            {library.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't load the Library. You can still generate without items.</AlertTitle>
                <AlertDescription>
                  <Button type="button" variant="outline" size="sm" onClick={() => void library.refetch()} disabled={library.isFetching}>
                    Retry
                  </Button>
                </AlertDescription>
              </Alert>
            )}
          </section>
          <LibraryPicker mode="multi" open={pickerOpen} onOpenChange={setPickerOpen} selected={items} onDone={setItems} />
          {createError && (
            <Alert variant="destructive">
              <AlertTitle>Couldn't start the session. Try again.</AlertTitle>
            </Alert>
          )}
          {reason && health === 'loading' && (
            <p id="analyze-hint" className="text-sm text-muted-foreground">
              {reason.reason}
            </p>
          )}
          {reason && health !== 'loading' && (
            <Alert variant={health === 'claude_missing' ? 'warning' : 'destructive'}>
              <AlertTitle>{reason.label}</AlertTitle>
              <AlertDescription id="analyze-hint">{reason.reason}</AlertDescription>
            </Alert>
          )}
          <div className="flex justify-end border-t pt-4">
            <Button
              type="submit"
              disabled={blocked || isSubmitting}
              aria-busy={isSubmitting}
              aria-describedby={blocked ? 'analyze-hint' : undefined}
            >
              {isSubmitting ? 'Analyzing…' : 'Analyze idea'}
            </Button>
          </div>
        </form>
      </Form>
      </div>
    </>
  )
}
