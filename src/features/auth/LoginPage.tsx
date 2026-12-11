import { Icon } from '@/components/Icon'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useSearchParams } from 'react-router'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { LoginProbeAlert, LoginSettingsButton } from '@/features/settings/LoginSettingsButton'
import { useSupabaseProbe } from '@/features/settings/useSupabaseProbe'
import { resolveSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { loginSchema, safeNext, type LoginValues } from './schema'
import { useAuth, type AuthError } from './useAuth'

const ERROR_MESSAGES: Record<AuthError, string> = {
  invalid_credentials: 'Invalid email or password',
  network: "Can't reach Supabase. Check your connection and try again.",
  not_allowed: 'This account is not allowed',
  unknown: "Couldn't sign in. Try again.",
}

/** Sign-in form (PROM-AC2 to AC5). No sign-up: the single admin account is created in Supabase. */
export function LoginPage() {
  const { status, error, signIn } = useAuth()
  const [params] = useSearchParams()
  const [showPassword, setShowPassword] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const config = useMemo(() => resolveSupabaseConfig(), [])
  const probe = useSupabaseProbe(config)
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })
  const { isSubmitting } = form.formState

  // Waiting for the persisted session: show neither the form nor a redirect yet.
  if (status === 'loading') return null
  // Signed-in admin: leave at once, no form (PROM-AC5); `next` is validated, so it is never an open redirect.
  if (status === 'admin') return <Navigate to={safeNext(params.get('next'))} replace />

  async function onSubmit(values: LoginValues) {
    const ok = await signIn(values.email, values.password)
    // Success redirects through the `admin` status above. On failure keep the email, clear the password.
    if (!ok) form.resetField('password', { defaultValue: '' })
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-sidebar p-6">
      <div className="mb-6 flex items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background">
          <Icon name="square-terminal" aria-hidden="true" className="size-4" />
        </span>
        <span className="text-sm font-semibold">Prompt Store</span>
      </div>
      <Card className="w-full max-w-sm shadow-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1} className="text-xl">
            Sign in to Prompt Store
          </CardTitle>
          <CardDescription>Admin access only.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
              {config && probe.state === 'error' && (
                <LoginProbeAlert config={config} onOpenSettings={() => setSettingsOpen(true)} />
              )}
              {error && (
                <Alert variant="destructive">
                  <Icon name="circle-exclamation-point" aria-hidden="true" />
                  <AlertDescription>{ERROR_MESSAGES[error]}</AlertDescription>
                </Alert>
              )}
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="email"
                        autoComplete="username"
                        autoFocus
                        readOnly={isSubmitting}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          {...field}
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          readOnly={isSubmitting}
                        />
                      </FormControl>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? <Icon name="eye-off" play="hover" aria-hidden="true" /> : <Icon name="eye" play="hover" aria-hidden="true" />}
                      </Button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
      <LoginSettingsButton config={config} probe={probe} open={settingsOpen} onOpenChange={setSettingsOpen} />
    </main>
  )
}
