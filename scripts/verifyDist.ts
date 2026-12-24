// `npm run verify:dist [dist-dir]`: post-build gate for the hosted (Vercel) bundle. Run after `npm run build`.
// Fails on: a Supabase secret key (sb_secret_ or a legacy service_role JWT), bridge code leftovers (BRIDGE_TOKEN, the library_items table (Library is bridge-only), bridge-only /api routes, the bridge storage key), dictionary data (the seed path or a known meaning), the plain
// ADMIN_EMAIL, or an inline <script> whose sha256 is missing from the CSP in vercel.json. On a Vercel build
// (process.env.VERCEL set) it also fails on blank VITE_SUPABASE_* and on a Supabase host missing from the CSP connect-src. The admin gate is an account role: no admin value
// is built in, so there is no admin hash to look for.
// Prints file names, env var names and check names only, never values.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const TEXT_FILE = /\.(html|js|css|map|json|txt)$/i
// supabase-js ships the bare "sb_secret_" prefix as a string; only a full key shape counts.
const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{16,}/
// Header and dot of a JWT; the payload segment is captured by lookahead, so one candidate never swallows the next.
const JWT_PAYLOAD = /eyJ[A-Za-z0-9_-]*\.(?=([A-Za-z0-9_-]+)\.)/g
const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
// Bridge-only strings. Deliberately not listed: /api/broadcast (a supabase-js vendor string).
// The bridge pairing storage key (src/lib/connection/bridgeConfig.ts:BRIDGE_STORAGE_KEY); pairing code is dev only.
const BRIDGE_STORAGE_KEY = 'promptstore.bridge'
// The default bridge address (bridgeConfig.ts:DEFAULT_BRIDGE_URL, port BRIDGE_DEFAULT_PORT); the dev port 4717 is not shipped either.
const BRIDGE_DEFAULT_ORIGIN = '127.0.0.1:8787'
const BRIDGE_LEFTOVERS = ['BRIDGE_TOKEN', '/api/generator/turn', '/api/generator/cancel', '/api/generator/keywords', '/api/inbox', '/api/library/scan', '/api/health', '/api/settings', 'library_items', 'claudeAiConnectors', BRIDGE_STORAGE_KEY, BRIDGE_DEFAULT_ORIGIN]
// The dictionary lives in Supabase and is never bundled (DICT, ADR-0023): the seed path and Vietnamese meanings taken from supabase/seed/dictionary.json (several domains).
const DICTIONARY_DATA = [
  'supabase/seed/dictionary',
  'Luồng thực thi nhỏ nhất trong một tiến trình',
  'Môi trường chạy JavaScript phía server, xây trên engine V8',
]
const REQUIRED_VERCEL_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']

export interface DistFile {
  name: string
  text: string
}
export interface DistOptions {
  csp: string
  env: Record<string, string | undefined>
  vercel: boolean
}

/** True when the CSP `connect-src` directive lists an https source whose host is exactly `host`. */
function connectSrcAllows(csp: string, host: string): boolean {
  const directive = csp.match(/connect-src([^;"]*)/)?.[1] ?? ''
  return directive.split(/\s+/).some((source) => {
    try {
      const url = new URL(source)
      return url.protocol === 'https:' && url.host === host
    } catch {
      return false
    }
  })
}

/** True when a JWT payload segment says `role: service_role`; anything that does not decode to that is not one. */
function isServiceRole(segment: string): boolean {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))?.role === 'service_role'
  } catch {
    return false
  }
}

/** Pure check of the built files. `notes` are non-failing one-liners (names only). */
export function checkDist(files: DistFile[], { csp, env, vercel }: DistOptions): { problems: string[]; notes: string[] } {
  const problems: string[] = []
  const notes: string[] = []
  const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase()

  if (!adminEmail) notes.push('ADMIN_EMAIL is unset: the plain-email leak check was skipped')
  if (vercel) {
    for (const name of REQUIRED_VERCEL_ENV) {
      if (!env[name]?.trim()) problems.push(`Vercel build: ${name} is blank (the bundle would ship the config-error screen)`)
    }
    // The browser may only reach the build-time Supabase project (ADR-0011): its host must be pinned in the CSP.
    const supabaseUrl = env.VITE_SUPABASE_URL?.trim()
    if (supabaseUrl) {
      let host = ''
      try {
        host = new URL(supabaseUrl).host
      } catch {
        problems.push('Vercel build: VITE_SUPABASE_URL is not a valid URL')
      }
      if (host && !connectSrcAllows(csp, host)) {
        problems.push('Vercel build: the VITE_SUPABASE_URL host is not in the vercel.json CSP connect-src')
      }
    }
  }

  for (const { name, text } of files) {
    if (SECRET_KEY.test(text)) problems.push(`${name}: contains a Supabase secret key (sb_secret_...)`)
    if ([...text.matchAll(JWT_PAYLOAD)].some(([, payload]) => isServiceRole(payload!))) {
      problems.push(`${name}: contains a Supabase service_role key (legacy JWT)`)
    }
    for (const needle of BRIDGE_LEFTOVERS) {
      if (text.includes(needle)) problems.push(`${name}: contains ${needle} (bridge code not removed from the hosted build)`)
    }
    if (DICTIONARY_DATA.some((needle) => text.includes(needle))) problems.push(`${name}: contains dictionary data (the dictionary must be read from Supabase, not bundled)`)
    if (adminEmail && text.toLowerCase().includes(adminEmail)) problems.push(`${name}: contains the plain ADMIN_EMAIL`)
    if (name.endsWith('.html')) {
      for (const [, attrs, body] of text.matchAll(INLINE_SCRIPT)) {
        if (/\bsrc\s*=/i.test(attrs)) continue
        const hash = `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`
        if (!csp.includes(hash)) problems.push(`${name}: inline <script> hash ${hash} is not in the vercel.json CSP`)
      }
    }
  }
  return { problems, notes }
}

function main(): void {
  // Same loading as scripts/createAdmin.ts: .env from the working directory, a missing file is fine.
  try {
    process.loadEnvFile('.env')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }

  const distDir = process.argv[2] ?? 'dist'
  const files = readdirSync(distDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && TEXT_FILE.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
  if (files.length === 0) {
    console.error(`verify:dist failed: no files found in ${distDir} (run npm run build first)`)
    process.exit(1)
  }

  const { problems, notes } = checkDist(
    files.map((file) => ({ name: relative(distDir, file).replaceAll('\\', '/'), text: readFileSync(file, 'utf8') })),
    { csp: readFileSync('vercel.json', 'utf8'), env: process.env, vercel: Boolean(process.env.VERCEL) },
  )
  for (const note of notes) console.log(`verify:dist note: ${note}`)
  if (problems.length > 0) {
    console.error(`verify:dist failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log(`verify:dist ok (${files.length} files)`)
}

// Run only as a script, never when imported by the tests.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
