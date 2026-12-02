import { serve } from '@hono/node-server'
import type { Hono } from 'hono'

/** Loopback only (PROM-AC41, ADR-0003): never 0.0.0.0 or ::. */
export const BIND_HOST = '127.0.0.1'

export function startServer(app: Hono, port: number, onListen?: (port: number) => void) {
  return serve({ fetch: app.fetch, hostname: BIND_HOST, port }, (info) => onListen?.(info.port))
}
