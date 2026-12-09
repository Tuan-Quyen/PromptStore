// `npm run dev` runs this first: a bad bridge file or a forbidden VITE_* variable stops the whole command.
import { assertNoForbiddenViteVars } from '../../vite.config'
import { findLegacyEnvNames, loadBridgeConfigOrExit } from './config'

try {
  process.loadEnvFile('.env')
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
}

const legacy = findLegacyEnvNames()
if (legacy.length > 0) {
  console.warn(
    `Warning: ${legacy.join(', ')} in .env is no longer read. The bridge settings live in .data/bridge.json; remove the leftover from .env.`,
  )
}

// Creates .data/bridge.json on the first run; exits 1 naming the field when it is invalid.
loadBridgeConfigOrExit()
try {
  assertNoForbiddenViteVars(process.env)
} catch (err) {
  console.error(`Configuration error: ${(err as Error).message}`)
  process.exit(1)
}
