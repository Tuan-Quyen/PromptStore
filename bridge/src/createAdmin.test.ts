import { describe, expect, it, vi } from 'vitest'
// Lives under bridge/ so `npm test` (bridge project, node env) runs it and tsc covers scripts/ through this import.
import {
  createAdmin,
  mapCreateResult,
  maskEmail,
  parseAdminEnv,
  type AdminClient,
  type CreateUserResponse,
} from '../../scripts/adminBootstrap'

const PASSWORD = 'correct-horse-9'
const SECRET_KEY = 'secret-key-value'
const valid = {
  VITE_SUPABASE_URL: 'https://abc.supabase.co',
  ADMIN_EMAIL: 'admin@example.test',
  ADMIN_PASSWORD: PASSWORD,
  SUPABASE_SECRET_KEY: SECRET_KEY,
}

describe('parseAdminEnv', () => {
  it('parses a complete env, trimming everything except the password', () => {
    expect(
      parseAdminEnv({
        ...valid,
        VITE_SUPABASE_URL: ' https://abc.supabase.co ',
        ADMIN_EMAIL: ' admin@example.test ',
        SUPABASE_SECRET_KEY: ` ${SECRET_KEY} `,
        ADMIN_PASSWORD: ' pass word 1 ',
      }),
    ).toEqual({
      ok: true,
      env: { url: 'https://abc.supabase.co', email: 'admin@example.test', password: ' pass word 1 ', secretKey: SECRET_KEY },
    })
  })

  it.each(Object.keys(valid))('names %s when missing or blank', (name) => {
    expect(parseAdminEnv({ ...valid, [name]: undefined })).toEqual({ ok: false, names: [name] })
    expect(parseAdminEnv({ ...valid, [name]: '   ' })).toEqual({ ok: false, names: [name] })
  })

  it('rejects a bad URL, a bad email and a password under 8 characters, by name only', () => {
    const result = parseAdminEnv({ ...valid, VITE_SUPABASE_URL: 'nope', ADMIN_EMAIL: 'admin', ADMIN_PASSWORD: '1234567' })
    expect(result).toEqual({ ok: false, names: ['VITE_SUPABASE_URL', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'] })
    expect(JSON.stringify(result)).not.toContain('1234567')
  })

  it('accepts an 8-character password', () => {
    expect(parseAdminEnv({ ...valid, ADMIN_PASSWORD: '12345678' }).ok).toBe(true)
  })

  it('does not read the old VITE_ADMIN_EMAIL / VITE_ADMIN_PASSWORD names', () => {
    const { ADMIN_EMAIL: _e, ADMIN_PASSWORD: _p, ...rest } = valid
    void _e
    void _p
    expect(parseAdminEnv({ ...rest, VITE_ADMIN_EMAIL: 'admin@example.test', VITE_ADMIN_PASSWORD: PASSWORD })).toEqual({
      ok: false,
      names: ['ADMIN_EMAIL', 'ADMIN_PASSWORD'],
    })
  })
})

describe('maskEmail', () => {
  it('keeps the first character and the domain only', () => {
    expect(maskEmail('admin@example.test')).toBe('a***@example.test')
    expect(maskEmail('nope')).toBe('***')
    expect(maskEmail('@x')).toBe('***')
  })
})

describe('mapCreateResult', () => {
  it('maps success to created', () => {
    expect(mapCreateResult({ error: null })).toEqual({ kind: 'created' })
  })

  it.each<[string, CreateUserResponse]>([
    ['email_exists', { error: { code: 'email_exists', status: 422 } }],
    ['user_already_exists', { error: { code: 'user_already_exists', status: 422 } }],
  ])('maps %s to exists', (_name, response) => {
    expect(mapCreateResult(response)).toEqual({ kind: 'exists' })
  })

  it.each<[CreateUserResponse, string]>([
    [{ error: { code: 'weak_password', status: 422 } }, 'weak_password'],
    [{ error: { status: 401 } }, 'http_401'],
    [{ error: { name: 'AuthRetryableFetchError' } }, 'AuthRetryableFetchError'],
    [{ error: {} }, 'unknown'],
  ])('maps %j to a failure carrying only a code', (response, code) => {
    expect(mapCreateResult(response)).toEqual({ kind: 'failed', code })
  })
})

describe('createAdmin', () => {
  function setup(response: CreateUserResponse | Error) {
    const createUser = vi.fn(async () => {
      if (response instanceof Error) throw response
      return response
    })
    const client: AdminClient = { auth: { admin: { createUser } } }
    const makeClient = vi.fn(() => client)
    const logger = { log: vi.fn(), error: vi.fn() }
    return { createUser, makeClient, logger }
  }
  const printed = (logger: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }) =>
    JSON.stringify([logger.log.mock.calls, logger.error.mock.calls])

  it('creates a confirmed user with the env credentials and exits 0', async () => {
    const { createUser, makeClient, logger } = setup({ error: null })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(createUser).toHaveBeenCalledExactlyOnceWith({ email: 'admin@example.test', password: PASSWORD, email_confirm: true })
    expect(makeClient).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://abc.supabase.co', secretKey: SECRET_KEY }))
    expect(logger.log).toHaveBeenCalledWith('admin created (a***@example.test)')
  })

  it('is idempotent: an existing admin prints "already exists", exits 0 and attempts nothing else', async () => {
    const { createUser, makeClient, logger } = setup({ error: { code: 'email_exists', status: 422 } })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(createUser).toHaveBeenCalledTimes(1)
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('admin already exists'))
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a bare 422 is reported as exists with a Dashboard hint (F8)', async () => {
    expect(mapCreateResult({ error: { status: 422 } })).toEqual({ kind: 'exists', bare: true })
    const { makeClient, logger } = setup({ error: { status: 422 } })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('Dashboard > Authentication > Users'))
  })

  it('an explicit email_exists carries no hint', async () => {
    const { makeClient, logger } = setup({ error: { code: 'email_exists', status: 422 } })
    await createAdmin(valid, makeClient, logger)
    expect(printed(logger)).not.toContain('Dashboard')
  })

  it('exits 1 without a client or a request when the env is bad, naming only the variables', async () => {
    const { createUser, makeClient, logger } = setup({ error: null })
    expect(await createAdmin({ ...valid, ADMIN_PASSWORD: 'short', SUPABASE_SECRET_KEY: '' }, makeClient, logger)).toBe(1)
    expect(makeClient).not.toHaveBeenCalled()
    expect(createUser).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('admin:create: missing or invalid in .env: ADMIN_PASSWORD, SUPABASE_SECRET_KEY')
  })

  it('tells to rename SUPABASE_SERVICE_ROLE_KEY when only the old name is set (name only, never the value)', async () => {
    const rest: Record<string, string | undefined> = { ...valid, SUPABASE_SECRET_KEY: undefined }
    const { makeClient, logger } = setup({ error: null })
    expect(await createAdmin({ ...rest, SUPABASE_SERVICE_ROLE_KEY: SECRET_KEY }, makeClient, logger)).toBe(1)
    expect(makeClient).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('admin:create: SUPABASE_SECRET_KEY missing (rename SUPABASE_SERVICE_ROLE_KEY)')
    expect(printed(logger)).not.toContain(SECRET_KEY)
  })

  it('gives no rename hint when neither name is set', async () => {
    const { makeClient, logger } = setup({ error: null })
    await createAdmin({ ...valid, SUPABASE_SECRET_KEY: undefined }, makeClient, logger)
    expect(printed(logger)).not.toContain('rename')
  })

  it('exits 1 on a rejected request and reports only the code', async () => {
    const { makeClient, logger } = setup({ error: { code: 'weak_password', status: 422 } })
    expect(await createAdmin(valid, makeClient, logger)).toBe(1)
    expect(logger.error).toHaveBeenCalledWith('admin:create: Supabase rejected the request (weak_password)')
  })

  it('exits 1 on a thrown network error without echoing its message', async () => {
    const boom = new TypeError(`fetch failed: https://abc.supabase.co ${PASSWORD}`)
    const { makeClient, logger } = setup(boom)
    expect(await createAdmin(valid, makeClient, logger)).toBe(1)
    expect(logger.error).toHaveBeenCalledWith('admin:create: request failed (TypeError)')
  })

  it.each<[string, CreateUserResponse | Error]>([
    ['created', { error: null }],
    ['exists', { error: { code: 'email_exists' } }],
    ['rejected', { error: { code: 'weak_password' } }],
    ['thrown', new Error(`${PASSWORD} ${SECRET_KEY}`)],
  ])('never prints the password, the service key or the full email (%s)', async (_name, response) => {
    const { makeClient, logger } = setup(response)
    await createAdmin(valid, makeClient, logger)
    const out = printed(logger)
    for (const secret of [PASSWORD, SECRET_KEY, 'admin@example.test']) expect(out).not.toContain(secret)
  })

  it('does not print env values for an invalid env either', async () => {
    const { makeClient, logger } = setup({ error: null })
    await createAdmin({ ...valid, ADMIN_EMAIL: 'not-an-email', ADMIN_PASSWORD: 'short' }, makeClient, logger)
    const out = printed(logger)
    for (const secret of ['not-an-email', 'short', SECRET_KEY]) expect(out).not.toContain(secret)
  })
})
