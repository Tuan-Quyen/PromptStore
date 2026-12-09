import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { BridgeSettingsPatch, EXTRA_DIRS_MAX, EXTRA_DIR_MAX_LENGTH, type BridgeSettingsView } from '@shared/bridgeSettings'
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { BridgeError, getSettings, healthQueryOptions, putSettings, toHealthState } from '@/lib/bridge'
import {
  clearBridgeConfig,
  connectBridge,
  defaultBridgeUrl,
  readBridgeConfig,
  type BridgeConnectResult,
} from '@/lib/connection/bridgeConfig'
import { queryKeys } from '@/lib/queryKeys'
import { ConnectionStatus } from './ConnectionStatus'

type ConnectionCode = 'unreachable' | 'unauthorized' | 'forbidden'
type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'connected' }
  | { kind: 'error'; message: string }

/** Status-line copy of a connection failure (frontend-design S9). `url` is the address the user sees. */
function bridgeFailureMessage(code: string, url: string): string {
  switch (code) {
    case 'unreachable':
      return `Couldn't reach the bridge at ${url}. Start it with npm run dev, then connect again.`
    case 'unauthorized':
      return 'The bridge rejected the token. Run npm run bridge:token and paste it again.'
    case 'forbidden':
      return `The bridge doesn't accept this page's address (${window.location.origin}). Set allowedOrigin in .data/bridge.json, then restart npm run dev.`
    case 'timeout':
      return "The bridge didn't answer in 10 s. Try again."
    default:
      return 'The bridge answered with an unexpected response. Try again.'
  }
}

const isConnectionCode = (code: string): code is ConnectionCode =>
  code === 'unreachable' || code === 'unauthorized' || code === 'forbidden'

const FIELD_MESSAGES = {
  url: 'Enter the address, like http://127.0.0.1:8787',
  token: 'Paste the full token from npm run bridge:token',
} as const

/** A blank token with a changed address on a paired dialog: the saved token never travels to a new address. */
const TOKEN_FOR_NEW_ADDRESS = 'Paste the token for this address. The saved one only works for the address it was saved with.'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Radix close-autofocus hook: the opener (a closed popover row or the HealthBadge) is gone, so the shell names the target. */
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Bridge connection and live settings (ADR-0010; dev build only). Connect = validate, probe, save; a stored
 * pairing stays live until a new one succeeds. The token is only ever typed here: never prefilled, shown or logged.
 */
export function BridgeConnectDialog({ open, onOpenChange, onCloseAutoFocus }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100svh-4rem)] overflow-y-auto sm:max-w-lg"
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Local bridge</DialogTitle>
          <DialogDescription>The bridge runs Claude Code on this computer for Sync, the Generator and the Inbox.</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every open starts from the stored pairing with an empty token. */}
        <BridgeDialogBody onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function BridgeDialogBody({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [pairing, setPairing] = useState(() => readBridgeConfig())
  const [url, setUrl] = useState(() => pairing?.url ?? defaultBridgeUrl())
  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [fieldError, setFieldError] = useState<{ field: 'url' | 'token'; message: string } | null>(null)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const tokenRef = useRef<HTMLInputElement>(null)
  const hintId = useId()
  const urlErrorId = useId()
  const tokenErrorId = useId()
  const busy = phase.kind === 'connecting'
  const paired = pairing !== null

  const health = useQuery({ ...healthQueryOptions, enabled: paired })
  const settings = useQuery({
    queryKey: queryKeys.bridgeSettings,
    queryFn: ({ signal }) => getSettings(signal),
    enabled: paired,
    retry: false,
  })

  useEffect(() => () => controller.current?.abort(), [])

  function refreshQueries() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.health })
    void queryClient.invalidateQueries({ queryKey: queryKeys.bridgeSettings })
  }

  function tokenForNewAddress(field: 'url' | 'token'): string {
    const changed = paired && token.trim() === '' && field === 'token' && pairing.url !== url.trim().replace(/\/$/, '')
    return changed ? TOKEN_FOR_NEW_ADDRESS : FIELD_MESSAGES[field]
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setFieldError(null)
    setPhase({ kind: 'connecting' })
    const abort = new AbortController()
    controller.current = abort
    let result: BridgeConnectResult
    try {
      result = await connectBridge({ url, token }, abort.signal)
    } catch {
      // Cancelled (or unmounted): nothing was saved and there is nothing to report.
      return
    }
    if (abort.signal.aborted) return
    if (result.ok) {
      setPairing(result.config)
      setUrl(result.config.url)
      setToken('')
      setShowToken(false)
      setPhase({ kind: 'connected' })
      refreshQueries()
      toast.success('Bridge connected')
      return
    }
    if (result.kind === 'validation') {
      setPhase({ kind: 'idle' })
      setFieldError({ field: result.field, message: tokenForNewAddress(result.field) })
      // Wait for the re-render that clears readOnly before moving focus.
      queueMicrotask(() => (result.field === 'url' ? urlRef : tokenRef).current?.focus())
      return
    }
    setPhase({ kind: 'error', message: bridgeFailureMessage(result.status, url.trim()) })
  }

  function cancel() {
    controller.current?.abort()
    onClose()
  }

  function disconnect() {
    clearBridgeConfig()
    setPairing(null)
    setUrl(defaultBridgeUrl())
    setToken('')
    setPhase({ kind: 'idle' })
    refreshQueries()
    toast.success('Bridge disconnected')
  }

  // What the single status line says: the connect attempt first, else the live state of the stored pairing.
  const healthState = paired ? toHealthState(health) : null
  const settingsCode = paired && settings.error instanceof BridgeError ? settings.error.code : null
  let status: { tone: 'idle' | 'busy' | 'success' | 'error'; text?: string } = { tone: 'idle' }
  const version = health.data?.claude.version
  if (phase.kind === 'connecting') status = { tone: 'busy', text: 'Connecting…' }
  else if (phase.kind === 'error') status = { tone: 'error', text: phase.message }
  else if (paired && phase.kind === 'connected') status = { tone: 'success', text: version ? `Connected. Claude CLI ${version}` : 'Connected' }
  else if (settingsCode) status = { tone: 'error', text: bridgeFailureMessage(settingsCode, url) }
  else if (healthState === 'loading') status = { tone: 'busy', text: 'Checking…' }
  else if (healthState === 'ok') status = { tone: 'success', text: version ? `Connected. Claude CLI ${version}` : 'Connected' }
  else if (healthState === 'claude_missing') status = { tone: 'success', text: 'Connected. The Claude CLI is missing: install it (see README).' }
  else if (healthState === 'unreachable' || healthState === 'unauthorized' || healthState === 'forbidden') {
    status = { tone: 'error', text: bridgeFailureMessage(healthState, url) }
  }

  const urlError = fieldError?.field === 'url' ? fieldError.message : null
  const tokenError = fieldError?.field === 'token' ? fieldError.message : null
  const connected = phase.kind === 'connected'

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="bridge-url">Address</Label>
          <Input
            id="bridge-url"
            ref={urlRef}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="font-mono"
            spellCheck={false}
            autoComplete="off"
            readOnly={busy || connected}
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? urlErrorId : undefined}
          />
          {urlError && (
            <p id={urlErrorId} className="text-sm text-destructive">
              {urlError}
            </p>
          )}
        </div>
        {!connected && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="bridge-token">Access token</Label>
            <div className="relative">
              <Input
                id="bridge-token"
                ref={tokenRef}
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={paired ? 'Saved — leave blank to keep' : undefined}
                className="pr-20 font-mono"
                spellCheck={false}
                autoComplete="off"
                autoFocus={!paired}
                readOnly={busy}
                aria-invalid={tokenError ? true : undefined}
                aria-describedby={tokenError ? tokenErrorId : hintId}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="absolute inset-y-0 right-0 h-full px-2"
                aria-pressed={showToken}
                aria-label={showToken ? 'Hide token' : 'Show token'}
                onClick={() => setShowToken((value) => !value)}
              >
                {showToken ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </div>
            {tokenError && (
              <p id={tokenErrorId} className="text-sm text-destructive">
                {tokenError}
              </p>
            )}
            <p id={hintId} className="text-xs text-muted-foreground">
              Run npm run bridge:token in the project folder.
            </p>
          </div>
        )}
        {paired && <p className="text-xs text-muted-foreground">Token saved</p>}
        {!paired && phase.kind === 'idle' && <p className="text-sm text-muted-foreground">Not connected</p>}
        <ConnectionStatus tone={status.tone}>{status.text}</ConnectionStatus>
        <div className="flex items-center justify-between gap-2">
          {paired && !busy ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => setConfirmDisconnect(true)}
            >
              Disconnect
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            {connected ? (
              <Button type="button" autoFocus onClick={onClose}>
                Done
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={cancel}>
                  {paired && !busy ? 'Close' : 'Cancel'}
                </Button>
                <Button type="submit" aria-busy={busy} disabled={busy}>
                  {busy ? 'Connecting…' : paired ? 'Reconnect' : 'Connect'}
                </Button>
              </>
            )}
          </div>
        </div>
      </form>

      {paired && (
        <>
          <Separator />
          <section aria-labelledby="bridge-settings-title" className="flex flex-col gap-4">
            <h3 id="bridge-settings-title" className="text-sm font-semibold">
              Bridge settings
            </h3>
            {settings.data ? (
              <BridgeSettingsForm
                view={settings.data}
                onSaved={(next) => queryClient.setQueryData(queryKeys.bridgeSettings, next)}
                onConnectionError={(code) => setPhase({ kind: 'error', message: bridgeFailureMessage(code, url) })}
              />
            ) : settings.isPending ? (
              <p className="text-sm text-muted-foreground">Loading settings…</p>
            ) : null}
          </section>
        </>
      )}

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect the bridge?</AlertDialogTitle>
            <AlertDialogDescription>Sync, the Generator and the Inbox stop until you connect again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={disconnect}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const dirSchema = BridgeSettingsPatch.shape.extraPluginDirs.unwrap().element

type SettingsErrors = { timeout?: string; folders?: string; form?: string }

/** Whole seconds 1–3600 from the field text, or `null`. */
function parseSeconds(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null
  const seconds = Number(text)
  return seconds >= 1 && seconds <= 3600 ? seconds : null
}

/** The folder lines (blank ones ignored) or the message of the first bad line; the bridge re-checks them all. */
function parseFolders(text: string): { dirs: string[] } | { error: string } {
  const entries = text
    .split('\n')
    .map((line, index) => ({ dir: line.trim(), line: index + 1 }))
    .filter((entry) => entry.dir !== '')
  if (entries.length > EXTRA_DIRS_MAX) return { error: `Up to ${EXTRA_DIRS_MAX} folders` }
  for (const { dir, line } of entries) {
    if (dir.length > EXTRA_DIR_MAX_LENGTH) return { error: `Line ${line} is too long` }
    if (!dirSchema.safeParse(dir).success) return { error: `Line ${line} isn't an absolute path` }
  }
  return { dirs: entries.map((entry) => entry.dir) }
}

function BridgeSettingsForm({
  view,
  onSaved,
  onConnectionError,
}: {
  view: BridgeSettingsView
  onSaved: (view: BridgeSettingsView) => void
  onConnectionError: (code: ConnectionCode) => void
}) {
  const [timeout, setTimeoutText] = useState(String(Math.ceil(view.claudeTimeoutMs / 1000)))
  const [folders, setFolders] = useState(view.extraPluginDirs.join('\n'))
  const [errors, setErrors] = useState<SettingsErrors>({})
  const [saving, setSaving] = useState(false)
  const timeoutId = useId()
  const foldersId = useId()
  const timeoutErrorId = useId()
  const foldersErrorId = useId()
  const foldersHintId = useId()

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const seconds = parseSeconds(timeout)
    const parsed = parseFolders(folders)
    const next: SettingsErrors = {}
    if (seconds === null) next.timeout = 'Enter a whole number from 1 to 3600'
    if ('error' in parsed) next.folders = parsed.error
    setErrors(next)
    if (seconds === null || 'error' in parsed) return
    setSaving(true)
    try {
      onSaved(await putSettings({ claudeTimeoutMs: seconds * 1000, extraPluginDirs: parsed.dirs }))
      toast.success('Bridge settings saved')
    } catch (error) {
      if (!(error instanceof BridgeError)) throw error
      if (error.code === 'invalid_request') {
        setErrors(error.message.startsWith('claudeTimeoutMs') ? { timeout: error.message } : { folders: error.message })
      } else if (error.code === 'config_write_failed') {
        setErrors({ form: "Couldn't save the bridge settings." })
      } else if (isConnectionCode(error.code)) {
        onConnectionError(error.code)
      } else {
        setErrors({ form: error.message })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={timeoutId}>Claude timeout (seconds)</Label>
        <div className="flex items-center gap-2">
          <Input
            id={timeoutId}
            type="number"
            inputMode="numeric"
            min={1}
            max={3600}
            value={timeout}
            onChange={(e) => setTimeoutText(e.target.value)}
            readOnly={saving}
            className="w-28"
            aria-invalid={errors.timeout ? true : undefined}
            aria-describedby={errors.timeout ? timeoutErrorId : undefined}
          />
          <span className="text-sm text-muted-foreground">s</span>
        </div>
        {errors.timeout && (
          <p id={timeoutErrorId} className="text-sm text-destructive">
            {errors.timeout}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={foldersId}>Extra plugin folders</Label>
        <Textarea
          id={foldersId}
          value={folders}
          onChange={(e) => setFolders(e.target.value)}
          readOnly={saving}
          rows={3}
          className="font-mono"
          spellCheck={false}
          aria-invalid={errors.folders ? true : undefined}
          aria-describedby={errors.folders ? foldersErrorId : foldersHintId}
        />
        {errors.folders ? (
          <p id={foldersErrorId} className="text-sm text-destructive">
            {errors.folders}
          </p>
        ) : (
          <p id={foldersHintId} className="text-xs text-muted-foreground">
            One absolute path per line, up to 20.
          </p>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Port</dt>
        <dd className="font-mono">{view.port}</dd>
        <dt className="text-muted-foreground">Allowed origin</dt>
        <dd className="font-mono break-all">{view.allowedOrigin}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">Edit .data/bridge.json, then restart npm run dev.</p>
      {errors.form && (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" aria-busy={saving} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  )
}
