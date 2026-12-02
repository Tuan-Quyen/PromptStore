import { spawn as nodeSpawn } from 'node:child_process'
import { childEnv } from './childEnv'

export type KillTreeDeps = {
  platform?: NodeJS.Platform
  spawn?: typeof nodeSpawn
  kill?: (pid: number, signal: NodeJS.Signals) => void
}

/**
 * Kills a Claude child and its descendants (ADR-0003 §6). Best effort, never throws:
 * the process may already be gone.
 * - win32: `taskkill /PID <pid> /T /F` (child.kill() leaves grandchildren), `shell: false`.
 * - elsewhere: SIGKILL to the process group (the runner spawns `detached` there), else to the pid.
 */
export function killTree(pid: number, deps: KillTreeDeps = {}): void {
  const { platform = process.platform, spawn = nodeSpawn, kill = process.kill.bind(process) } = deps
  try {
    if (platform === 'win32') {
      const tk = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
        env: childEnv(process.env),
      })
      tk.on('error', () => {})
      tk.unref()
      return
    }
    try {
      kill(-pid, 'SIGKILL')
    } catch {
      kill(pid, 'SIGKILL')
    }
  } catch {
    // already gone, or no permission: nothing more to do
  }
}
