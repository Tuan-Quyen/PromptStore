/*
 * Creates the "Prompt Store" icon for this computer; it runs scripts/launcher.ts.
 *
 *   npm run app:install
 *
 * macOS: ~/Applications/Prompt Store.app. Windows: Desktop and Start Menu shortcuts. Linux: an app menu entry.
 * The shortcuts hold this node binary, this PATH and this project folder: run it again after any of them changes.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { TSX_LOADER } from './launcher'

export type Run = (command: string, args: string[], env?: Record<string, string>) => void

export type InstallOptions = {
  platform: NodeJS.Platform
  home: string
  root: string
  nodePath: string
  envPath: string
  run: Run
}

const NAME = 'Prompt Store'

/** An AppleScript string literal. */
export const appleString = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`

/** One quoted argument of a .desktop `Exec` line: Exec quoting, then the escaping of any string value, then `%`. */
export const desktopExecArg = (value: string) =>
  `"${value.replace(/["`$\\]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%')}"`

/** `node <these> start|stop` */
function launcherArgs(root: string): string[] {
  return ['--import', pathToFileURL(path.join(root, TSX_LOADER)).href, path.join(root, 'scripts', 'launcher.ts')]
}

const icon = (root: string, name: string) => path.join(root, 'assets', 'icons', name)

function installMac({ home, root, nodePath, envPath, run }: InstallOptions): string[] {
  const folder = path.join(home, 'Applications')
  const target = path.join(folder, `${NAME}.app`)
  mkdirSync(folder, { recursive: true })
  const staging = mkdtempSync(path.join(folder, '.prompt-store-'))
  try {
    const app = path.join(staging, `${NAME}.app`)
    const [, loader, launcher] = launcherArgs(root)
    const values: Record<string, string> = { ROOT: root, NODE: nodePath, PATH: envPath, LOADER: loader!, LAUNCHER: launcher! }
    const script = readFileSync(path.join(root, 'scripts', 'launcher', 'PromptStore.applescript'), 'utf8')
    const source = path.join(staging, 'PromptStore.applescript')
    // UTF-16 with a byte order mark: osacompile reads anything else as Mac Roman and mangles non-ASCII paths.
    const filled = script.replace(/__(ROOT|NODE|PATH|LOADER|LAUNCHER)__/g, (_, key: string) => appleString(values[key]!))
    writeFileSync(source, `\ufeff${filled}`, 'utf16le')
    run('osacompile', ['-s', '-o', app, source])

    const resources = path.join(app, 'Contents', 'Resources')
    copyFileSync(icon(root, 'icon.icns'), path.join(resources, 'applet.icns'))
    // The default asset catalog and its Info.plist key win over applet.icns.
    rmSync(path.join(resources, 'Assets.car'), { force: true })
    const plist = path.join(app, 'Contents', 'Info.plist')
    try {
      run('plutil', ['-remove', 'CFBundleIconName', plist])
    } catch {
      // Older macOS does not write the key.
    }
    run('plutil', ['-replace', 'CFBundleIdentifier', '-string', 'local.prompt-store.launcher', plist])
    // The changes above break the signature osacompile made.
    run('codesign', ['--force', '--sign', '-', app])

    rmSync(target, { recursive: true, force: true })
    renameSync(app, target)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return [target]
}

function installLinux({ home, root, nodePath, envPath }: InstallOptions): string[] {
  const folder = path.join(home, '.local', 'share', 'applications')
  const file = path.join(folder, 'prompt-store.desktop')
  const exec = (verb: string) =>
    ['/usr/bin/env', `PATH=${envPath}`, nodePath, ...launcherArgs(root), verb].map(desktopExecArg).join(' ')
  const text = (value: string) => value.replace(/\\/g, '\\\\')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    file,
    [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${NAME}`,
      `Exec=${exec('start')}`,
      `Icon=${text(icon(root, 'icon-512.png'))}`,
      'Terminal=false',
      'Categories=Utility;',
      'Actions=Stop;',
      '',
      '[Desktop Action Stop]',
      'Name=Stop',
      `Exec=${exec('stop')}`,
      '',
    ].join('\n'),
  )
  chmodSync(file, 0o755)
  return [file]
}

/*
 * IShellLinkW, not WScript.Shell: the latter turns characters outside the ANSI code page into "?".
 * The interface members are in vtable order; only the setters are called. Every value arrives in a variable.
 */
const SHORTCUT_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
[ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLinkObject {}
[ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellLinkW {
  void GetPath(IntPtr file, int max, IntPtr data, int flags);
  void GetIDList(out IntPtr list);
  void SetIDList(IntPtr list);
  void GetDescription(IntPtr name, int max);
  void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
  void GetWorkingDirectory(IntPtr dir, int max);
  void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
  void GetArguments(IntPtr args, int max);
  void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
  void GetHotkey(out short key);
  void SetHotkey(short key);
  void GetShowCmd(out int show);
  void SetShowCmd(int show);
  void GetIconLocation(IntPtr path, int max, out int index);
  void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
  void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, int reserved);
  void Resolve(IntPtr window, int flags);
  void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
}
public static class Shortcut {
  public static void Save(string file, string target, string args, string dir, string icon) {
    var link = (IShellLinkW)new ShellLinkObject();
    link.SetPath(target);
    link.SetArguments(args);
    link.SetWorkingDirectory(dir);
    link.SetIconLocation(icon, 0);
    link.SetShowCmd(7); // minimised, without focus
    ((IPersistFile)link).Save(file, true);
  }
}
'@
function New-Link($folder, $name, $arguments) {
  $path = Join-Path ([Environment]::GetFolderPath($folder)) $name
  [Shortcut]::Save($path, $env:PS_NODE, $arguments, $env:PS_DIR, $env:PS_ICON)
  Write-Output $path
}
New-Link 'Desktop' 'Prompt Store.lnk' $env:PS_START
New-Link 'Programs' 'Prompt Store.lnk' $env:PS_START
New-Link 'Programs' 'Stop Prompt Store.lnk' $env:PS_STOP
`

function installWindows({ root, nodePath, envPath, run }: InstallOptions): string[] {
  // A .lnk cannot set variables, so the launcher reads PATH from this git-ignored file.
  mkdirSync(path.join(root, '.data'), { recursive: true })
  writeFileSync(path.join(root, '.data', 'launcher-env.json'), JSON.stringify({ path: envPath }))
  // Windows paths cannot contain a double quote, and these three never end in a backslash.
  const [flag, loader, launcher] = launcherArgs(root)
  const args = `${flag} "${loader}" "${launcher}"`
  const encoded = Buffer.from(SHORTCUT_SCRIPT, 'utf16le').toString('base64')
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    PS_NODE: nodePath,
    PS_DIR: root,
    PS_ICON: icon(root, 'icon.ico'),
    PS_START: `${args} start --detach`,
    PS_STOP: `${args} stop`,
  })
  return ['Desktop: Prompt Store', 'Start Menu: Prompt Store, Stop Prompt Store']
}

/** Returns what was created. */
export function installApp(options: InstallOptions): string[] {
  if (options.platform === 'darwin') return installMac(options)
  if (options.platform === 'win32') return installWindows(options)
  if (options.platform === 'linux') return installLinux(options)
  throw new Error(`app:install supports macOS, Windows and Linux, not ${options.platform}`)
}

function main(): void {
  const created = installApp({
    platform: process.platform,
    home: homedir(),
    root: path.resolve(import.meta.dirname, '..'),
    nodePath: process.execPath,
    envPath: process.env.PATH ?? '',
    run: (command, args, env) =>
      void execFileSync(command, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] }),
  })
  console.log(`Created:\n${created.map((item) => `  ${item}`).join('\n')}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (err) {
    console.error(`app:install: ${(err as Error).message}`)
    process.exit(1)
  }
}
