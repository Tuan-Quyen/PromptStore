import type { ConfigError } from '@/lib/env'

/** Startup config failure (PROM-E19): names the variable, offers no form and no way in. */
export function ConfigErrorScreen({ error }: { error: ConfigError }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-sidebar p-6">
      <div role="alert" className="max-w-xl space-y-2">
        <h1 className="text-xl font-semibold">Configuration error: {error.message}</h1>
        <p className="text-sm text-muted-foreground">
          Copy .env.example to .env, fill in the value, then restart <code>npm run dev</code>.
        </p>
      </div>
    </main>
  )
}
