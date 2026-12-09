# library-folder-picker — requirements

Status: superseded by story LMAN / ADR-0015 (2026-12-09; the code was removed, never shipped) · was: accepted (Q1–Q7 answered by the user 2026-12-09)

> **Budget:** ≤ 150 lines per story. ACs with concrete values; answered questions become ACs or facts and leave **Open questions**. Change → rewrite the section.
> Story LFOLD. Basis: C confirmed by user · E evidenced (file:line) · A assumption.

## Goal
The admin points Library Sync at several extra plugin folders by choosing them with a button (no typed paths needed), and sees each plugin in use once: no marketplace twins, no disabled plugins, no stale copies.
User request, 2026-12-09: "extra plugin library là có nút chọn folder, và có thể chọn multiple folder để fetch. xử lý trùng library."

## Out of scope
- Hosted (Vercel) build: no bridge, no Library Sync (ADR-0009). Port, token, allowed origin in the UI; `.env.example`.
- How the picker works (route, native dialog): the architect decides; ACs state what the user sees.
- Standalone skills and MCP servers in extra folders: extra folders stay plugin folders (direct children holding `.claude-plugin/plugin.json`).
- Applying the migration of LFOLD-AC25: the user does it by hand; the team never runs `supabase db push`.

## User stories
- S1 — As the admin, I want a "Choose folder" button in Settings > Bridge so that I add an extra plugin folder without typing its path.
- S2 — As the admin, I want to add several folders and remove any so that one Sync reads all of them.
- S3 — As the admin, I want the Library to list only plugins in use (installed and enabled for my user scope or a project) once each, whatever the marketplace, so that it has no twins.
- S4 — As the admin, I want a folder listed twice, or inside another, to cause no duplicate and no error.
- S5 — As the admin, I want a stale twin row removed by Sync so that I do not delete it by hand.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LFOLD-AC1 | S1 | Bridge connected, Settings > Bridge open, 0 extra folders | Click "Choose folder" and pick `/Users/me/team-plugins` | One row shows the full path with a Remove control; nothing saved yet; Save shows "Bridge settings saved" and reopening still lists the row |
| LFOLD-AC2 | S2 | 1 folder listed | Choose `/Users/me/other-plugins` | 2 rows, in the order added; Save stores both in that order (`extraPluginDirs`, `.data/bridge.json`) |
| LFOLD-AC3 | S2 | 2 folders listed | Remove the first, Save | One row left; the bridge returns and stores only the second |
| LFOLD-AC4 | S1 | Folder dialog open | Cancel it | List unchanged; no error |
| LFOLD-AC5 | S4 | `/Users/me/team-plugins` listed | Pick it again, or `/Users/me/team-plugins/` | Not added twice; message "Already in the list". Also when the dialog was opened earlier and the same folder was added by "Add path" while it was open (F1) |
| LFOLD-AC6 | S2 | 20 folders listed | Look at the button | "Choose folder" disabled with "Up to 20 folders"; after one Remove it is enabled. A pick that returns after "Add path" filled the list to 20 is refused with "Up to 20 folders", never a 21st row (F1) |
| LFOLD-AC7 | S1 | Any pick | Pick returns | The row holds an absolute folder only (POSIX `/…` or Windows `C:\…`), exactly as chosen (non-ASCII names intact); never a relative or empty value |
| LFOLD-AC8 | S2 | Saved folders `/a/p1` (plugin `x`) and `/a/p2` (plugin `y`) | Sync | Library lists `x` and `y`, each with its folder as origin |
| LFOLD-AC9 | S2 | `/a/p2` was synced, then removed from the list and saved | Sync | `y` and its commands stay, marked "Not found on last sync" (BR-12a); not deleted (nothing supersedes them) |
| LFOLD-AC10 | S1 | A call to the pick route with no token, then with Host `evil.com` | Call it | 401 `unauthorized`, then 403 `forbidden_host` (LIB-AC9); on success only the chosen absolute folder path, never names, contents or a listing |
| LFOLD-AC11 | S1 | The folder dialog cannot open | Click "Choose folder" | Message "Couldn't open the folder dialog"; list unchanged; the typed path of AC26 still works. Same when the dialog's answer is more than one non-empty line, e.g. a folder name holding a newline (F6): never a cut path |
| LFOLD-AC12 | S4 | `bridge.json` or a PUT body holds `/a/p1` twice, or `/a/p1` and `/a/p1/` | Save or Sync | The bridge stores and returns it once; Sync reads it once (one skip line if missing, not two). A Windows-style (`C:\x`) or UNC path on a non-Windows bridge is kept as typed, trailing separator trimmed, never joined to the bridge's working folder (F2) |
| LFOLD-AC13 | S4 | `/a` and `/a/p1` both listed; `/a/p1` holds plugin `x` | Sync | `x` listed once; no error |
| LFOLD-AC14 | S3 | Plugin `x` in extra folders 1 and 2, both v1.2.0, no `lastUpdated` | Sync | One `x`, origin folder 1 (earlier in the list wins a tie, A1) |
| LFOLD-AC15 | S3 | Folder 1 has `x` v1.2.0, folder 2 has v1.3.0 | Sync | One `x`, v1.3.0, origin folder 2, whatever the order |
| LFOLD-AC16 | S3 | `technical-team@technical-team` installed and `enabledPlugins` true in `~/.claude/settings.json`; synced `technical-team` (marketplaceName "technical-teams") with `enabledPlugins["technical-team@technical-teams"]` true; a copy in an extra folder | Sync | ONE `technical-team` row, newest copy by LIB-E19; marketplace is not part of what makes two plugins the same (today 3 rows) |
| LFOLD-AC17 | S3 | `a@mk1` v1.0.0 enabled; `a@mk2` v2.0.0 installed, not enabled anywhere | Sync | One `a`, from the `mk1` copy: only copies in use compete, a disabled newer copy never hides or replaces an enabled one (today: pick first, filter after, scan.ts:970-972) |
| LFOLD-AC18 | S3 | `a@mk1` v1.0.0 and `a@mk2` v2.0.0, both enabled | Sync | One `a`, v2.0.0 (LIB-E19) |
| LFOLD-AC19 | S3 | Installed `p@mk` has `enabledPlugins["p@mk"]` true only in `/w/app/.claude/settings.json`, and its `installed_plugins.json` entry is scope `project`, `projectPath` `/w/app`; the bridge runs from any folder | Sync | `p` listed with scope "project" and `/w/app` (read from `installed_plugins.json`, never from the bridge's working folder); same result from `/tmp` or the repo |
| LFOLD-AC20 | S3 | `q@mk` installed in user and project scope, enabled in both | Sync | One `q`; scopes list user and `/w/app`; data from the entry with the newest `lastUpdated` (LIB-E3) |
| LFOLD-AC21 | S3 | `r@mk` installed, no `enabledPlugins` entry in user settings nor in its project settings; `s@mk` enabled but in `blocklist.json` | Sync | Neither is listed; stored rows become "Not found on last sync". Unreadable or malformed settings hide nothing (LACT-AC5) |
| LFOLD-AC22 | S3 | `/w/gone` (a project path) no longer exists | Sync | It enables nothing; a plugin enabled only there is not listed |
| LFOLD-AC23 | S3 | Library holds N rows, disk unchanged | Sync twice | Still N rows, none "Not found" (LIB-AC5) |
| LFOLD-AC24 | S5 | Stored rows `technical-team` (marketplace `technical-teams`) with command `feature`, now "Not found"; this scan lists `technical-team` under another key | Sync | Those plugin and child rows are deleted by that Sync; the scan's row stays; prompt refs (no marketplace) stay "present". Only rows whose plugin name is in this scan are deleted, never rows of a skipped source (LIB-E22) |
| LFOLD-AC25 | S5 | The new migration is not yet applied to the live DB | Sync | Sync still succeeds; twins stay "Not found". The migration (new `sync_library`) is written and tested by the team, applied by the user by hand after an explicit OK, and only after the new build is running (an old build with it prunes a disabled same-name copy, F8) |
| LFOLD-AC26 | S1 | Q3 B: Settings > Bridge | Type `/Users/me/plugins` in "Add path" and press Add; then `plugins` | First is appended; second shows "isn't an absolute path"; "Already in the list" and the 20 limit apply as for the picker |
| LFOLD-AC27 | S1 | Extra folder `/Users/me/team-plugins/technical-team` holds no plugin child | Sync | Sync summary: "No plugins found in /Users/me/team-plugins/technical-team"; Sync does not fail; a folder with ≥1 plugin gets no such line; nothing is shown on the Settings folder row (Q7 A) |
| LFOLD-AC28 | S3 | Synced `c@claude-ai` (listed in `synced/<root>/manifest.json`); `enabledPlugins["c@claude-ai"]` true in user settings, vs `d@claude-ai` with no key, vs `e@claude-ai` with the key false | Sync | `c` listed; `d` and `e` not listed (a manifest entry no longer means "in use"); stored rows of `d`, `e` become "Not found on last sync". Unreadable settings hide nothing (LACT-AC5). Synced plugins have no project scope: only user settings enable them |
| LFOLD-AC29 | S3 | Extra folder holds `h` (installed nowhere), `t` (installed as `t@mk`, no enabled key anywhere) and `v` (only synced as `v@claude-ai`, no enabled key); another extra folder holds `u`, and `u@mk` is installed and enabled | Sync | `h` listed without a flag (folder chosen on purpose); `t` hidden (a same-name INSTALLED copy exists and none is enabled); `v` listed (a synced copy without the flag never hides it, though the synced plugin itself is not listed, AC28); `u` listed once (newest copy by LIB-E19) |
| LFOLD-AC30 | S3 | `~/.claude/plugins/installed_plugins.json` is unreadable in this scan; the Library already holds one row `x` (installed `x@mk`, enabled) and an extra folder holds `x` | Sync | Accepted transient (F9): the stored `x` row stays current and is not marked "Not found" (LIB-E22), and the extra-folder copy may show as a second `x` row; nothing is lost. The next Sync with a readable file lists one `x` and Sync removes the extra row (AC24, once 0004 is applied; before that it stays "Not found") |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LFOLD-E1 | Picked folder deleted or unreadable | "Skipped 1 extra folder: <path> (not found)" (LIB-AC31); its rows are not marked missing (LIB-E22) |
| LFOLD-E2 | Two different plugins, one name, in two sources | One row, the LIB-E19 winner; the other leaves no hint (A2) |
| LFOLD-E3 | Extra-folder copy of a plugin with a same-name INSTALLED copy and none of the installed copies enabled | Hidden (AC29); one enabled installed copy is enough to list it; synced copies play no part. Supersedes LACT-AC1 for this case (scan.ts:356) |
| LFOLD-E4 | Plugin names differing only by case | Two plugins: names compare as exact text (A3) |
| LFOLD-E5 | Standalone skill `pdf` in `~/.claude/skills` and `skills/synced/**` | One; later `SKILL.md` mtime wins (LIB-E19); unchanged |
| LFOLD-E6 | Standalone MCP `db` in user config and 2 projects | One connector, user-level wins, projects listed; unchanged |
| LFOLD-E7 | Dialog open and the button clicked again, or Save while saving | One dialog at a time; Save disabled while saving; a pick that returns after the list changed is checked against the list as it is then (AC5, AC6, F1) |
| LFOLD-E8 | Bridge unreachable or token wrong while saving | Existing connection-error handling; the list is kept for retry |
| LFOLD-E9 | Synced plugin (claude.ai account) | Needs `enabledPlugins` true like an installed one (AC28); claude.ai-synced plugins normally carry no key, so most vanish from the Library; merged by name with other copies; an unflagged synced copy does not hide an extra-folder copy (AC29) |

## As-is and impact
What the scanner reads today (all of `scan.ts` read): `installed_plugins.json` + each `installPath` (loadInstalled); `plugins/synced/<root>/manifest.json` (loadSynced); extra folders (loadExtra); `settings(.local).json` of `~/.claude` and of each project in an install entry, `blocklist.json` (loadActive). It reads NO marketplace catalog or cache: "marketplace" is only a name inside the identity `name@marketplace`.
| Today | Source |
|---|---|
| Plugin identity = (marketplace, name); an extra copy borrows a marketplace only if exactly one installed/synced plugin has that name, else '' | scan.ts:663-678 |
| In use = not blocklisted, and (extra copy exists, or synced and not explicitly off, or `enabledPlugins` true in user settings, or true in a project of its install entries); no key = off | scan.ts:350-374, enabled.ts:66-88 |
| "Project scope" = `projectPath` of the plugin's own entries in `installed_plugins.json`, settings read from `<projectPath>/.claude`; the bridge's cwd is never used; a missing folder enables nothing | scan.ts:192, 239-250, 294-326, 362-372 |
| Order: all copies compete, the winner is picked, then in-use is tested on the winner's key (a disabled newer copy can hide an enabled one) | scan.ts:970-972 |
| Several installs of one plugin (scopes) → one item, newest `lastUpdated` supplies data, scopes merged | scan.ts:423-427, 232-237 |
| DB identity (user, marketplace, plugin, type, name); `sync_library` marks absent rows missing, never deletes | 0002_library_catalog.sql:171, 302-330 |

New rule (Q1, Q5, Q6): a plugin copy is a candidate only if not blocklisted and `enabledPlugins` is true for the user scope or, for an installed copy, one of its install-entry projects; this holds for installed and synced copies alike. An extra-folder copy is a candidate unless a same-name INSTALLED plugin exists and none of its copies is enabled (a synced copy never hides it). While `installed_plugins.json` is skipped, an extra-folder copy may show as a second row until the next full Sync (AC30, accepted). Identity = plugin name, marketplace is not part of it; the winner is picked among candidates only (LIB-E19). Row key storage is the architect's.
| Gap | Evidence | After Q1–Q4 |
|---|---|---|
| G1 same name in several marketplaces; extra copy as a third row | scan.ts:673-678 | removed (AC16–AC18) |
| G2 row identity flips, old row stays "Not found" | scan.ts:673-677 | removed for renames and the one-time switch of identity (AC24); a disabled or uninstalled plugin still goes "Not found" (BR-12a) |
| G3 same folder spelt twice read twice | scan.ts:471; settings.ts:69-78 | removed (AC5, AC12) |
| G4 equal version between extra folders: list order wins | dedupe.ts:57 | remains by design (AC14, A1) |
| G5 refs omit marketplace, same-name children collide in the Generator | shared/library.ts:131-145 | removed with G1; a plugin MCP and a standalone connector of one name still insert one text (A4) |
| G6 same-name standalone skills collapse silently; G7 losing copy leaves no hint | scan.ts:998-1000, 685-696 | remain (E2, E5) |
| G8 pick-then-filter hides an enabled copy | scan.ts:970-972 | removed (AC17) |
| Area | Today | Change | Regression risk |
|---|---|---|---|
| Settings form | Textarea, ≤20, absolute check (BridgeConnectDialog.tsx:340-362, 441-461) | Rows + "Choose folder" + "Add path"; same PUT body | timeout field, save errors |
| Bridge | PUT validates ≤20 absolute folders (settings.ts:69-72) | Guarded pick route; folders stored once | ADR-0010 strict body; guard chain |
| Scan | rules above | Enabled filter before pick, name identity, `no_plugins` note | LIB-AC5/AC6/E22, LSYN-AC1–AC5, LACT-AC1–AC5 |
| DB | `sync_library` never deletes | Deletes superseded "Not found" plugin rows and children: new migration, user applies by hand | live DB stays as is until the user's OK; rows already stored switch identity on the first Sync |

## Facts and assumptions
| Fact | Basis | Source |
|---|---|---|
| Scan only plugins in use, enabled for user scope and project scope; marketplace not scanned; plan and this reading approved ("Duyệt, Q1 hiểu đúng") | C | user Q1, 2026-12-09 |
| Synced plugins need the enabled flag too; the user saw that all synced plugins vanish | C | user Q5 B, 2026-12-09 |
| An extra-folder copy is hidden only when a same-name installed copy exists and none is enabled; a same-name synced copy without the flag does not hide it; an extra-folder plugin with no same-name installed plugin is listed without a flag | C | user, fix round 1: "Đổi: chỉ bản installed tắt mới ẩn"; replaces the earlier Q6 reading |
| "No plugins found" shows in the Sync summary only | C | user Q7 A, 2026-12-09 |
| Sync removes stale twin rows; keep typed path; note "No plugins found" | C | user Q2–Q4, 2026-12-09 |
| Same plugin enabled in user and project scope is one row (scopes merged) | E | scan.ts:423-427, LIB-E3 |
| Extra folders hold plugins as direct children with `.claude-plugin/plugin.json`; a plugin folder itself yields nothing | E | scan.ts:484-504 |
| Extra folders are in `.data/bridge.json`, ≤20, absolute, set by `PUT /api/settings` | E | config.ts:39-47, settings.ts:51-84 |
| A1 tie of version: earlier folder wins · A2 two different plugins of one name are one plugin · A3 names compare as exact text · A4 plugin MCP and standalone connector of one name stay two rows | A | dedupe.ts:57, shared/library.ts:131 |

## Open questions
| # | Question | Options → consequence | Default |
|---|---|---|---|
none

## Decision log
- 2026-12-09 · Picker mechanism left to the architect · brief
- 2026-12-09 · Tie of version between extra folders: list order wins (A1) · keeps LIB-E19
- 2026-12-09 · Scan only enabled plugins of user and project scope; marketplace not part of identity; replaces old Q1 options · user Q1
- 2026-12-09 · Sync deletes superseded "Not found" plugin rows; needs a migration the user applies by hand · user Q2 B
- 2026-12-09 · Typed "Add path" kept; "No plugins found" note · user Q3 B, Q4 B
- 2026-12-09 · Synced plugins need the enabled flag; supersedes LSYN-AC3 "no key stays listed" and the 2026-12-02 "Tắt là ẩn" no-key case (explicit false still hides) · user Q5 B
- 2026-12-09 · Extra-folder copy hidden only when a same-name installed copy exists and none is enabled; synced copies never hide it · user "chỉ bản installed tắt mới ẩn" (replaces the Q6 reading)
- 2026-12-09 · Fix round 1: F1 → AC5/AC6/E7, F2 → AC12, F6 → AC11, F7 → AC7, F8 → AC25, F9 → AC30 (transient second row accepted: rare, self-healing, no data loss; a real fix needs a contract or schema change); F3–F5, F10 are test or hardening only, no AC change · user "sửa luôn"
- 2026-12-09 · "No plugins found" in the Sync summary · user Q7 A
- 2026-12-09 · Same plugin in user and project scope = one row, scopes merged · scan.ts:423-427, no question needed
- 2026-12-09 · "Project scope" = projects of the plugin's install entries, not the bridge cwd · current code
