import { Icon } from '@/components/Icon'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SupabaseConnectDialog } from '@/features/settings/SupabaseConnectDialog'

/**
 * First run (no saved connection, no build default): the sign-in frame with a disabled form and a Connect button.
 * Pre-router and free of any `@/lib/supabase` import, which needs a config at import time (ADR-0011).
 */
export function ConnectSupabaseScreen() {
  const [open, setOpen] = useState(false)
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
            Connect to Supabase
          </CardTitle>
          <CardDescription>Connect your Supabase project to sign in.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="first-run-email">Email</Label>
            <Input id="first-run-email" type="email" disabled />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="first-run-password">Password</Label>
            <Input id="first-run-password" type="password" disabled />
          </div>
          <Button type="button" disabled>
            Sign in
          </Button>
          <Button type="button" variant="outline" autoFocus onClick={() => setOpen(true)}>
            Connect
          </Button>
        </CardContent>
      </Card>
      <SupabaseConnectDialog open={open} onOpenChange={setOpen} initial={null} />
    </main>
  )
}
