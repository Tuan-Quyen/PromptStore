import { describe, expect, it, vi } from 'vitest'
// Lives under bridge/ so `npm test` (bridge project, node env) runs it and tsc covers scripts/ through this import.
import {
  createAdmin,
  mapCreateResult,
  maskEmail,
  parseAdminEnv,
  type AdminClient,
  type AdminUser,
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
  const ID = '11111111-2222-4333-8444-555555555555'
  type Setup = {
    create?: CreateUserResponse | Error
    users?: AdminUser[]
    listError?: { code?: string; status?: number } | Error
    update?: { error: { code?: string; status?: number } | null } | Error
  }
  function setup({ create = { error: null }, users = [], listError, update = { error: null } }: Setup = {}) {
    const createUser = vi.fn(async () => {
      if (create instanceof Error) throw create
      return create
    })
    const listUsers = vi.fn(async ({ page }: { page: number; perPage: number }) => {
      if (listError instanceof Error) throw listError
      if (listError) return { data: { users: [] as AdminUser[] }, error: listError }
      return { data: { users: page === 1 ? users : [] }, error: null }
    })
    const updateUserById = vi.fn<AdminClient['auth']['admin']['updateUserById']>(async () => {
      if (update instanceof Error) throw update
      return update
    })
    const client: AdminClient = { auth: { admin: { createUser, listUsers, updateUserById } } }
    const makeClient = vi.fn(() => client)
    const logger = { log: vi.fn(), error: vi.fn() }
    return { createUser, listUsers, updateUserById, makeClient, logger }
  }
  const printed = (logger: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }) =>
    JSON.stringify([logger.log.mock.calls, logger.error.mock.calls])
  const exists = { error: { code: 'email_exists', status: 422 } }
  const me = (app_metadata: Record<string, unknown> = { provider: 'email', providers: ['email'] }): AdminUser => ({
    id: ID,
    email: 'Admin@Example.test',
    app_metadata,
  })

  it('creates a confirmed user carrying app_metadata.role admin and exits 0 (UISET-AC8)', async () => {
    const { createUser, listUsers, updateUserById, makeClient, logger } = setup()
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(createUser).toHaveBeenCalledExactlyOnceWith({
      email: 'admin@example.test',
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { role: 'admin' },
    })
    expect(makeClient).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://abc.supabase.co', secretKey: SECRET_KEY }))
    expect(logger.log).toHaveBeenCalledWith('admin created (a***@example.test)')
    expect(listUsers).not.toHaveBeenCalled()
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('existing user: sets the role on it, keeps its other app_metadata keys, never sends a password (UISET-AC8)', async () => {
    const { createUser, updateUserById, makeClient, logger } = setup({ create: exists, users: [me()] })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(createUser).toHaveBeenCalledTimes(1)
    // Merge-vs-replace of updateUserById is not documented in the SDK types: the script sends the merged object itself.
    expect(updateUserById).toHaveBeenCalledExactlyOnceWith(ID, {
      app_metadata: { provider: 'email', providers: ['email'], role: 'admin' },
    })
    expect(JSON.stringify(updateUserById.mock.calls)).not.toContain(PASSWORD)
    expect(Object.keys(updateUserById.mock.calls[0]?.[1] ?? {})).toEqual(['app_metadata'])
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('admin already exists (password unchanged)'))
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('role'))
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('existing user that is already admin: no update, exits 0', async () => {
    const { updateUserById, makeClient, logger } = setup({ create: exists, users: [me({ role: 'admin' })] })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(updateUserById).not.toHaveBeenCalled()
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('already'))
  })

  it('finds the user by email case-insensitively among others, across pages', async () => {
    const other: AdminUser = { id: 'other-id', email: 'other@example.test', app_metadata: {} }
    const { listUsers, updateUserById, makeClient, logger } = setup({ create: exists, users: [other] })
    // Page 1 full of others, the admin on page 2.
    const full = Array.from({ length: 1000 }, (_, i): AdminUser => ({ id: `u${i}`, email: `u${i}@example.test`, app_metadata: {} }))
    listUsers.mockImplementation(async ({ page }) => ({ data: { users: page === 1 ? full : [me({})] }, error: null }))
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(listUsers).toHaveBeenCalledTimes(2)
    expect(updateUserById).toHaveBeenCalledExactlyOnceWith(ID, { app_metadata: { role: 'admin' } })
  })

  it('exits 1 when the existing user cannot be found, naming no value', async () => {
    const { updateUserById, makeClient, logger } = setup({ create: exists, users: [{ id: 'x', email: 'other@example.test', app_metadata: {} }] })
    expect(await createAdmin(valid, makeClient, logger)).toBe(1)
    expect(updateUserById).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('admin:create: user exists but was not found in the user list; set app_metadata.role in the Dashboard')
  })

  it('exits 1 with only the code when the role update or the user list is rejected', async () => {
    const a = setup({ create: exists, users: [me()], update: { error: { code: 'not_admin', status: 403 } } })
    expect(await createAdmin(valid, a.makeClient, a.logger)).toBe(1)
    expect(a.logger.error).toHaveBeenCalledWith('admin:create: Supabase rejected the request (not_admin)')
    const b = setup({ create: exists, listError: { status: 500 } })
    expect(await createAdmin(valid, b.makeClient, b.logger)).toBe(1)
    expect(b.logger.error).toHaveBeenCalledWith('admin:create: Supabase rejected the request (http_500)')
    expect(b.updateUserById).not.toHaveBeenCalled()
  })

  it('a bare 422 promotes the existing user and adds the Dashboard hint (F8)', async () => {
    expect(mapCreateResult({ error: { status: 422 } })).toEqual({ kind: 'exists', bare: true })
    const { updateUserById, makeClient, logger } = setup({ create: { error: { status: 422 } }, users: [me()] })
    expect(await createAdmin(valid, makeClient, logger)).toBe(0)
    expect(updateUserById).toHaveBeenCalledTimes(1)
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('Dashboard > Authentication > Users'))
  })

  it('an explicit email_exists carries no hint', async () => {
    const { makeClient, logger } = setup({ create: exists, users: [me()] })
    await createAdmin(valid, makeClient, logger)
    expect(printed(logger)).not.toContain('Dashboard')
  })

  it('exits 1 without a client or a request when the env is bad, naming only the variables', async () => {
    const { createUser, makeClient, logger } = setup()
    expect(await createAdmin({ ...valid, ADMIN_PASSWORD: 'short', SUPABASE_SECRET_KEY: '' }, makeClient, logger)).toBe(1)
    expect(makeClient).not.toHaveBeenCalled()
    expect(createUser).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('admin:create: missing or invalid in .env: ADMIN_PASSWORD, SUPABASE_SECRET_KEY')
  })

  it('tells to rename SUPABASE_SERVICE_ROLE_KEY when only the old name is set (name only, never the value)', async () => {
    const rest: Record<string, string | undefined> = { ...valid, SUPABASE_SECRET_KEY: undefined }
    const { makeClient, logger } = setup()
    expect(await createAdmin({ ...rest, SUPABASE_SERVICE_ROLE_KEY: SECRET_KEY }, makeClient, logger)).toBe(1)
    expect(makeClient).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('admin:create: SUPABASE_SECRET_KEY missing (rename SUPABASE_SERVICE_ROLE_KEY)')
    expect(printed(logger)).not.toContain(SECRET_KEY)
  })

  it('gives no rename hint when neither name is set', async () => {
    const { makeClient, logger } = setup()
    await createAdmin({ ...valid, SUPABASE_SECRET_KEY: undefined }, makeClient, logger)
    expect(printed(logger)).not.toContain('rename')
  })

  it('exits 1 on a rejected create and reports only the code', async () => {
    const { makeClient, logger } = setup({ create: { error: { code: 'weak_password', status: 422 } } })
    expect(await createAdmin(valid, makeClient, logger)).toBe(1)
    expect(logger.error).toHaveBeenCalledWith('admin:create: Supabase rejected the request (weak_password)')
  })

  it('exits 1 on a thrown network error without echoing its message', async () => {
    const boom = new TypeError(`fetch failed: https://abc.supabase.co ${PASSWORD}`)
    const { makeClient, logger } = setup({ create: boom })
    expect(await createAdmin(valid, makeClient, logger)).toBe(1)
    expect(logger.error).toHaveBeenCalledWith('admin:create: request failed (TypeError)')
  })

  it('exits 1 on a thrown error from the list or the update, name only', async () => {
    const a = setup({ create: exists, listError: new TypeError(`${PASSWORD} ${SECRET_KEY}`) })
    expect(await createAdmin(valid, a.makeClient, a.logger)).toBe(1)
    expect(a.logger.error).toHaveBeenCalledWith('admin:create: request failed (TypeError)')
    const b = setup({ create: exists, users: [me()], update: new TypeError(`${PASSWORD}`) })
    expect(await createAdmin(valid, b.makeClient, b.logger)).toBe(1)
    expect(b.logger.error).toHaveBeenCalledWith('admin:create: request failed (TypeError)')
  })

  it.each<[string, Setup]>([
    ['created', {}],
    ['exists', { create: exists, users: [{ id: ID, email: 'admin@example.test', app_metadata: {} }] }],
    ['rejected', { create: { error: { code: 'weak_password' } } }],
    ['thrown', { create: new Error(`${PASSWORD} ${SECRET_KEY}`) }],
    ['update rejected', { create: exists, users: [{ id: ID, email: 'admin@example.test', app_metadata: {} }], update: { error: { code: 'x' } } }],
  ])('never prints the password, the service key or the full email (%s)', async (_name, config) => {
    const { makeClient, logger } = setup(config)
    await createAdmin(valid, makeClient, logger)
    const out = printed(logger)
    for (const secret of [PASSWORD, SECRET_KEY, 'admin@example.test']) expect(out).not.toContain(secret)
  })

  it('does not print env values for an invalid env either', async () => {
    const { makeClient, logger } = setup()
    await createAdmin({ ...valid, ADMIN_EMAIL: 'not-an-email', ADMIN_PASSWORD: 'short' }, makeClient, logger)
    const out = printed(logger)
    for (const secret of ['not-an-email', 'short', SECRET_KEY]) expect(out).not.toContain(secret)
  })
})
