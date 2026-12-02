import { describe, expect, it } from 'vitest'
import { buildClaudeArgs, CLAUDE_MAX_TURNS } from './args'

const schema = { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] }

describe('buildClaudeArgs (AC44)', () => {
  it('returns exactly the locked-down arg list', () => {
    expect(buildClaudeArgs({ schema, maxTurns: 3 })).toEqual([
      '-p',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schema),
      '--tools',
      '',
      '--strict-mcp-config',
      '--disallowedTools',
      'mcp__*',
      '--permission-mode',
      'dontAsk',
      '--max-turns',
      '3',
    ])
  })

  it('appends --resume only when a resume id is given', () => {
    const id = '11111111-2222-4333-8444-555555555555'
    expect(buildClaudeArgs({ schema, maxTurns: 3, resumeId: id }).slice(-2)).toEqual(['--resume', id])
    expect(buildClaudeArgs({ schema, maxTurns: 3, resumeId: undefined })).not.toContain('--resume')
  })

  it('never contains an unsafe flag and carries no prompt', () => {
    const args = buildClaudeArgs({ schema, maxTurns: CLAUDE_MAX_TURNS, resumeId: 'x' })
    for (const bad of ['--dangerously-skip-permissions', 'bypassPermissions', '--allowedTools', '--add-dir']) {
      expect(args).not.toContain(bad)
    }
  })

  it('keeps max turns at 3', () => {
    expect(CLAUDE_MAX_TURNS).toBe(3)
  })
})
