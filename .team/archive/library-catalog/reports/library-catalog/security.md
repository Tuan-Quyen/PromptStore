Verdict: PASS · r2

# library-catalog — security

> **T2 only.** Below T2 security writes no file: verdict and findings go in its structured output. Owner: **team-security**. PASS = no open blocking finding. Never write secret values.
> Findings live in `.team/items/<slug>.json` (`F1`, `F2`…), each a failing test or repro with a title ≤ 8 words: reference them by ID, never renumber. Current truth only: rewrite in place.
> **Budget:** ≤ 60 lines, every line ≤ 300 characters, cells ≤ 25 words.

## Scope
- In scope (no commits; files of LIB-T1–T14 Files columns, built so far): `bridge/src/library/*`, `bridge/src/routes/library.ts`, `bridge/src/app.ts`, `bridge/src/env.ts`, `bridge/src/prompts/*` (library block), `shared/library.ts`, `supabase/migrations/0002_library_catalog.sql`, `package.json`/lock (cmdk 1.1.1).
- Trust boundaries: browser -> bridge GET /api/library/scan (guard chain); user home files (`~/.claude/**`, `~/.claude.json`, plugin `.mcp.json`) -> scanner -> browser; server env LIBRARY_EXTRA_PLUGIN_DIRS -> scanner roots; scanned descriptions (third-party plugin text) -> Claude stdin; browser -> Supabase RPC `sync_library` under RLS.
- Scanners: `npm audit --json` -> 0 vulnerabilities (info/low/moderate/high/critical all 0); `npx vitest run bridge/src/library bridge/src/routes/library.test.ts bridge/src/env.test.ts shared/library.test.ts` -> 6 files, 164 tests passed.
- Skipped: gitleaks/trufflehog/semgrep not installed (not run); live Supabase and SQL execution (hard rule, no scratch Postgres); none else. UI consumers checked: `src/lib/bridge.ts:scanLibrary` zod-parses `ScanResponse`; `api.ts:syncLibrary` projects items field by field; no `dangerouslySetInnerHTML` in `src/`.

## Checks done
- Guard chain: `app.use('/api/*', guardChain)` precedes `libraryRoute`; route test covers 403 host/origin, 401 no/bad token. No CORS middleware. Route reads no query/body/header; errors are fixed text (no path leak).
- Path confinement: every dir/file lstat'ed (link/junction -> skip), realpath containment for installPath (in `~/.claude/plugins`), plugin files (in plugin dir), skills (in `~/.claude/skills`), extra-dir children; junction tests pass (scan.test.ts E8/R11 block).
- Size bounds: 100 KB per file, 5 MB per config, 2000 files read, 500 items, 100 skips, depth 4 under synced.
- Secrets: items built field by field and parsed through `ScannedItem` (zod strips unknown keys); `transportOf` returns an enum only; route test sweeps sentinel url/headers/command/args/env values. DB backstop rejects top-level url/command/args/env/headers in `details`.
- Env: LIBRARY_EXTRA_PLUGIN_DIRS split by `path.delimiter`, relative entry exits with a named error; server-only, never from a request.
- Prompt injection: library items go into a `user_data` block as JSON with an unforgeable tag (`pickTag`); names limited to `LIBRARY_NAME` (no quotes); Claude runs with `--tools ''`, `--strict-mcp-config`, `--disallowedTools mcp__*`, `dontAsk`.
- RPC: SECURITY INVOKER, `search_path=''`, uid from `auth.uid()` (null -> 42501), EXECUTE revoked from public/anon; conflict target includes user_id; RLS on all four verbs; items/keep shape, count and size checked; table checks enforce names/lengths.
- cmdk: exact pin `1.1.1`, lock integrity sha512 from registry.npmjs.org, audit clean.

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| F4 | minor | `bridge/src/library/frontmatter.ts:46` | ReDoS / availability | SKILL.md `---\ndescription: a\n` + 99,000 blank lines + ` b\n---`: `parseFrontmatter` takes 2,300 ms in r2 (r1: 2,293 ms; 20,000 lines: 97 ms); quadratic `/\s+#.*$/` blocks the bridge event loop per file | Collapse whitespace first or strip comment with a linear scan (e.g. `/(?:^|\s)#/` via indexOf on single-spaced text); add a timing test | open |

## Residual risks (accepted, non-blocking)
- TOCTOU between lstat/realpath and readFile (swap needs write access to the user's own `~/.claude`).
- Directory walks (readdir) are not counted in the 2000-file budget; bounded only by depth 4 and dir size.
- Absolute paths (extra-dir origin, project paths, skipped names) reach the browser and are stored in Supabase `details`: by design (AC12, AC30, AC31).
- Live wipe (TRUNCATE) in 0002 is irreversible; gated by separate user OK (ADR-0007, R14).
