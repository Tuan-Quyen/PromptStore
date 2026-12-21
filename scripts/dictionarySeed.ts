import { DictionarySeed } from '../shared/dictionary'

/**
 * Pure parts of `npm run dictionary:seed` (scripts/seedDictionary.ts): validate the seed file, call replace_dictionary, check the counts.
 * Prints host, counts and variable NAMES only, never the key. Without `apply` nothing is created or sent.
 */

const PRINTABLE_ASCII = /^[\x21-\x7e]+$/
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

function isSecureUrl(url: string): boolean {
  const { protocol, hostname } = new URL(url)
  return protocol === 'https:' || (protocol === 'http:' && LOOPBACK.has(hostname))
}

const COUNT_KEYS = ['domains', 'sections', 'coreLinks', 'keywords'] as const

export type SeedClient = { rpc: (fn: string, args: { doc: unknown }) => PromiseLike<{ data: unknown; error: { message: string; code?: string; name?: string } | null }> }
export type SeedLog = { log: (message: string) => void; error: (message: string) => void }
export interface SeedDeps {
  env: Record<string, string | undefined>
  apply: boolean
  read: () => string
  createClient: (url: string, secretKey: string) => SeedClient
  log: SeedLog
}

/** Returns the process exit code: 0 on a dry run or a verified apply, 1 on anything else. */
export async function seedDictionary({ env, apply, read, createClient, log }: SeedDeps): Promise<number> {
  const url = env.VITE_SUPABASE_URL?.trim() ?? ''
  const secretKey = env.SUPABASE_SECRET_KEY?.trim() ?? ''
  let host = ''
  try {
    host = new URL(url).host
  } catch {
    // reported below as a missing VITE_SUPABASE_URL
  }
  const missing = [...(host ? [] : ['VITE_SUPABASE_URL']), ...(secretKey ? [] : ['SUPABASE_SECRET_KEY'])]
  if (missing.length > 0) {
    log.error(`dictionary:seed failed: set ${missing.join(', ')} in .env`)
    return 1
  }
  // A key with a newline or other odd character must never reach the client (its error could echo it).
  if (!PRINTABLE_ASCII.test(secretKey)) {
    log.error('dictionary:seed failed: SUPABASE_SECRET_KEY has characters a key never holds; check .env')
    return 1
  }
  if (!isSecureUrl(url)) {
    log.error('dictionary:seed failed: VITE_SUPABASE_URL must be https (http only for localhost)')
    return 1
  }

  let doc: DictionarySeed
  try {
    const parsed = DictionarySeed.safeParse(JSON.parse(read()))
    if (!parsed.success) {
      log.error(`dictionary:seed failed: the seed file is invalid:\n${parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).slice(0, 10).join('\n')}`)
      return 1
    }
    doc = parsed.data
  } catch {
    log.error('dictionary:seed failed: the seed file is not readable JSON')
    return 1
  }

  const summary = COUNT_KEYS.map((key) => `${key} ${doc.counts[key]}`).join(', ')
  log.log(`dictionary:seed target ${host}, file holds ${summary}`)
  if (!apply) {
    log.log('dictionary:seed dry run: nothing written. Add --apply to replace the whole dictionary on that project.')
    return 0
  }

  const { data, error } = await createClient(url, secretKey).rpc('replace_dictionary', { doc })
  if (error) {
    log.error(`dictionary:seed failed: ${error.code ?? error.name ?? 'unknown error'} (the old dictionary is unchanged)`)
    return 1
  }
  const returned = (data ?? {}) as Record<string, unknown>
  const differ = COUNT_KEYS.filter((key) => returned[key] !== doc.counts[key])
  if (differ.length > 0) {
    log.error(`dictionary:seed failed: returned counts differ for ${differ.join(', ')}`)
    return 1
  }
  log.log(`dictionary:seed applied: ${summary}`)
  return 0
}
