import { describe, expect, it } from 'vitest'
import { BridgeSettingsPatch, BridgeSettingsView, describePatchIssue } from './bridgeSettings'

const issueOf = (input: unknown): string => {
  const result = BridgeSettingsPatch.safeParse(input)
  if (result.success) throw new Error('expected a rejection')
  return describePatchIssue(result.error.issues[0]!)
}

describe('BridgeSettingsPatch (UISET-AC7)', () => {
  it('accepts either field, both, or neither', () => {
    expect(BridgeSettingsPatch.parse({})).toEqual({})
    expect(BridgeSettingsPatch.parse({ claudeTimeoutMs: 1000 })).toEqual({ claudeTimeoutMs: 1000 })
    expect(BridgeSettingsPatch.parse({ extraPluginDirs: ['/a', 'C:\\b', '\\\\srv\\share'] }).extraPluginDirs).toHaveLength(3)
    expect(BridgeSettingsPatch.parse({ claudeTimeoutMs: 3_600_000, extraPluginDirs: [] })).toEqual({
      claudeTimeoutMs: 3_600_000,
      extraPluginDirs: [],
    })
  })

  it.each([
    [999, 'claudeTimeoutMs'],
    [3_600_001, 'claudeTimeoutMs'],
    [1500.5, 'claudeTimeoutMs'],
    ['5000', 'claudeTimeoutMs'],
    [null, 'claudeTimeoutMs'],
  ])('rejects timeout %j naming the field', (value, field) => {
    expect(issueOf({ claudeTimeoutMs: value })).toMatch(new RegExp(`^${field}:`))
  })

  it.each([
    ['port', 9000],
    ['token', 'x'.repeat(40)],
    ['allowedOrigin', 'http://localhost:1'],
    ['version', 1],
    ['other', true],
  ])('is strict: %s cannot be set and the message names it, not its value', (key, value) => {
    const message = issueOf({ [key]: value })
    expect(message).toContain(key)
    expect(message).not.toContain(String(value))
  })

  it('names the line of a bad folder', () => {
    expect(issueOf({ extraPluginDirs: ['/ok', 'relative/dir'] })).toMatch(/^extraPluginDirs\.1: /)
    expect(issueOf({ extraPluginDirs: ['/ok', '/ok2', ''] })).toMatch(/^extraPluginDirs\.2: /)
    expect(issueOf({ extraPluginDirs: ['/a\0b'] })).toMatch(/^extraPluginDirs\.0: .*NUL/)
    expect(issueOf({ extraPluginDirs: ['/' + 'a'.repeat(1024)] })).toMatch(/^extraPluginDirs\.0: /)
    expect(issueOf({ extraPluginDirs: [7] })).toMatch(/^extraPluginDirs\.0: /)
  })

  it('allows exactly 1024 characters and 20 folders, not one more', () => {
    expect(BridgeSettingsPatch.safeParse({ extraPluginDirs: ['/' + 'a'.repeat(1023)] }).success).toBe(true)
    const twenty = Array.from({ length: 20 }, (_, i) => `/p${i}`)
    expect(BridgeSettingsPatch.safeParse({ extraPluginDirs: twenty }).success).toBe(true)
    expect(issueOf({ extraPluginDirs: [...twenty, '/p20'] })).toMatch(/^extraPluginDirs: /)
  })

  it('never echoes a rejected value in a message', () => {
    expect(issueOf({ extraPluginDirs: ['secret-relative-path'] })).not.toContain('secret-relative-path')
  })
})

describe('BridgeSettingsView', () => {
  it('has exactly four fields and no token', () => {
    const view = { claudeTimeoutMs: 5000, extraPluginDirs: [], port: 8787, allowedOrigin: 'http://localhost:4717' }
    expect(BridgeSettingsView.parse(view)).toEqual(view)
    expect(BridgeSettingsView.safeParse({ ...view, token: 'x'.repeat(40) }).success).toBe(false)
  })
})
