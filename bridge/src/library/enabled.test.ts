import { describe, expect, it } from 'vitest'
import { enabledIn, mcpDisabled, parseBlocklist, parseSettings, pluginActive, skillOff, type Layer, type Scope } from './enabled'

const settings = (json: unknown): Layer => parseSettings(json) ?? 'unknown'
const scope = (base: Layer, local: Layer = 'absent'): Scope => ({ base, local })

describe('parseSettings', () => {
  it('takes only enabledPlugins and skillOverrides', () => {
    const s = parseSettings({ enabledPlugins: { 'a@m': true, 'b@m': 'yes' }, skillOverrides: { x: 'off', y: 1 }, env: { K: 'v' } })
    expect([...(s?.enabled ?? [])]).toEqual([['a@m', true]])
    expect([...(s?.overrides ?? [])]).toEqual([['x', 'off']])
    expect(JSON.stringify(s)).not.toContain('env')
  })
  it('is null for a non-object or a wrong-shaped known key', () => {
    for (const bad of [null, [], 'x', 1, { enabledPlugins: [] }, { skillOverrides: 'off' }]) expect(parseSettings(bad)).toBeNull()
    expect(parseSettings({})).not.toBeNull()
  })
})

describe('parseBlocklist', () => {
  it('reads objects and strings; null when malformed', () => {
    expect([...(parseBlocklist({ plugins: [{ plugin: 'a@m' }, 'b@m', { x: 1 }, 5] }) ?? [])]).toEqual(['a@m', 'b@m'])
    for (const bad of [null, [], {}, { plugins: {} }]) expect(parseBlocklist(bad)).toBeNull()
  })
})

describe('enabledIn / skillOff layering', () => {
  it('local beats base; absent key is false; unknown only where it could decide', () => {
    const on = settings({ enabledPlugins: { k: true } })
    const off = settings({ enabledPlugins: { k: false } })
    expect(enabledIn(scope(on), 'k')).toBe(true)
    expect(enabledIn(scope(on), 'other')).toBe(false)
    expect(enabledIn(scope('absent'), 'k')).toBe(false)
    expect(enabledIn(scope(on, off), 'k')).toBe(false)
    expect(enabledIn(scope(off, on), 'k')).toBe(true)
    expect(enabledIn(scope(on, 'unknown'), 'k')).toBe('unknown')
    expect(enabledIn(scope('unknown', on), 'k')).toBe(true)
    expect(enabledIn(scope('unknown', off), 'k')).toBe(false)
    expect(enabledIn(scope('unknown'), 'k')).toBe('unknown')
  })
  it('skillOff is true only for a known off', () => {
    const off = settings({ skillOverrides: { s: 'off', t: 'on' } })
    expect(skillOff(scope(off), 's')).toBe(true)
    expect(skillOff(scope(off), 't')).toBe(false)
    expect(skillOff(scope(off), 'u')).toBe(false)
    expect(skillOff(scope(off, 'unknown'), 's')).toBe(false)
    expect(skillOff(scope('unknown'), 's')).toBe(false)
  })
})

describe('pluginActive', () => {
  const on = scope(settings({ enabledPlugins: { k: true } }))
  const none = scope('absent')
  it('user scope or any project scope enables; missing project never does; unknown keeps', () => {
    expect(pluginActive(on, 'k', [])).toBe(true)
    expect(pluginActive(none, 'k', [])).toBe(false)
    expect(pluginActive(none, 'k', ['missing', none])).toBe(false)
    expect(pluginActive(none, 'k', ['missing', on])).toBe(true)
    expect(pluginActive(none, 'k', [scope('unknown')])).toBe(true)
    expect(pluginActive(scope('unknown'), 'k', [])).toBe(true)
  })
})

describe('mcpDisabled', () => {
  const d = new Map([['p1', new Set(['x', 'y'])], ['p2', new Set(['y'])]])
  it('needs every running project to disable it, and at least one project', () => {
    expect(mcpDisabled(['p1', 'p2'], d, 'y')).toBe(true)
    expect(mcpDisabled(['p1', 'p2'], d, 'x')).toBe(false)
    expect(mcpDisabled(['p1'], d, 'x')).toBe(true)
    expect(mcpDisabled([], d, 'x')).toBe(false)
  })
})
