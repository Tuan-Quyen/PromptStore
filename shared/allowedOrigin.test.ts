import { describe, expect, it } from 'vitest'
import { parseAllowedOrigin } from './allowedOrigin'

describe('parseAllowedOrigin', () => {
  it.each(['localhost', '127.0.0.1'] as const)('accepts http://%s:5173', (hostname) => {
    expect(parseAllowedOrigin(`http://${hostname}:5173`)).toEqual({
      origin: `http://${hostname}:5173`,
      hostname,
      port: 5173,
      hosts: ['localhost:5173', '127.0.0.1:5173'],
      origins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    })
  })

  it('accepts the port boundaries 1 and 65535', () => {
    expect(parseAllowedOrigin('http://localhost:1').port).toBe(1)
    expect(parseAllowedOrigin('http://localhost:65535').port).toBe(65535)
  })

  it('normalises one trailing slash away', () => {
    const withSlash = parseAllowedOrigin('http://localhost:5173/')
    expect(withSlash).toEqual(parseAllowedOrigin('http://localhost:5173'))
    expect(withSlash.origin.endsWith('/')).toBe(false)
  })

  it.each([
    ['empty', ''],
    ['no port', 'http://localhost'],
    ['https', 'https://localhost:5173'],
    ['IPv6 loopback', 'http://[::1]:5173'],
    ['0.0.0.0', 'http://0.0.0.0:5173'],
    ['trailing dot host', 'http://localhost.:5173'],
    ['other host', 'http://example.com:5173'],
    ['path', 'http://localhost:5173/app'],
    ['two trailing slashes', 'http://localhost:5173//'],
    ['query', 'http://localhost:5173/?a=1'],
    ['hash', 'http://localhost:5173#x'],
    ['userinfo', 'http://user:pw@localhost:5173'],
    ['port 0', 'http://localhost:0'],
    ['port 65536', 'http://localhost:65536'],
    ['port 100000', 'http://localhost:100000'],
    ['non-numeric port', 'http://localhost:abc'],
    ['leading-zero port', 'http://localhost:05173'],
    ['surrounding space', ' http://localhost:5173'],
  ])('rejects %s and names BRIDGE_ALLOWED_ORIGIN', (_label, value) => {
    expect(() => parseAllowedOrigin(value)).toThrow(/BRIDGE_ALLOWED_ORIGIN/)
  })

  it.each([undefined, null, 5173])('rejects the non-string %s', (value) => {
    expect(() => parseAllowedOrigin(value)).toThrow(/BRIDGE_ALLOWED_ORIGIN/)
  })
})
