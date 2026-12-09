import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = path.resolve(import.meta.dirname, 'bridgeToken.ts')
const tsx = path.resolve(import.meta.dirname, '..', 'node_modules', '.bin', 'tsx')
let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'bridge-token-'))
  file = path.join(dir, 'bridge.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function run() {
  return spawnSync(tsx, [script], { encoding: 'utf8', env: { ...process.env, BRIDGE_CONFIG_PATH: file } })
}

describe('npm run bridge:token (UISET-AC8)', () => {
  it('prints the bridge URL and the token from the config file', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        port: 8799,
        token: 'a'.repeat(40),
        allowedOrigin: 'http://localhost:5199',
        claudeTimeoutMs: 5000,
        extraPluginDirs: [],
      }),
    )
    const res = run()
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('http://127.0.0.1:8799')
    expect(res.stdout).toContain('a'.repeat(40))
  })

  it('creates the file when missing and prints a token', () => {
    const res = run()
    expect(res.status).toBe(0)
    expect(res.stdout).toMatch(/[0-9a-f]{64}/)
  })

  it('exits 1 naming the field for a bad file, without printing the token', () => {
    writeFileSync(file, JSON.stringify({ version: 1, port: 0, token: 'b'.repeat(40) }))
    const res = run()
    expect(res.status).toBe(1)
    expect(res.stderr).toContain('port')
    expect(res.stdout + res.stderr).not.toContain('b'.repeat(40))
  })
})
