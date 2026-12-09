/*
 * Sends prompt drafts to the Prompt Store inbox on the running bridge (`npm run dev`).
 * It reads the bridge port and token from .data/bridge.json and calls the bridge directly; the token is never printed.
 *
 *   npm run prompt:send -- "<intent>" [--category <name>]   bridge's Claude writes one prompt
 *   npm run prompt:send -- --file <drafts.json>             import ready drafts ({ drafts: [...] } or [...])
 *   npm run prompt:send -- --list                           show pending drafts
 *
 * From another folder: npm --prefix <PromptStore path> run prompt:send -- "<intent>"
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defaultConfigPath, loadBridgeConfig, type BridgeConfig } from '../bridge/src/config'
import { INBOX_MAX_DRAFTS_PER_REQUEST } from '../shared/inbox'

function fail(message: string): never {
  console.error(`prompt:send: ${message}`)
  process.exit(1)
}

/** Read-only: a missing file means the bridge never started, so do not create one (and its token) from here. */
function bridgeConfig(): BridgeConfig {
  const file = defaultConfigPath()
  if (!existsSync(file)) return fail('the bridge has not started yet. Run `npm run dev` in the Prompt Store folder.')
  try {
    return loadBridgeConfig(file)
  } catch (err) {
    return fail((err as Error).message)
  }
}

async function call(method: 'GET' | 'POST', body?: unknown): Promise<{ drafts: Array<{ id: string; title: string; category?: string }> }> {
  const { port, token } = bridgeConfig()
  let res: Response
  try {
    res = await fetch(`http://127.0.0.1:${port}/api/inbox`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    return fail('cannot reach the bridge. Start it with `npm run dev` in the Prompt Store folder.')
  }
  const text = await res.text()
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return fail(`unexpected response (HTTP ${res.status}). Is \`npm run dev\` running?`)
  }
  if (!res.ok) {
    const error = (json as { error?: { code?: string; message?: string } }).error
    return fail(`${error?.code ?? res.status}: ${error?.message ?? 'request failed'}`)
  }
  return json as { drafts: Array<{ id: string; title: string; category?: string }> }
}

function print(label: string, drafts: Array<{ title: string; category?: string }>) {
  console.log(`${label}: ${drafts.length}`)
  for (const d of drafts) console.log(`  - ${d.title}${d.category ? ` [${d.category}]` : ''}`)
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 0 || args.includes('--help')) {
    console.log('Usage: npm run prompt:send -- "<intent>" [--category <name>] | --file <drafts.json> | --list')
    return
  }

  if (args[0] === '--list') {
    print('Pending drafts', (await call('GET')).drafts)
    return
  }

  if (args[0] === '--file') {
    const file = args[1] ?? fail('--file needs a path')
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8'))
    } catch (err) {
      return fail(`cannot read ${file}: ${(err as Error).message}`)
    }
    const drafts = Array.isArray(parsed) ? parsed : (parsed as { drafts?: unknown }).drafts
    if (!Array.isArray(drafts) || drafts.length === 0) fail('the file must hold { "drafts": [...] } or an array')
    const sent = []
    for (let i = 0; i < drafts.length; i += INBOX_MAX_DRAFTS_PER_REQUEST) {
      sent.push(...(await call('POST', { drafts: drafts.slice(i, i + INBOX_MAX_DRAFTS_PER_REQUEST) })).drafts)
    }
    print('Added to inbox', sent)
    console.log('Open the app → Inbox to review and save.')
    return
  }

  const catIndex = args.indexOf('--category')
  const category = catIndex >= 0 ? (args[catIndex + 1] ?? fail('--category needs a name')) : undefined
  const rest = catIndex < 0 ? args : args.filter((_, i) => i !== catIndex && i !== catIndex + 1)
  const intent = rest.join(' ').trim()
  if (!intent) fail('intent is empty')
  console.log('Asking the bridge\'s Claude to write the prompt (can take up to 2 minutes)...')
  print('Added to inbox', (await call('POST', { intent, ...(category ? { category } : {}) })).drafts)
  console.log('Open the app → Inbox to review and save.')
}

void main()
