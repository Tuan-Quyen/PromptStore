// `npm run dev` runs this first: a bad env stops the whole command before Vite or the bridge start.
import { assertNoForbiddenViteVars } from '../../vite.config'
import { loadEnvOrExit } from './env'

loadEnvOrExit()
try {
  assertNoForbiddenViteVars(process.env)
} catch (err) {
  console.error(`Configuration error: ${(err as Error).message}`)
  process.exit(1)
}
