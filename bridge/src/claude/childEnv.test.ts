import { describe, expect, it } from 'vitest'
import { childEnv } from './childEnv'

describe('childEnv', () => {
  it('drops bridge, frontend, test and Supabase secrets', () => {
    const out = childEnv({
      BRIDGE_TOKEN: 't',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'k',
      LIVE_TEST_USER_A_PASSWORD: 'p',
      SUPABASE_SECRET_KEY: 's',
      ADMIN_EMAIL: 'a@b.c',
      ADMIN_PASSWORD: 'pw',
      VITE_ADMIN_EMAIL_SHA256: 'h',
      SUPABASE_URL: 'u',
      PATH: '/bin',
    })
    expect(out).toEqual({ PATH: '/bin' })
  })

  it('keeps the allowlisted names and CLAUDE_*/ANTHROPIC_* prefixes', () => {
    const src = {
      PATH: '/bin',
      Path: 'C:\\bin',
      SystemRoot: 'C:\\Windows',
      USERPROFILE: 'C:\\Users\\a',
      HTTPS_PROXY: 'http://p',
      no_proxy: 'x',
      CLAUDE_CONFIG_DIR: 'C:\\cfg',
      ANTHROPIC_API_KEY: 'sk-test',
    }
    expect(childEnv(src)).toEqual(src)
  })

  it('drops undefined values and unlisted names (prefix lookalikes included)', () => {
    const out = childEnv({ PATH: undefined, HOME: '/h', XCLAUDE_X: '1', NODE_OPTIONS: '--x' })
    expect(out).toEqual({ HOME: '/h' })
  })

  it('does not mutate the source', () => {
    const src = { BRIDGE_TOKEN: 't', PATH: '/bin' }
    childEnv(src)
    expect(src).toEqual({ BRIDGE_TOKEN: 't', PATH: '/bin' })
  })

  it('drops host Claude Code session vars but keeps the CLAUDE_CODE_ allowlist', () => {
    const out = childEnv({
      CLAUDE_CODE_MESSAGING_TOKEN: 'tok',
      CLAUDE_CODE_MESSAGING_SOCKET: 'sock',
      CLAUDE_CODE_SESSION_ID: 'sid',
      CLAUDE_CODE_USER_EMAIL: 'a@b.c',
      CLAUDE_CODE_ACCOUNT_UUID: 'uuid',
      CLAUDE_CODE_CHILD_SESSION: '1',
      CLAUDE_CODE_GIT_BASH_PATH: 'C:/Git/bash.exe',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_CODE_USE_VERTEX: '1',
      CLAUDE_CONFIG_DIR: 'C:/cfg',
    })
    expect(out).toEqual({
      CLAUDE_CODE_GIT_BASH_PATH: 'C:/Git/bash.exe',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDE_CODE_USE_VERTEX: '1',
      CLAUDE_CONFIG_DIR: 'C:/cfg',
    })
  })

  it('matches names case-insensitively for the allow and drop lists', () => {
    const out = childEnv({ Claude_Code_Entrypoint: 'x', bridge_token: 'y', Temp: 'C:/tmp', path: '/bin', claude_code_session_id: 's' })
    expect(out).toEqual({ Temp: 'C:/tmp', path: '/bin' })
  })

  it('keeps USER and LOGNAME so claude finds its macOS login', () => {
    expect(childEnv({ USER: 'u', LOGNAME: 'u', logname: 'l', SHELL: '/bin/zsh' })).toEqual({ USER: 'u', LOGNAME: 'u', logname: 'l' })
  })

  it('keeps NODE_EXTRA_CA_CERTS', () => {
    expect(childEnv({ NODE_EXTRA_CA_CERTS: 'C:/ca.pem' })).toEqual({ NODE_EXTRA_CA_CERTS: 'C:/ca.pem' })
  })
})
