/**
 * Names (upper-cased; matching is case-insensitive, as on Windows) a Claude CLI child needs
 * to find its install, config, temp dir, proxy and CA bundle. USER/LOGNAME: on macOS claude
 * looks up its Keychain login by user name; without them it reports "Not logged in".
 */
const ALLOWED = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'USERNAME', 'USER', 'LOGNAME', 'LANG',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS',
])

/** `CLAUDE_CODE_*` carries the host Claude Code session (tokens, sockets, identity); only these pass. */
const CLAUDE_CODE_ALLOWED = new Set(['CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'])

/**
 * Minimal env for a Claude CLI child (ADR-0003): an allowlist instead of inheriting process.env,
 * which holds BRIDGE_TOKEN, VITE_* and test credentials loaded from .env.
 */
export function childEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue
    const name = key.toUpperCase()
    if (name.startsWith('CLAUDE_CODE_') ? CLAUDE_CODE_ALLOWED.has(name) : ALLOWED.has(name) || name.startsWith('CLAUDE_') || name.startsWith('ANTHROPIC_')) {
      out[key] = value
    }
  }
  return out
}
