/** `--max-turns` for every generator call (spike: 1 already succeeds, 3 leaves margin). */
export const CLAUDE_MAX_TURNS = 3

export type ClaudeArgsInput = {
  /** JSON Schema object for `--json-schema` (see shared/generator/jsonSchema.ts). */
  schema: Record<string, unknown>
  maxTurns: number
  resumeId?: string | undefined
}

/**
 * The only source of Claude CLI args (ADR-0003 §3-4). Locked down: no built-in tools, no MCP,
 * `dontAsk` permissions. Never add `--dangerously-skip-permissions`, `bypassPermissions`,
 * `--allowedTools` or `--add-dir`. The prompt goes on stdin, never as an arg.
 */
export function buildClaudeArgs({ schema, maxTurns, resumeId }: ClaudeArgsInput): string[] {
  return [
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
    String(maxTurns),
    ...(resumeId ? ['--resume', resumeId] : []),
  ]
}
