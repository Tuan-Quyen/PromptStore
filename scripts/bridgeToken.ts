/*
 * Prints the bridge address and token so you can paste them into Settings > Bridge.
 *
 *   npm run bridge:token
 *
 * Creates .data/bridge.json with a random token when the bridge has never started.
 */
import { loadBridgeConfig } from '../bridge/src/config'

try {
  const config = loadBridgeConfig()
  console.log(`Address: http://127.0.0.1:${config.port}`)
  console.log(`Token:   ${config.token}`)
} catch (err) {
  console.error(`bridge:token: ${(err as Error).message}`)
  process.exit(1)
}
