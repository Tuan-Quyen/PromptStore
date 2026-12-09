import { createApp } from './app'
import { loadBridgeConfigOrExit } from './config'
import { startServer } from './server'

const config = loadBridgeConfigOrExit()
const app = createApp({
  token: config.token,
  allowed: config.allowed,
  port: config.port,
  claudeTimeoutMs: config.claudeTimeoutMs,
  extraPluginDirs: config.extraPluginDirs,
})
startServer(app, config.port, (port) => {
  console.log(`Bridge listening on 127.0.0.1:${port}`)
  console.log('Pair the browser with the token from: npm run bridge:token')
})
