// `npm run verify:dist [dist-dir]`: post-build gate for the hosted (Vercel) bundle. Run after `npm run build`.
// Fails on: a Supabase secret key, bridge code leftovers (BRIDGE_TOKEN, bridge-only /api routes), the plain
// ADMIN_EMAIL, or an inline <script> whose sha256 is missing from the CSP in vercel.json. On a Vercel build
// (process.env.VERCEL set) it also fails on blank required env and on a bundle without the admin email hash.
// Prints file names, env var names and check names only, never values.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

const TEXT_FILE = /\.(html|js|css|map|json|txt)$/i
// supabase-js ships the bare "sb_secret_" prefix as a string; only a full key shape counts.
const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{16,}/
const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
// Bridge-only strings. Deliberately not listed: /api/library/scan (accepted unreachable Sync code) and
// /api/broadcast (a supabase-js vendor string).
const BRIDGE_LEFTOVERS = ['BRIDGE_TOKEN', '/api/generator/turn', '/api/generator/cancel', '/api/inbox', '/api/health']
const REQUIRED_VERCEL_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'ADMIN_EMAIL']

export interface DistFile {
  name: string
  text: string
}
export interface DistOptions {
  csp: string
  env: Record<string, string | undefined>
  vercel: boolean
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
    // Same rule as vite.config.ts adminEmailSha256 (trimmed, lower-cased).
    if (adminEmail) {
      const hash = createHash('sha256').update(adminEmail).digest('hex')
      if (!files.some((f) => f.text.includes(hash))) {
        problems.push('Vercel build: the bundle does not contain the SHA-256 of ADMIN_EMAIL (VITE_ADMIN_EMAIL_SHA256 not injected or ADMIN_EMAIL malformed)')
      }
    }
  }

  for (const { name, text } of files) {
    if (SECRET_KEY.test(text)) problems.push(`${name}: contains a Supabase secret key (sb_secret_...)`)
    for (const needle of BRIDGE_LEFTOVERS) {
      if (text.includes(needle)) problems.push(`${name}: contains ${needle} (bridge code not removed from the hosted build)`)
    }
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
