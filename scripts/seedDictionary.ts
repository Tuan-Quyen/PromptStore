// `npm run dictionary:seed [-- --apply]`: replaces the whole dictionary in Supabase from supabase/seed/dictionary.json.
// Dry run unless --apply. Env (.env): VITE_SUPABASE_URL, SUPABASE_SECRET_KEY. Prints host and counts, never the key. See scripts/dictionarySeed.ts.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { seedDictionary } from './dictionarySeed'

// Same loading as scripts/createAdmin.ts: .env from the working directory, a missing file is fine.
try {
  process.loadEnvFile('.env')
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
}

process.exitCode = await seedDictionary({
  env: process.env,
  apply: process.argv.includes('--apply'),
  read: () => readFileSync(new URL('../supabase/seed/dictionary.json', import.meta.url), 'utf8'),
  createClient: (url, key) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  log: console,
})
