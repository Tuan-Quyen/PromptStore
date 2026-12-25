# ADR 0012 — Extra plugin folders picked through an OS native dialog spawned by the bridge

Status: superseded by story LMAN / ADR-0015 (2026-12-09; the code was removed, never shipped) · was: accepted (user 2026-12-09 "Duyệt") · Date: 2026-12-09 · Story: LFOLD

> Owner: **team-architect**. File: `.team/adr/ADR-0012-folder-picker-native-dialog.md`. Extends ADR-0003 (the bridge spawns a second, non-Claude program) and ADR-0010 (settings a token holder can change). Detail: `.team/archive/library-folder-picker/system-design/library-folder-picker.md`.

## Context
- User request 2026-12-09: a "Choose folder" button for extra plugin folders, several folders (LFOLD-AC1..AC7).
- A browser never exposes a folder's absolute path (`webkitdirectory` and the File System Access API give names relative to the pick); the scan needs absolute paths (`config.ts` `extraPluginDirs`).
- Only the bridge runs on the admin's machine with access to the OS; it already spawns `claude` under strict rules (ADR-0003).
- LFOLD-AC10: the route returns only the chosen path, never file names, contents or a listing.

## Decision
- `POST /api/settings/pick-folder` (guard chain unchanged, body `{}`) spawns a fixed per-OS dialog (`osascript` / PowerShell `FolderBrowserDialog` / `zenity` then `kdialog`), `shell: false`, constant args, allowlisted env, one at a time, 5-min timeout with `killTree`, and returns `{ path: <resolved absolute> | null }`.
- No GUI or no dialog tool → 503 `picker_unavailable`; the UI shows an error and keeps the list.

## Alternatives
| Option | Why not |
|---|---|
| Guarded directory-listing route + in-app folder browser | Lists folder names under any path to a token holder (breaks AC10); more UI |
| `<input webkitdirectory>` / File System Access API | No absolute path; may read the whole tree |
| npm native dialog package | New runtime dependency with native builds per OS for one button |
| Typed path only | Not what the user asked (S1) |

## Consequences
- Good: no dependency; real absolute paths; nothing about the folder's content leaves the bridge.
- Bad: three OS code paths; only pure parts (`pickCommands`, `parsePickResult`, `pickerEnv`) are unit-tested, the dialogs themselves need a manual check per OS.
- Bad: no picker on a headless machine or a bridge started without a GUI session; the "Add path" field (LFOLD-AC26, user Q3 B) is the fallback.
- Bad: a token holder can make a dialog appear on the admin's screen (one at a time); the same token can already change the folder list.
- `unverified`: macOS dialog comes to the front without an Automation prompt; Windows dialog in front of the browser and non-ASCII paths intact; zenity/kdialog behaviour on a real Linux desktop. The manual check (plan step 7) records the result here.

## Decision log
- 2026-12-09 · Proposed native dialog over a listing route · AC10 forbids listings; no new dependency
- 2026-12-09 · Absolute dialog binaries on macOS (`/usr/bin/osascript`) and Windows (`%SystemRoot%` PowerShell); Linux by PATH (paths vary, PATH already trusted for `claude`) · security F5
