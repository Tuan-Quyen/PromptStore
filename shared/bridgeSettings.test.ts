import { describe, expect, it } from 'vitest'
import { BridgeSettingsPatch, BridgeSettingsView, describePatchIssue } from './bridgeSettings'

const issueOf = (input: unknown): string => {
  const result = BridgeSettingsPatch.safeParse(input)
  if (result.success) throw new Error('expected a rejection')
  return describePatchIssue(result.error.issues[0]!)
}

describe('BridgeSettingsPatch (UISET-AC7)', () => {
  it('accepts the timeout or nothing', () => {
    expect(BridgeSettingsPatch.parse({})).toEqual({})
    expect(BridgeSettingsPatch.parse({ claudeTimeoutMs: 1000 })).toEqual({ claudeTimeoutMs: 1000 })
    expect(BridgeSettingsPatch.parse({ claudeTimeoutMs: 3_600_000 })).toEqual({ claudeTimeoutMs: 3_600_000 })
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
    ['extraPluginDirs', ['/a']],
  ])('is strict: %s cannot be set and the message names it, not its value', (key, value) => {
    const message = issueOf({ [key]: value })
    expect(message).toContain(key)
    expect(message).not.toContain(String(value))
  })
})

describe('BridgeSettingsView', () => {
  it('has exactly three fields and no token', () => {
    const view = { claudeTimeoutMs: 5000, port: 8787, allowedOrigin: 'http://localhost:4717' }
    expect(BridgeSettingsView.parse(view)).toEqual(view)
    expect(BridgeSettingsView.safeParse({ ...view, token: 'x'.repeat(40) }).success).toBe(false)
    expect(BridgeSettingsView.safeParse({ ...view, extraPluginDirs: [] }).success).toBe(false)
  })
})
