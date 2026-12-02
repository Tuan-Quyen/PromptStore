import { createApp } from './app'
import { loadEnvOrExit } from './env'
import { startServer } from './server'

const env = loadEnvOrExit()
const app = createApp({
  token: env.token,
  allowed: env.allowed,
  claudeTimeoutMs: env.claudeTimeoutMs,
  extraPluginDirs: env.extraPluginDirs,
})
startServer(app, env.port, (port) => console.log(`Bridge listening on 127.0.0.1:${port}`))
