export type AllowedOrigin = {
  /** `http://<hostname>:<port>`, never ends in `/`. */
  origin: string
  hostname: 'localhost' | '127.0.0.1'
  port: number
  /** Accepted `Host` header values (both loopback names). */
  hosts: [string, string]
  /** Accepted `Origin` header values (both loopback names). */
  origins: [string, string]
}

// Strict on purpose: http, a loopback name, an explicit port without leading zero, at most one trailing "/".
const PATTERN = /^http:\/\/(localhost|127\.0\.0\.1):([1-9]\d{0,4})\/?$/

/**
 * Single source for the Vite dev server host/port and the bridge Host/Origin allowlists.
 * Throws an error naming BRIDGE_ALLOWED_ORIGIN for anything else.
 */
export function parseAllowedOrigin(value: unknown): AllowedOrigin {
  const match = typeof value === 'string' ? PATTERN.exec(value) : null
  const port = match ? Number(match[2]) : 0
  if (!match || port > 65535) {
    throw new Error(
      'BRIDGE_ALLOWED_ORIGIN must be http://localhost:<port> or http://127.0.0.1:<port> with a port from 1 to 65535',
    )
  }
  const hostname = match[1] as AllowedOrigin['hostname']
  return {
    origin: `http://${hostname}:${port}`,
    hostname,
    port,
    hosts: [`localhost:${port}`, `127.0.0.1:${port}`],
    origins: [`http://localhost:${port}`, `http://127.0.0.1:${port}`],
  }
}
