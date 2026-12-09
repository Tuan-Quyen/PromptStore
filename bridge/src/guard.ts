import { createHash, timingSafeEqual } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'
import type { AllowedOrigin } from '@shared/allowedOrigin'

export function errorBody(code: string, message: string) {
  return { error: { code, message } }
}

const sha256 = (value: string) => createHash('sha256').update(value).digest()

/** Constant-time compare on equal-length digests. */
function tokenMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected))
}

/** The bridge answers only to its own loopback names and port, so DNS rebinding to another name or port fails. */
export function hostGuard(port: number): MiddlewareHandler {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`]
  return async (c, next) => {
    const host = c.req.header('host')
    if (!host || !hosts.includes(host)) {
      return c.json(errorBody('forbidden_host', 'Host not allowed'), 403)
    }
    await next()
  }
}

/**
 * Origin / Sec-Fetch-Site rule and CORS (ADR-0010). The one allowed Origin is echoed back, never `*`, and no
 * credentials header is ever sent (the token travels in `Authorization`, not a cookie). A preflight from the
 * allowed Origin is answered here, before the bearer check, because a browser sends it without the token.
 * `Sec-Fetch-Site` cross-site / same-site is accepted only together with the allowed Origin: that is the browser
 * pairing from the dev server; without an Origin it is a foreign page's no-cors request.
 */
export function originGuard(allowed: AllowedOrigin): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header('origin')
    const site = c.req.header('sec-fetch-site')
    const originAllowed = origin !== undefined && allowed.origins.includes(origin)
    const originOk = origin === undefined || originAllowed
    const siteOk = site === undefined || site === 'same-origin' || site === 'none' || originAllowed
    if (!originOk || !siteOk) {
      return c.json(errorBody('forbidden_origin', 'Origin not allowed'), 403)
    }
    if (originAllowed) {
      c.header('Access-Control-Allow-Origin', origin)
      c.header('Vary', 'Origin')
      if (c.req.method === 'OPTIONS') {
        c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE')
        c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        c.header('Access-Control-Max-Age', '600')
        return c.body(null, 204)
      }
    }
    await next()
  }
}

/** Own bearer check (not hono/bearer-auth, which answers 400 to a malformed header): every failure is 401. */
export function bearerGuard(token: string): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? ''
    const prefix = 'Bearer '
    const given = header.startsWith(prefix) ? header.slice(prefix.length) : ''
    // Compare even when empty so every path does the same work; empty never passes.
    if (!tokenMatches(given, token) || given === '') {
      return c.json(errorBody('unauthorized', 'Missing or invalid token'), 401)
    }
    await next()
  }
}

export function jsonContentTypeGuard(): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method === 'POST' || c.req.method === 'PUT') {
      const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
      if (type !== 'application/json') {
        return c.json(errorBody('unsupported_media_type', 'Content-Type must be application/json'), 415)
      }
    }
    await next()
  }
}

/** Guard chain in ADR-0010 order: Host (own port), Origin / Sec-Fetch-Site + CORS, bearer, Content-Type. */
export function guardChain(opts: { token: string; allowed: AllowedOrigin; port: number }): MiddlewareHandler[] {
  return [hostGuard(opts.port), originGuard(opts.allowed), bearerGuard(opts.token), jsonContentTypeGuard()]
}
