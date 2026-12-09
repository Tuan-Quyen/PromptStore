import { z } from 'zod'

/**
 * Pure parts of `npm run admin:create` (scripts/createAdmin.ts): env parsing and result mapping.
 * Nothing here reads the real env or touches the network; nothing prints a value, only variable NAMES.
 */

const adminEnvSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  ADMIN_EMAIL: z.email(),
  // Not trimmed on purpose: the password is used exactly as written in .env.
  ADMIN_PASSWORD: z.string().min(8),
  SUPABASE_SECRET_KEY: z.string().min(1),
})

export type AdminEnv = { url: string; email: string; password: string; secretKey: string }

export type AdminEnvResult = { ok: true; env: AdminEnv } | { ok: false; names: string[] }

/** Validates the variables the script needs. On failure returns only the variable names (never values). */
export function parseAdminEnv(source: Record<string, string | undefined>): AdminEnvResult {
  const trimmed = (name: string) => source[name]?.trim() ?? ''
  const parsed = adminEnvSchema.safeParse({
    VITE_SUPABASE_URL: trimmed('VITE_SUPABASE_URL'),
    ADMIN_EMAIL: trimmed('ADMIN_EMAIL'),
    ADMIN_PASSWORD: source.ADMIN_PASSWORD ?? '',
    SUPABASE_SECRET_KEY: trimmed('SUPABASE_SECRET_KEY'),
  })
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
    return { ok: false, names }
  }
  const v = parsed.data
  return {
    ok: true,
    env: { url: v.VITE_SUPABASE_URL, email: v.ADMIN_EMAIL, password: v.ADMIN_PASSWORD, secretKey: v.SUPABASE_SECRET_KEY },
  }
}

/** `admin@example.com` -> `a***@example.com`. For confirmation output only; the full email is never printed. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at < 1) return '***'
  return `${email[0]}***${email.slice(at)}`
}

/** The slice of the Supabase Auth error the script reads. */
export type CreateUserError = { code?: string; status?: number; name?: string }

export type CreateUserResponse = { error: CreateUserError | null }

/** The slice of an Auth user the script reads. */
export type AdminUser = { id: string; email?: string; app_metadata?: Record<string, unknown> }

export type AdminClient = {
  auth: {
    admin: {
      createUser(attributes: {
        email: string
        password: string
        email_confirm: boolean
        app_metadata: Record<string, unknown>
      }): Promise<CreateUserResponse>
      listUsers(params: { page: number; perPage: number }): Promise<{
        data: { users: AdminUser[] } | null
        error: CreateUserError | null
      }>
      /** Never given a password: an existing admin keeps it. */
      updateUserById(id: string, attributes: { app_metadata: Record<string, unknown> }): Promise<CreateUserResponse>
    }
  }
}

export type Outcome =
  | { kind: 'created' }
  | { kind: 'exists'; bare?: true }
  | { kind: 'failed'; code: string }

const EXISTS_CODES = new Set(['email_exists', 'user_already_exists'])

/**
 * Maps the Admin API response. "Exists" is `email_exists`, or a bare 422 with no code (older servers);
 * a 422 with another code (e.g. `weak_password`) is a real failure, not "exists".
 */
export function mapCreateResult(response: CreateUserResponse): Outcome {
  const { error } = response
  if (!error) return { kind: 'created' }
  if (error.code && EXISTS_CODES.has(error.code)) return { kind: 'exists' }
  // Bare 422: older servers, but also anything else answering 422 without a code, so the caller adds a hint.
  if (error.status === 422 && !error.code) return { kind: 'exists', bare: true }
  return { kind: 'failed', code: errorCode(error) }
}

function errorCode(error: CreateUserError): string {
  return error.code ?? (error.status ? `http_${error.status}` : (error.name ?? 'unknown'))
}

const ADMIN_ROLE = 'admin'
const PAGE_SIZE = 1000
const MAX_PAGES = 50

type FindResult = { kind: 'found'; user: AdminUser } | { kind: 'missing' } | { kind: 'failed'; code: string }

/** The Admin API has no lookup by email: walk the user list (case-insensitive match). */
async function findUserByEmail(client: AdminClient, email: string): Promise<FindResult> {
  const wanted = email.toLowerCase()
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: PAGE_SIZE })
    if (error || !data) return { kind: 'failed', code: error ? errorCode(error) : 'unknown' }
    const user = data.users.find((u) => u.email?.toLowerCase() === wanted)
    if (user) return { kind: 'found', user }
    if (data.users.length < PAGE_SIZE) break
  }
  return { kind: 'missing' }
}

export type Logger = { log(message: string): void; error(message: string): void }

/**
 * Creates the admin with `app_metadata.role = 'admin'` (the browser's admin gate), or, when the user already
 * exists, sets that role on it. Returns the process exit code: 0 for created or promoted, 1 for a bad env or a
 * failed request. The existing user's password is never touched; its other `app_metadata` keys are kept by
 * sending the merged object (whether `updateUserById` merges or replaces is not documented). Messages carry no secrets.
 */
export async function createAdmin(
  source: Record<string, string | undefined>,
  makeClient: (env: AdminEnv) => AdminClient,
  logger: Logger,
): Promise<number> {
  const parsed = parseAdminEnv(source)
  if (!parsed.ok) {
    logger.error(`admin:create: missing or invalid in .env: ${parsed.names.join(', ')}`)
    // Migration hint (names only): the secret key used to be called SUPABASE_SERVICE_ROLE_KEY.
    if (parsed.names.includes('SUPABASE_SECRET_KEY') && source.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      logger.error('admin:create: SUPABASE_SECRET_KEY missing (rename SUPABASE_SERVICE_ROLE_KEY)')
    }
    return 1
  }
  const { env } = parsed
  try {
    const client = makeClient(env)
    const outcome = mapCreateResult(
      await client.auth.admin.createUser({
        email: env.email,
        password: env.password,
        email_confirm: true,
        app_metadata: { role: ADMIN_ROLE },
      }),
    )
    if (outcome.kind === 'created') {
      logger.log(`admin created (${maskEmail(env.email)})`)
      return 0
    }
    if (outcome.kind === 'failed') {
      logger.error(`admin:create: Supabase rejected the request (${outcome.code})`)
      return 1
    }
    logger.log('admin already exists (password unchanged)')
    if (outcome.bare) {
      logger.log('Supabase answered 422 without an error code; if sign-in fails, check Dashboard > Authentication > Users.')
    }
    return await promote(client, env.email, logger)
  } catch (err) {
    // Only the error type: the message can carry the URL or the request body.
    logger.error(`admin:create: request failed (${err instanceof Error ? err.name : 'unknown'})`)
    return 1
  }
}

async function promote(client: AdminClient, email: string, logger: Logger): Promise<number> {
  const found = await findUserByEmail(client, email)
  if (found.kind === 'failed') {
    logger.error(`admin:create: Supabase rejected the request (${found.code})`)
    return 1
  }
  if (found.kind === 'missing') {
    logger.error('admin:create: user exists but was not found in the user list; set app_metadata.role in the Dashboard')
    return 1
  }
  const current = found.user.app_metadata ?? {}
  if (current.role === ADMIN_ROLE) {
    logger.log('admin role already set')
    return 0
  }
  const { error } = await client.auth.admin.updateUserById(found.user.id, { app_metadata: { ...current, role: ADMIN_ROLE } })
  if (error) {
    logger.error(`admin:create: Supabase rejected the request (${errorCode(error)})`)
    return 1
  }
  logger.log('admin role set')
  return 0
}
