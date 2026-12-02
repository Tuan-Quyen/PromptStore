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

export function hostGuard(allowed: AllowedOrigin): MiddlewareHandler {
  return async (c, next) => {
    const host = c.req.header('host')
    if (!host || !allowed.hosts.includes(host)) {
      return c.json(errorBody('forbidden_host', 'Host not allowed'), 403)
    }
    await next()
  }
}

export function originGuard(allowed: AllowedOrigin): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header('origin')
    const site = c.req.header('sec-fetch-site')
    const originOk = origin === undefined || allowed.origins.includes(origin)
    const siteOk = site === undefined || site === 'same-origin' || site === 'none'
    if (!originOk || !siteOk) {
      return c.json(errorBody('forbidden_origin', 'Origin not allowed'), 403)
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
    if (c.req.method === 'POST') {
      const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
      if (type !== 'application/json') {
        return c.json(errorBody('unsupported_media_type', 'Content-Type must be application/json'), 415)
      }
    }
    await next()
  }
}

/** Guard chain in ADR-0003 order: Host, Origin / Sec-Fetch-Site, bearer, Content-Type. */
export function guardChain(opts: { token: string; allowed: AllowedOrigin }): MiddlewareHandler[] {
  return [hostGuard(opts.allowed), originGuard(opts.allowed), bearerGuard(opts.token), jsonContentTypeGuard()]
}
