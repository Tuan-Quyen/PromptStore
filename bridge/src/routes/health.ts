import { Hono } from 'hono'
import type { ClaudeHealth } from '../claude/health'

export function healthRoute(checkClaude: () => Promise<ClaudeHealth>) {
  return new Hono().get('/health', async (c) => c.json({ bridge: 'ok' as const, claude: await checkClaude() }))
}
