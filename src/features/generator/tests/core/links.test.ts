import { describe, expect, it } from 'vitest'
import { callLine } from '@shared/library'
import { scanOfRows } from '@/features/library/fakeScan'
import { matchLinks, sendableLinks } from '../../links'

const scan = scanOfRows([
  { type: 'skill', plugin: '', name: 'pdf' },
  { type: 'skill', plugin: '', name: 'sql-review' },
  { type: 'skill', plugin: '', name: 'plan' },
  { type: 'skill', plugin: 'technical-team', name: 'feature' },
  { type: 'command', plugin: 'technical-team', name: 'run' },
  { type: 'mcp', plugin: '', name: 'github' },
  { type: 'mcp', plugin: '', name: 'supabase' },
  { type: 'skill', plugin: 'off-plugin', name: 'secret', disabled: true },
  { type: 'mcp', plugin: 'off-plugin', name: 'hidden-server', disabled: true },
])

const names = (idea: string, keywords: { domain: string; keyword: string }[] = []) =>
  matchLinks(scan, idea, keywords).map((m) => `${m.link.type}:${m.link.plugin}:${m.link.name}`)
const kw = (keyword: string) => ({ domain: 'Databases', keyword })

describe('matchLinks uses the idea and chosen keywords, ignores one-word skills in the idea and turned-off items', () => {
  it('an MCP server or plugin named whole in the idea matches, ignoring case', () => {
    expect(names('open a GitHub issue')).toEqual(['mcp::github'])
    expect(names('use technical-team to ship it')).toEqual(['plugin::technical-team'])
  })

  it('a skill of two or more words matches when its whole name is in the idea; with - _ : . read as spaces', () => {
    expect(names('please do a sql review today')).toEqual(['skill::sql-review'])
    expect(names('use sql-review here')).toEqual(['skill::sql-review'])
    expect(names('please review my SQL')).toEqual([])
  })

  it('a one-word skill never matches on the idea alone (plan, pdf, feature are everyday words)', () => {
    expect(names('plan a trip and read a pdf about a feature')).toEqual([])
  })

  it('a name equal to a chosen keyword matches, even a one-word skill; the idea need not say it', () => {
    expect(names('làm app bán bánh online', [kw('pdf')])).toEqual(['skill::pdf'])
    expect(names('a store', [kw('Supabase')])).toEqual(['mcp::supabase'])
    expect(names('a store', [kw('PostgreSQL')])).toEqual([])
  })

  it('does not match inside a longer word', () => {
    expect(names('githubs and subgithub')).toEqual([])
  })

  it('a plugin skill is called as plugin:name, commands are never linked', () => {
    expect(names('anything', [kw('feature')])).toEqual(['skill:technical-team:feature'])
    expect(callLine({ type: 'skill', plugin: 'technical-team', name: 'feature' })).toBe('Use the Skill tool: technical-team:feature')
    expect(names('run', [kw('run')])).toEqual([])
  })

  it('turned-off items are found but flagged disabled, and sendableLinks drops them', () => {
    const found = matchLinks(scan, 'use hidden-server and off-plugin', [kw('secret')])
    expect(found.filter((m) => m.disabled).map((m) => m.link.name).sort()).toEqual(['hidden-server', 'off-plugin', 'secret'])
    expect(sendableLinks(matchLinks(scan, 'x', [kw('secret'), kw('pdf')]))).toEqual([{ type: 'skill', plugin: '', name: 'pdf' }])
  })

  it('a match carries identity only: no description or hint', () => {
    for (const m of matchLinks(scanOfRows([{ type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs' }]), 'x', [kw('pdf')])) {
      expect(Object.keys(m.link).sort()).toEqual(['name', 'plugin', 'type'])
      expect(Object.keys(m).sort()).toEqual(['disabled', 'link'])
    }
  })

  it('finds each identity once and returns nothing for an empty idea with no keywords, or no scan', () => {
    expect(names('github GitHub github', [kw('github')])).toEqual(['mcp::github'])
    expect(matchLinks(scan, '  ', [])).toEqual([])
    expect(matchLinks(undefined, 'github', [kw('github')])).toEqual([])
  })

  it('sendableLinks keeps at most 5, unique', () => {
    const many = scanOfRows(Array.from({ length: 8 }, (_, i) => ({ type: 'mcp' as const, plugin: '', name: `tool${i}` })))
    const found = matchLinks(many, Array.from({ length: 8 }, (_, i) => `tool${i}`).join(' '), [])
    expect(found).toHaveLength(8)
    expect(sendableLinks([...found, ...found])).toHaveLength(5)
  })
})
