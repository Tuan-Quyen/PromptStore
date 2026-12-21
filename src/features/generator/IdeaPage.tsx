import { Icon } from '@/components/Icon'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useForm, useWatch, type SubmitHandler } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { z } from 'zod'
import { MAX_INTENT } from '@shared/generator'
import { PageHeader } from '@/app/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Textarea } from '@/components/ui/textarea'
import { healthQueryOptions, toHealthState } from '@/lib/bridge'
import { dictionaryQuery } from '@/features/dictionary'
import { libraryScanQuery } from '@/features/library/hooks'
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

/**
 * `/generator`: the idea and Generate, nothing else (PROM-AC29, AC30, AC46; DICT, ADR-0023). The user picks no keyword and no installed item: the
 * first turn chooses them. The dictionary and the Library scan are only warmed up here; their loading, failure or emptiness is never shown.
 */
export function IdeaPage() {
  const navigate = useNavigate()
  const health = toHealthState(useQuery(healthQueryOptions))
  const [createError, setCreateError] = useState(false)
  const queryClient = useQueryClient()
  useEffect(() => {
    void queryClient.prefetchQuery({ ...dictionaryQuery(), retry: false })
    void queryClient.prefetchQuery(libraryScanQuery())
  }, [queryClient])
  const form = useForm<IdeaValues, unknown, IdeaOutput>({
    resolver: zodResolver(ideaSchema),
    defaultValues: { intent: '' },
  })
  const { isSubmitting } = form.formState
  const intent = useWatch({ control: form.control, name: 'intent' }) ?? ''
  const intentLength = intent.length

  const submit: SubmitHandler<IdeaOutput> = async ({ intent }) => {
    setCreateError(false)
    try {
      const session = await createSession({ intent })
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
        description="Write one idea. Claude turns it into a professional prompt."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/generator/history">
              <Icon name="rotate-ccw-clock" play="hover" aria-hidden="true" />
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
                  <Textarea rows={6} autoFocus placeholder="e.g. an app to sell cakes online" disabled={isSubmitting} {...field} />
                </FormControl>
                <div className="flex justify-between gap-4">
                  <FormDescription>Use your own words, in any language. No technical terms needed.</FormDescription>
                  <span className="text-xs text-muted-foreground tabular-nums" aria-label="Character count">
                    {intentLength.toLocaleString('en-US')} / {MAX_INTENT.toLocaleString('en-US')}
                  </span>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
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
              {isSubmitting ? 'Generating…' : 'Generate'}
            </Button>
          </div>
        </form>
      </Form>
      </div>
    </>
  )
}
