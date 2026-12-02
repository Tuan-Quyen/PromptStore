Verdict: PASS (execution r1) · 0 blocking · F2-F5 minor open · not run: DB ACs (no scratch Postgres), real Claude turn, real ~/.claude, bridge-down/load-fail live

# library-catalog — QA

> **T2 only.** Owner: **team-qa**. Pre-check writes the plan and RTM; later runs update only RTM status. Findings S1–S17 below are spec issues, IDs `F<n>` are assigned in `.team/items/library-catalog.json`.
> **Budget:** ≤ 120 lines, every line ≤ 300 characters, cells ≤ 25 words.

## Scope and plan
- Tier: T2 — deletes stored data (TRUNCATE wipe), new migration + RPC under RLS, new file-reading bridge route where a leak would expose MCP secrets.
- Planning: r3 re-check of S14–S17 against requirements E1–E23 and design: all four resolved; no open blocking spec issue. All tickets may start.
- ACs: LIB-AC1–AC32, E1–E23 · scope out: live Supabase (never touched), applying 0002, `npm run test:live` (user-run), real `~/.claude` of the admin (fixtures only), generation quality of Claude.
- Platforms: desktop 1024 / 1280 Chrome (no mobile, DESIGN.md) · Windows paths and junctions primary.
- Environments: vitest on temp-dir fixtures (`createApp({claudeHome, extraPluginDirs})`, `app.request()`); jsdom RTL with fake Supabase (`fakePromptsDb` pattern); preview via `npm run dev` + bridge on 127.0.0.1.
- Missing now: scratch Postgres 15+ (no psql/supabase CLI, Docker off) → SQL is verified only by static review + user-run `rls.live.test.ts`; AC5/6/26/27/28 DB-level stay `not run` until then.
- Data: fixture builder per AC1–AC4 (plugin, extra dir, synced skills, `.claude.json` with sentinel secrets `abc t9 v7 w5`, junction, 600 items, 120 KB file, malformed JSON, duplicate-case keys, CRLF/BOM/quoted/folded frontmatter).
- Exit: every AC checked · no open blocking finding · suite green · no skipped or weakened test · AC9/AC3 secret sweep green.

## Risks ranked → depth
| # | Risk | Depth |
|---|---|---|
| R-a | Secret leak (url/command/args/env/headers/installPath) via route or stored row (AC3, AC4, E16) | Serialized-response sweep per fixture; DB backstop check by static review; boundary: name with `abc` only as key name |
| R-b | Path escape: junction/symlink, `installPath` outside root, extra dir symlink (E8, E20, R11) | Real `fs.symlink(...,'junction')` test on Windows; realpath containment; read-only fs spy |
| R-c | Wipe + schema break (AC26, R14, R17) | Static SQL review (FK order, trigger fn after `files` drop, checks), user-run live tests; never run by agents |
| R-d | Dedupe picks wrong copy / unstable identity (AC30, E6, E18, E19, E21, S11, S12) | Table-driven cases (semver, non-semver, null `lastUpdated`, 3 copies) + order-independence (shuffle roots, same result) |
| R-e | False "missing" warnings or wrong mark-missing (AC6, AC17, AC21, AC32, E1, E13, E22, S9) | `refStatus` tri-state tests, `keep` scope table, RTL on card, chip, picker, Copy toast, Builder toast |
| R-f | Guard regression on GET route (AC9, BR-9) | Host/Origin/token matrix incl. query string and `sec-fetch-site` |
| R-g | Kind/files removal leaves dangling imports or rows (AC25, AC26) | `npm run check`, grep for `kinds|ExportZip|FileTree|KindBadge|fflate|mainContent`, inbox save against new `PromptInput` |
| R-h | Prompt injection via disk text into Generator (E12, AC22) | Block contains description as data; "ignore previous instructions" fixture stays inside untrusted block |

## Static review findings (spec, no code)
- r1 resolved: S1 (AC6/E22 `keep`), S2 (dedupe order), S3 (AC32 `unknown`), S5 (extra_dir merge only with exactly one installed plugin), S7 (LIB-T9 owns `inbox/model.ts`). S4, S6, S8 partly: see minors below.
- S9 resolved (r3): AC23 and design `usedRefs` agree: next char end / outside `[A-Za-z0-9_.:@-]` / `.` `:` `@` followed by end or outside `[A-Za-z0-9_-]`. Verified by hand: `/p:feature.` and `/p:feature: do X` used; `-dev`, `.v2` not.
- S10 resolved — E23 + design: absent `installed_plugins.json`, `~/.claude.json`, `~/.claude/skills` = empty read, rows become missing; malformed/unreadable = skip (E22). AC8 (`~/.claude` absent → 404, Library unchanged) stays distinct. Tests: ENOENT vs malformed vs EACCES.
- S11 resolved — E19 and design § Dedupe: one comparator tuple (semver validity, semver, `lastUpdated` null last, root order, mtime, path), same winner for any fold order; E18 consistent. Test: all permutations of 3 copies.
- S12 accepted as-is (marketplace "" row flips to `m`, old row stays missing until removed); no test beyond observing it.
- S13 resolved — E17 + design: empty segments ignored silently; non-empty relative segment exits 1 naming the variable. Tests: `a;;b`, trailing `;`, `;` only, relative, `C:foo` (drive-relative, not absolute).
- S14 resolved (r3): AC23 clause (a)/(b) now excludes `.:@`, clause (c) live; design § Generator matches. Test: `usedRefs` table `.`, `:`, `@` + end/space/letter/digit/`-`/`_`, plus `..`.
- S15 resolved (r3): E19 now puts skill mtime first, root order second, path third; matches AC30 and design § Dedupe. Test: `~/.claude/skills/pdf` older vs `synced/pdf` newer gives synced; equal mtime gives `~/.claude/skills`.
- S16 resolved (r3): E19 and design define valid semver as strict MAJOR.MINOR.PATCH digits; `1.3.0-beta`, `v1.3.0` non-semver; unparsable `lastUpdated` null (last). Test: comparator table incl. `1.10.0` vs `1.9.0` (numeric, not string).
- S17 resolved (r3): LIB-T3 lists E22, E23; LIB-T14 lists E17; design header cites E1–E23. RTM rows below already map E17, E23.
- Execution r1: typecheck clean, lint 0 errors, npm test 99 files 1623 pass + 10 expected fail, vite build ok. New qa tests: bridge/src/library/library.qa.test.ts, bridge/src/prompts/library.qa.test.ts; F2, F4, F5 run under it.fails (QA_KNOWN=1 shows them red). F3 by code read (LibraryPage.tsx:47). Live: fake Supabase + real bridge on a fixture home; Claude turn and bridge-down not run.
- Accepted as written: E14 "rows stay" vs RPC atomicity; unreadable plugin = skip (AC7); `[A]` items AC12, AC14, AC15, E6, E19 project merge; `none` scope for an invalid name.

## Test levels and ownership
- Developer (unit/component, listed in LIB tickets): frontmatter reader, scan/dedupe units, `shared/library.ts`, route unit, env parsing, model/hooks, picker/chip, prompt builders, machine.
- QA (integration/acceptance, at execution, `*.qa.test.*`): `bridge/src/library/library.qa.test.ts` (route + scanner, secret sweep, junction, caps, guard matrix), `bridge/src/prompts/library.qa.test.ts`, `src/features/library/library.qa.test.tsx`,
  `src/features/prompts/tests/refs/refs.qa.test.tsx`, `src/features/generator/tests/qa/library.qa.test.tsx`, `src/features/builder/refs.qa.test.tsx`.
- DB (dba, user-run live): `supabase/tests/rls.live.test.ts`; QA reviews its cases against AC5, AC6, AC26–AC28 and does not run it.
- Exploratory charters (after build): (1) Sync twice fast, edit disk, resync, remove plugin from disk; (2) insert near the 100,000 boundary, undo, duplicate insert; (3) rename item on disk, open prompt, Copy, Builder; (4) Generator with 10 items, missing item, 3 clarify rounds, refine, Save.
- Quality: security (R-a, R-b, R-f), reliability (E1, E4, E7, E14), a11y of picker + chips (WCAG 2.2 AA, changed screens only), Windows paths. Performance: 500 items + 2000 files scan time recorded as observation (no spec target).
- Exit gates before execution: code review clean, `npm run check` green, bridge starts, fixtures built.

## RTM
| Condition | Source | Ticket | Level · owner | Test (file::name / preview step) | Status |
|---|---|---|---|---|---|
| Plugin + command + skill scanned, descriptions, "Last synced" | AC1 | T3, T7 | integration · qa | library.qa.test.ts::ac1 plugin tree; library.qa.test.tsx::last synced | pass (library.qa + live) |
| Standalone + synced skills, depth ≤ 4 under `synced/` (4 ok, 5 skipped, S4), names from frontmatter | AC2, S4 | T3 | integration · qa | library.qa.test.ts::ac2 skills, depth boundary | pass (scan.test, library.qa) |
| MCP user + project, no secret in response or rows | AC3, E16 | T3, T2, T1 | integration · qa | library.qa.test.ts::ac3 sentinel sweep (`abc t9 v7 w5`, url, command) | pass (library.qa sweep, live rows) |
| Plugin `.mcp.json` server "from plugin" | AC4 | T3, T7 | integration · qa | library.qa.test.ts::ac4 plugin mcp | pass (library.qa sweep, scan.test) |
| Re-sync: 5 rows stay, descriptions refreshed | AC5 | T1, T6 | live · dba (user-run) + component · dev | rls.live.test.ts::resync; api.test.ts | not run DB level (no scratch DB); fake RPC twice: no dups |
| Absent item kept, badge; skipped-source rows never marked | AC6, E22 | T1, T6, T7 | live · dba + RTL · qa | rls.live.test.ts::mark missing, keep case; library.qa.test.tsx::missing badge | pass (library.qa, scan.test) |
| 12 ok + 1 unreadable → "Synced 12, skipped 1: name (reason)" | AC7, E4 | T3, T7 | integration · qa | library.qa.test.ts::ac7 skip; library.qa.test.tsx::skip alert | pass (scan.test, LibraryPage.test) |
| Bridge down / `~/.claude` absent → messages, Library unchanged | AC8 | T4, T6 | integration · qa | library.qa.test.ts::404 claude_dir_not_found; tsx::unreachable keeps list | pass route 404; bridge-down not live |
| Guard: wrong Host 403, no token 401, no path input, no spawn, read-only | AC9 | T4 | integration · qa | library.qa.test.ts::guard matrix (Host, Origin, sec-fetch-site, query ignored, fs spy) | pass (library.qa guard matrix) |
| Sections Skills/Plugins/Connectors + counts; search case-insensitive, children | AC10 | T6, T7 | RTL · qa | library.qa.test.tsx::sections and search "REV" | pass live (search REV) |
| Empty state + Sync button | AC11 | T7 | RTL · qa | library.qa.test.tsx::empty state | pass (dev tests, suite green) |
| Project-scope plugin detail with path | AC12 | T7 | RTL · qa | library.qa.test.tsx::project detail | pass (dev tests, suite green) |
| Insert `/technical-team:feature` at caret; caret after; chip | AC13 | T2, T8, T9 | RTL · qa | refs.qa.test.tsx::insert command mid-text | pass live |
| Plugin skill text `Use the "review" skill from the "technical-team" plugin.` | AC14 | T2, T8, T9 | RTL · qa | refs.qa.test.tsx::insert plugin skill | pass live |
| Standalone skill / connector text | AC15 | T2, T8, T9 | RTL · qa | refs.qa.test.tsx::insert skill, mcp | pass live |
| Save stores refs, reopen shows chips | AC16 | T1, T9 | RTL · qa (fake db) | refs.qa.test.tsx::save and reopen | pass live (refs saved) |
| Missing ref: "1 missing", chip warning, Copy toast, text intact | AC17 | T6, T9 | RTL · qa | refs.qa.test.tsx::missing badge and toast | pass live (badge, toast) |
| Library loading/failed: no badge, chip warning or missing toast; Copy full text; Builder Copy same | AC32, E13 | T6, T9, T10 | RTL · qa | refs.qa.test.tsx::unknown status (loading, error); builder/refs.qa.test.tsx::copy toast unknown | pass (dev tests); not live |
| Chip removed → refs shrink, text unchanged | AC18 | T9 | RTL · qa | refs.qa.test.tsx::remove chip | pass (dev tests, suite green) |
| Builder Copy = rendered template; only `task` variable; any Copy = stored text | AC19 | T10, T9 | RTL · qa | builder/refs.qa.test.tsx::copy with command | pass (dev tests, suite green) |
| Save-as-new carries refs | AC20 | T10 | RTL · qa | builder/refs.qa.test.tsx::save as new keeps refs | pass (dev tests, suite green) |
| Generator idea: no output type, multi picker ≤10, missing disabled | AC21, E10 | T8, T11 | RTL · qa | generator/tests/qa/library.qa.test.tsx::idea items | pass live (missing disabled) |
| Turn carries items as untrusted data; exactly 1 prompt file; clarify ≤3 | AC22, E12 | T2, T5, T11 | integration · qa | bridge/prompts/library.qa.test.ts::library block; injection fixture; schema rejects 2 files | pass (library.qa prompts, route) |
| Refs only for selected items whose text appears; others "not used" | AC23, S9, S14 | T13 | RTL · qa | library.qa.test.tsx::used refs; ::`/p:feature-dev` no; ::`.` `:` `@` then end/space yes; ::`.v2` no; `..` yes | pass (dev tests, suite green) |
| Unselected `/foo:bar` stays text | AC24 | T13 | RTL · qa | library.qa.test.tsx::unselected mention | pass (dev tests, suite green) |
| No zip/multi-file/kind badge; no dangling imports | AC25, R-g | T9, T12 | static + RTL · qa | grep sweep; refs.qa.test.tsx::editor has no export | pass (grep, typecheck, live) |
| DB accepts only kind/output_type `prompt`; tables empty | AC26 | T1, T11 | live · dba (user-run) | rls.live.test.ts::0002 checks; static SQL review | not run (no scratch DB) |
| Own rows only | AC27 | T1, T6 | live · dba (user-run) | rls.live.test.ts::library_items B/anon | not run (no scratch DB) |
| Remove missing item (plugin removes children); refs show missing | AC28 | T1, T7 | RTL · qa + live · dba | library.qa.test.tsx::remove dialog; rls.live.test.ts::family delete | not run DB level; RTL dev pass |
| Extra dirs from env, path-list split, no client path | AC29, E20 | T3, T14 | integration · qa | library.qa.test.ts::ac29 extra dir; env.test.ts (dev) | pass (scan.test, live extra dir) |
| Newest plugin/skill wins, origin shown (children too), no duplicates | AC30, E18, E19, S11, S15 | T3, T7 | integration · qa | library.qa.test.ts::dedupe table (semver, non-semver, null `lastUpdated`, mtime, tie, 3 copies all permutations, skill mtime vs root, S5 merge) | pass (library.qa permutations, live) |
| Missing extra dir → "Skipped 1 extra folder", sync ok | AC31 | T3, T7 | integration · qa | library.qa.test.ts::ac31; tsx::extra folder alert | pass (live alert) |
| `.claude.json` malformed/huge/dup-case keys | E1, E2 | T3 | integration · qa | library.qa.test.ts::e1 e2 | pass (scan.test) |
| Absent `installed_plugins.json` / `~/.claude.json` / `skills` = empty read, rows missing; malformed = skip | E23, S10 | T3, T6 | integration · qa | library.qa.test.ts::absent vs malformed vs unreadable; empty scan → `mark_missing` true, no `keep` | pass (library.qa, scan.test) |
| Skipped source returns `scope`; `keep` built from `skipped[].scope`; truncated → `mark_missing` false | E22, AC6 | T3, T6, T1 | integration · qa + live · dba | library.qa.test.ts::skip scopes (malformed json, unreadable plugin, absent extra dir, truncated); hooks.test.ts (dev) | pass (library.qa, scan.test) |
| Several scopes → one item; newest `lastUpdated` | E3 | T3 | integration · qa | library.qa.test.ts::e3 scopes (≤20 cap) | pass (scan.test) |
| No description, plain-text rendering | E5, E12 | T3, T7 | RTL · qa | library.qa.test.tsx::no description; ::html text escaped | pass (dev tests) |
| Limits: 500 items, 100 KB file, 5 MB config, 2000 files, truncated flag | E7 | T3, T6 | integration · qa | library.qa.test.ts::caps; hooks: truncated → mark_missing false | pass (scan.test); F3 minor message |
| Symlink/junction not followed; `installPath` outside root | E8, E20 | T3 | integration · qa | library.qa.test.ts::junction, symlink, outside_root | pass (junction on Windows, library.qa) |
| Insert past 100,000 refused; exactly 100,000 allowed | E9 | T8, T9 | RTL · qa | refs.qa.test.tsx::length boundary 99,999 / 100,000 / 100,001 | pass (dev tests, suite green) |
| Sync twice: one run, button disabled | E11 | T4, T7 | integration + RTL · qa | library.qa.test.ts::concurrent requests; tsx::button disabled | pass RTL; route not single-flight (F2) |
| Library load fails: Retry; editor/Generator usable | E13 | T6, T8 | RTL · qa | library.qa.test.tsx::error state; picker error | pass (dev tests); not live |
| RPC/save failure: toast, re-sync completes | E14 | T6 | RTL · qa | hooks.test.ts (dev); library.qa.test.tsx::save fails | pass live (toast, retry) |
| Windows paths, drive-letter case, one project | E15, E21 | T3 | integration · qa | library.qa.test.ts::project path normalisation | pass (scan.test) |
| Env unset/empty silent; empty segments ignored; relative entry exits 1 (S13) | E17 | T14 | integration · qa | env.test.ts (dev); checkEnv.qa::`a;;b`, trailing `;`, `;`, relative, `C:foo` | pass (env.test dev) |
| Sidebar rename, one `aria-current`, `/` focuses search | design FL, Layout | T7 | RTL · qa | library.qa.test.tsx::nav; Layout.test (dev) | pass live (nav, one active link) |
| Picker keyboard (arrows, Enter, Esc), focus return, a11y names | design § Picker | T8 | RTL + preview · qa | library.qa.test.tsx::picker keys; preview step with axe check | pass live (keys, filter); axe not run |
| Release wipe gate: schema_migrations check, explicit OK | ADR-0007, R14 | – | process · user | not a ticket; release gate | not run (user gate) |

## Non-blocking and separate
- Pre-existing (not this item): ISSUES I1 (0001 live state unverified) is a precondition of the release wipe gate, not of this build.
- Enhancements / out of scope: mtime as "newest" for skills picks the desktop-sync copy even if its content is older (user rule, accepted); descriptions with folded/literal YAML scalars are only as good as the own reader — covered by tests, no extra scope.

## Residual risk
- Migration 0002 SQL (TRUNCATE order, trigger after column drop, `sync_library` locking) is never executed by agents; only static review and the user-run live suite.
- `lstat().isSymbolicLink()` on Windows junctions is unverified until the junction test runs on this OS.
- Real desktop layout (`rpm/<a>/<b>`) may change; covered only by the skip-with-reason behaviour.

## Decision log
- 2026-12-02 · T2 plan approved for qa scope: no live Supabase, no agent-run migration; DB ACs deferred to user-run live tests · brief hard rules
- 2026-12-02 · r1 pre-check: S1, S2, S3, S5, S7 resolved by owners; S9 blocking (used-ref boundary vs trailing `.`/`:`); S4, S6, S8 partly open; S10–S13 minor · spec re-check
- 2026-12-02 · r2 pre-check: S10, S11, S13 resolved, S12 accepted, S9 decided but AC23/design wording contradicts (S14 blocking, LIB-T13); S15–S17 minor · spec re-check
- 2026-12-02 · r3 pre-check: S14, S15, S16, S17 resolved by ba, architect, pm; no blocking spec issue; execution waits for code · spec re-check

- 2026-12-02 · r1 execution: PASS, 0 blocking; F2-F5 minor open (I62-I65); DB ACs and live items to ISSUES I66-I69 · qa run
