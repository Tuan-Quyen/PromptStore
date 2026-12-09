import { describe, expect, it } from 'vitest'
import { parseAllowedOrigin } from './allowedOrigin'

describe('parseAllowedOrigin', () => {
  it.each(['localhost', '127.0.0.1'] as const)('accepts http://%s:4717', (hostname) => {
    expect(parseAllowedOrigin(`http://${hostname}:4717`)).toEqual({
      origin: `http://${hostname}:4717`,
      hostname,
      port: 4717,
      origins: ['http://localhost:4717', 'http://127.0.0.1:4717'],
    })
  })

  it('accepts the port boundaries 1 and 65535', () => {
    expect(parseAllowedOrigin('http://localhost:1').port).toBe(1)
    expect(parseAllowedOrigin('http://localhost:65535').port).toBe(65535)
  })

  it('normalises one trailing slash away', () => {
    const withSlash = parseAllowedOrigin('http://localhost:4717/')
    expect(withSlash).toEqual(parseAllowedOrigin('http://localhost:4717'))
    expect(withSlash.origin.endsWith('/')).toBe(false)
  })

  it.each([
    ['empty', ''],
    ['no port', 'http://localhost'],
    ['https', 'https://localhost:4717'],
    ['IPv6 loopback', 'http://[::1]:4717'],
    ['0.0.0.0', 'http://0.0.0.0:4717'],
    ['trailing dot host', 'http://localhost.:4717'],
    ['other host', 'http://example.com:4717'],
    ['path', 'http://localhost:4717/app'],
    ['two trailing slashes', 'http://localhost:4717//'],
    ['query', 'http://localhost:4717/?a=1'],
    ['hash', 'http://localhost:4717#x'],
    ['userinfo', 'http://user:pw@localhost:4717'],
    ['port 0', 'http://localhost:0'],
    ['port 65536', 'http://localhost:65536'],
    ['port 100000', 'http://localhost:100000'],
    ['non-numeric port', 'http://localhost:abc'],
    ['leading-zero port', 'http://localhost:04717'],
    ['surrounding space', ' http://localhost:4717'],
  ])('rejects %s and names allowedOrigin', (_label, value) => {
    expect(() => parseAllowedOrigin(value)).toThrow(/allowedOrigin/)
  })

  it.each([undefined, null, 4717])('rejects the non-string %s', (value) => {
    expect(() => parseAllowedOrigin(value)).toThrow(/allowedOrigin/)
  })
})
