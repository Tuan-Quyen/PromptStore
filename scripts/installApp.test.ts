// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appleString, desktopExecArg, installApp, type InstallOptions, type Run } from './installApp'

const root = path.resolve(import.meta.dirname, '..')
const icon = (name: string) => path.join(root, 'assets', 'icons', name)
const node = '/opt/n o"de/bin/node'
const envPath = '/opt/n o"de/bin:/usr/bin:/home/é $x/bin'

let home: string
let project: string
let calls: { command: string; args: string[]; env: Record<string, string> | undefined }[]

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'install home é '))
  // A copy of what the installer reads, under a path with a space, both quotes and non-ASCII.
  project = path.join(home, `Dự án "x" it's`)
  mkdirSync(path.join(project, 'assets', 'icons'), { recursive: true })
  mkdirSync(path.join(project, 'scripts', 'launcher'), { recursive: true })
  for (const name of ['icon.icns', 'icon.ico', 'icon-512.png']) {
    writeFileSync(path.join(project, 'assets', 'icons', name), readFileSync(icon(name)))
  }
  const script = 'scripts/launcher/PromptStore.applescript'
  writeFileSync(path.join(project, script), readFileSync(path.join(root, script)))
  calls = []
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** Records every command; `osacompile` leaves behind the parts of an applet that matter. */
const fakeRun: Run = (command, args, env) => {
  calls.push({ command, args, env })
  if (command !== 'osacompile') return
  const resources = path.join(args[args.indexOf('-o') + 1]!, 'Contents', 'Resources')
  mkdirSync(resources, { recursive: true })
  writeFileSync(path.join(resources, 'applet.icns'), 'default icon')
  writeFileSync(path.join(resources, 'Assets.car'), 'default icon')
}

const options = (platform: NodeJS.Platform): InstallOptions => ({
  platform,
  home,
  root: project,
  nodePath: node,
  envPath,
  run: fakeRun,
})

/** Reverses the Desktop Entry quoting: first the string-value escapes, then the Exec argument quoting. */
function parseExec(value: string): string[] {
  const text = value.replace(/\\\\/g, '\\')
  return [...text.matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g)].map((m) =>
    (m[2] ?? m[1]!.replace(/\\(.)/g, '$1')).replace(/%%/g, '%'),
  )
}

describe('npm run app:install', () => {
  it('creates the shortcuts of each OS with the project icon', () => {
    installApp(options('darwin'))
    const app = path.join(home, 'Applications', 'Prompt Store.app')
    const resources = path.join(app, 'Contents', 'Resources')
    expect(readFileSync(path.join(resources, 'applet.icns'))).toEqual(readFileSync(icon('icon.icns')))
    expect(existsSync(path.join(resources, 'Assets.car'))).toBe(false)
    expect(calls.find((c) => c.command === 'osacompile')!.args).toContain('-s')
    expect(calls.at(-1)!.command).toBe('codesign')

    installApp(options('linux'))
    const desktop = readFileSync(path.join(home, '.local', 'share', 'applications', 'prompt-store.desktop'), 'utf8')
    expect(desktop).toContain(`Icon=${path.join(project, 'assets', 'icons', 'icon-512.png')}\n`)
    expect(desktop).toContain('Actions=Stop;')
    expect(desktop).toContain('[Desktop Action Stop]\nName=Stop\n')

    calls = []
    installApp(options('win32'))
    const { command, args, env } = calls[0]!
    expect(command).toBe('powershell.exe')
    const source = Buffer.from(args.at(-1)!, 'base64').toString('utf16le')
    for (const name of ['Prompt Store.lnk', 'Stop Prompt Store.lnk', "'Desktop'", "'Programs'"]) {
      expect(source).toContain(name)
    }
    expect(source).not.toContain(project)
    expect(env).toMatchObject({
      PS_NODE: node,
      PS_DIR: project,
      PS_ICON: path.join(project, 'assets', 'icons', 'icon.ico'),
    })
    expect(env!.PS_START).toMatch(/--import "file:.*loader\.mjs" ".*launcher\.ts" start --detach$/)
    expect(env!.PS_STOP).toMatch(/launcher\.ts" stop$/)
    const saved = JSON.parse(readFileSync(path.join(project, '.data', 'launcher-env.json'), 'utf8')) as object
    expect(saved).toEqual({ path: envPath })
  })

  it('writes a .desktop Exec line that keeps node, PATH and the project path intact', () => {
    installApp(options('linux'))
    const desktop = readFileSync(path.join(home, '.local', 'share', 'applications', 'prompt-store.desktop'), 'utf8')
    const [run, halt] = [...desktop.matchAll(/^Exec=(.*)$/gm)].map((m) => parseExec(m[1]!))
    expect(run!.slice(0, 4)).toEqual(['/usr/bin/env', `PATH=${envPath}`, node, '--import'])
    expect(run!.slice(-2)).toEqual([path.join(project, 'scripts', 'launcher.ts'), 'start'])
    expect(halt!.at(-1)).toBe('stop')
  })

  it('replaces the old shortcut when run again, leaving nothing else behind', () => {
    installApp(options('darwin'))
    const stale = path.join(home, 'Applications', 'Prompt Store.app', 'Contents', 'stale')
    writeFileSync(stale, '')
    installApp(options('darwin'))
    expect(existsSync(stale)).toBe(false)
    expect(readdirSync(path.join(home, 'Applications'))).toEqual(['Prompt Store.app'])
  })

  it('refuses an OS it does not know', () => {
    expect(() => installApp(options('freebsd'))).toThrow('macOS, Windows and Linux')
  })

  it('escapes for AppleScript and .desktop', () => {
    expect(appleString('a "b" \\c')).toBe('"a \\"b\\" \\\\c"')
    expect(desktopExecArg('a "b" $c `d` 5% \\e')).toBe('"a \\\\"b\\\\" \\\\$c \\\\`d\\\\` 5%% \\\\\\\\e"')
  })

  it.runIf(process.platform === 'darwin')('compiles the applet and keeps non-ASCII paths readable', () => {
    installApp({
      ...options('darwin'),
      run: (command, args) => void execFileSync(command, args, { stdio: 'pipe' }),
    })
    const app = path.join(home, 'Applications', 'Prompt Store.app')
    const main = path.join(app, 'Contents', 'Resources', 'Scripts', 'main.scpt')
    const source = execFileSync('osadecompile', [main], { encoding: 'utf8' })
    expect(source).toContain(appleString(project))
    expect(source).toContain('on reopen')
    expect(statSync(path.join(app, 'Contents', 'Resources', 'applet.icns')).size).toBe(statSync(icon('icon.icns')).size)
    execFileSync('codesign', ['--verify', app])
  })
})

/*
 * Compiling does not catch a reserved word used as a variable (`set launch to`): only running the handlers does.
 * The dialogs become errors, so a broken run can never leave a message box on the screen.
 */
describe.runIf(process.platform === 'darwin')('the filled-in applet', { timeout: 40_000 }, () => {
  it('runs: open and reopen start the launcher, Quit stops it', async () => {
    const script = path.join(project, 'scripts', 'launcher', 'PromptStore.applescript')
    writeFileSync(script, readFileSync(script, 'utf8').replace(/display alert "Prompt Store" message (".*") as critical/g, 'error $1'))
    const calls = path.join(project, 'calls.txt')
    writeFileSync(
      path.join(project, 'scripts', 'launcher.ts'),
      `require('node:fs').appendFileSync('calls.txt', process.argv[2] + '\\n')`,
    )
    symlinkSync(path.join(root, 'node_modules'), path.join(project, 'node_modules'))
    installApp({
      ...options('darwin'),
      nodePath: process.execPath,
      envPath: process.env.PATH!,
      run: (command, args) => void execFileSync(command, args, { stdio: 'pipe' }),
    })
    const main = path.join(home, 'Applications', 'Prompt Store.app', 'Contents', 'Resources', 'Scripts', 'main.scpt')
    // -1708: the handler's closing `continue quit` has no applet to go to when the script is loaded by osascript.
    const send = (handler: string) => {
      const lines = [
        'on run argv',
        'set theApp to load script POSIX file (item 1 of argv)',
        'try',
        `tell theApp to ${handler}`,
        'on error number -1708',
        'end try',
        'end run',
      ]
      execFileSync('osascript', [...lines.flatMap((line) => ['-e', line]), main], { stdio: 'pipe', timeout: 15_000 })
    }
    const recorded = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [])

    send('run')
    await expect.poll(recorded, { timeout: 10_000 }).toEqual(['start'])
    send('reopen')
    await expect.poll(recorded, { timeout: 10_000 }).toEqual(['start', 'start'])
    send('quit')
    expect(recorded()).toEqual(['start', 'start', 'stop'])
  })
})

describe('icon files', () => {
  it('ico holds sizes up to 256', () => {
    const ico = readFileSync(icon('icon.ico'))
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + i * 16) || 256)
    expect(sizes).toEqual(expect.arrayContaining([16, 32, 48, 256]))
  })
})
