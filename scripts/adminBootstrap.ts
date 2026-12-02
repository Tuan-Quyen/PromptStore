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

export type AdminClient = {
  auth: {
    admin: {
      createUser(attributes: { email: string; password: string; email_confirm: boolean }): Promise<CreateUserResponse>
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
  return { kind: 'failed', code: error.code ?? (error.status ? `http_${error.status}` : (error.name ?? 'unknown')) }
}

export type Logger = { log(message: string): void; error(message: string): void }

/**
 * Creates the admin if absent. Returns the process exit code: 0 for created or already existing (the existing
 * user's password is never touched), 1 for a bad env or a failed request. Messages carry no secrets.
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
  let outcome: Outcome
  try {
    const client = makeClient(env)
    outcome = mapCreateResult(
      await client.auth.admin.createUser({ email: env.email, password: env.password, email_confirm: true }),
    )
  } catch (err) {
    // Only the error type: the message can carry the URL or the request body.
    logger.error(`admin:create: request failed (${err instanceof Error ? err.name : 'unknown'})`)
    return 1
  }
  if (outcome.kind === 'created') {
    logger.log(`admin created (${maskEmail(env.email)})`)
    return 0
  }
  if (outcome.kind === 'exists') {
    logger.log('admin already exists (password unchanged)')
    if (outcome.bare) {
      logger.log('Supabase answered 422 without an error code; if sign-in fails, check Dashboard > Authentication > Users.')
    }
    return 0
  }
  logger.error(`admin:create: Supabase rejected the request (${outcome.code})`)
  return 1
}
