// `npm run admin:create`: creates the single admin user in Supabase Auth (Admin API, secret key).
// Idempotent: an existing admin is left untouched. Prints no secrets. See scripts/adminBootstrap.ts.
import { createClient } from '@supabase/supabase-js'
import { createAdmin } from './adminBootstrap'

// Same loading as bridge/src/env.ts: .env from the working directory, a missing file is fine.
try {
  process.loadEnvFile('.env')
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
}

process.exitCode = await createAdmin(
  process.env,
  (env) => createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }),
  console,
)
