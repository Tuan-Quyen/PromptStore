# ADR 0003 — Bridge guard chain and locked-down Claude CLI invocation

Status: accepted · Date: 2026-12-02 · Item: prompt-store

> Owner: **team-architect**. File: `.team/adr/ADR-0003-bridge-security-and-claude-invocation.md`. Contracts: `.team/ARCHITECTURE.md` § Bridge API.

## Context
- BR-9 / PROM-AC41–AC46: 127.0.0.1 only, bearer, foreign Host/Origin → 403, no write/Bash tools, timeout + cancel, health with CLI version.
- Claude Code docs (cli-reference, headless): `--tools ""` disables all built-in tools but not MCP tools; `--strict-mcp-config` loads only `--mcp-config` servers.
- Same docs: `--disallowedTools` removes named tools; `--permission-mode` accepts `dontAsk`; `--max-turns` limits turns in print mode.
- Same docs: `--json-schema` puts validated output in `structured_output` (absent on failure); `--resume <id>` works from any directory; JSON output has `session_id`.
- Windows: `child.kill()` leaves grandchildren; an npm-installed `claude` would be a `.cmd` shim Node cannot spawn without a shell.
- The bridge's `process.env` holds `.env` secrets after `process.loadEnvFile` (`BRIDGE_TOKEN`, `VITE_*`, `LIVE_TEST_*` passwords); a child inherits all of it by default, and a prompt injection could make Claude echo it.
- Claude Code env-vars docs: auth/config come from `ANTHROPIC_*` and `CLAUDE_*` names (e.g. `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_GIT_BASH_PATH`, Windows only; Git Bash otherwise auto-detected).

## Decision
1. Listen with `serve({ fetch, hostname: '127.0.0.1', port: BRIDGE_PORT })`.
2. `/api/*` middleware order: Host allowlist → Origin / `Sec-Fetch-Site` → bearer (own check in `guard.ts`) → JSON content-type on POST → route.
   - Bearer: exact `Bearer <token>`, `crypto.timingSafeEqual` on SHA-256 digests, every failure 401. Not `hono/bearer-auth`: it answers 400 to a malformed header (Hono docs), against PROM-AC42.
3. Args come only from pure `bridge/src/claude/args.ts:buildClaudeArgs`: `-p --output-format json --json-schema <schema> --tools ""`, `--strict-mcp-config --disallowedTools "mcp__*" --permission-mode dontAsk --max-turns <n>`, `--model sonnet` (`args.ts:CLAUDE_MODEL`), `--setting-sources project,local` (`args.ts:CLAUDE_SETTING_SOURCES`), `--resume <id>` if given.
   - `<n>` = `args.ts:CLAUDE_MAX_TURNS` (3) for every generator call: the spike succeeded with 1; 3 leaves margin (N6).
4. Never `--dangerously-skip-permissions`, `bypassPermissions`, `--allowedTools`, `--add-dir`. Prompt on stdin; `spawn` with `shell: false`; `cwd` = empty bridge-owned temp dir.
5. Timeout (`BRIDGE_CLAUDE_TIMEOUT_MS`, default 120000) and cancel (route or client disconnect) abort one `AbortController` per run → `killTree(pid)`.
   - `index.ts` passes `env.claudeBin` and `env.claudeTimeoutMs` into `createApp`; `app.ts` keeps its own 120000 fallback (`DEFAULT_CLAUDE_TIMEOUT_MS`, comment points at `env.ts`) for callers that omit it (D6).
6. `killTree`: Windows `taskkill /PID <pid> /T /F`; else signal the process group. At most one run per generator session (second → 409).
7. Child env allowlist (user decision 2026-12-02 "Có, lọc env"): every `spawn`/`execFile` of Claude (`claude --version` in health, the M4 runner) passes `env: childEnv(process.env)`, never the inherited env.
   - Pure `bridge/src/claude/childEnv.ts:childEnv(source)`; names match case-insensitively (Windows env names are). Lists live in that file, not here.
   - Kept: exact OS/shell names (paths, temp, home/profile, `USERNAME`, `USER`, `LOGNAME`, `LANG`), proxy vars, `NODE_EXTRA_CA_CERTS`; `ANTHROPIC_*`; `CLAUDE_*` (e.g. `CLAUDE_CONFIG_DIR`) except the two drops below.
   - `USER`/`LOGNAME`: macOS `claude` finds its Keychain OAuth login by user name; without them the child says "Not logged in" (→ 502).
   - `CLAUDE_CODE_*` dropped except an explicit list (`CLAUDE_CODE_GIT_BASH_PATH`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`): security F2, a bridge started in a Claude Code terminal would forward that session's messaging token, socket, session id and email.
   - `CLAUDE_BIN` dropped (bridge config for `resolveBin`, not Claude's). All else dropped, notably `BRIDGE_*`, `VITE_*`, `LIVE_TEST_*`, `SUPABASE_*`.

## Alternatives
| Option | Why not |
|---|---|
| `--allowedTools Read,Grep` | Generator needs no file access; any tool widens what a prompt injection in an idea can reach |
| `--disallowedTools Bash,Write,Edit` only | Deny-list misses other tools (NotebookEdit, WebFetch, MCP); allow-nothing is smaller |
| Inherit env, delete known secrets (deny-list) | A new secret in `.env` leaks by default; allow-list fails closed |
| Claude Agent SDK in-process | User asked for `claude -p`; SDK adds a dependency and auth questions |

## Consequences
- Good: AC44 is a pure unit test on `buildClaudeArgs`; guards are tested with `app.request()`; any failure returns before a spawn.
- Risk `unverified`: `--json-schema` working with `--tools ""` (structured output may use an internal tool); first plan step is a spike.
- Spike fallback: replace `--tools ""` with `--disallowedTools` listing every built-in tool; record the result in this ADR.
- Risk `unverified`: `-p` reading the prompt from stdin with no positional arg; fallback is a positional prompt arg.
- Windows binary: orchestrator probe 2026-12-02 found `C:\Users\admin\.local\bin\claude.exe` (native exe, not a `.cmd` shim), `claude --version` 2.1.333.
  - So `resolveBin` = `CLAUDE_BIN` env or `claude`; no `.cmd` → `node <cli.js>` resolution is built. A `.cmd` path in `CLAUDE_BIN` is refused at startup (needs a shell), never `shell: true`.
  - `unverified`: `spawn('claude', …, { shell: false })` finds the `.exe` via PATH; spawn `ENOENT` → 503 `claude_unavailable`. The spike checks it.
- Risk `unverified`: the exact signal for an unknown `--resume` id (PROM-E14); the spike records it.
- Env: `childEnv` is a pure unit test (secret names dropped, allowed names and prefixes kept); a missing var Claude needs shows as a failed health or turn, fixed by adding it to the list here and in `childEnv.ts`.
- Trade-off: `ANTHROPIC_*` and non-`CLAUDE_CODE_` `CLAUDE_*` pass by prefix (auth/config); never name a bridge secret with those prefixes. A user-set `CLAUDE_CODE_*` option is lost unless added to the explicit list.
- Risk `unverified`: a turn on Windows still finds Git Bash without `CLAUDE_CODE_GIT_BASH_PATH` (`ProgramFiles`, `SystemDrive` are not kept); the T14 runner check records it.
- Extensible: future connectors add `/api/connectors/*` behind the same guard chain (note only).

## Decision log
- 2026-12-02 · `--max-turns` fixed at `CLAUDE_MAX_TURNS` 3; timeout wired from `index.ts`, 120000 fallback in `app.ts`, `env.ts` untouched · qa pre-check N6, D6 with orchestrator override (env.ts owned by another session); built and passed review, security, qa
- 2026-12-02 · `CLAUDE_BIN` removed: the bridge always spawns `claude` from PATH (default install); `claudeBin` stays only as a `createApp` test seam; `childEnv` no longer special-cases it · user decision, simpler config; `shell: false` unchanged
- 2026-12-10 · `USER`, `LOGNAME` added to the child env allowlist (GLIB-T2) · macOS claude reads its Keychain login by user name; without them the child reports "Not logged in" and the run turns 502; still an allowlist
- 2026-12-10 · bridge pins `--model sonnet` (`CLAUDE_MODEL` in `args.ts`, alias not a dated id) for clarify, generate and refine · output must not depend on the host's default model; no env override · user decision (GCLR-T1)
- 2026-12-10 · clarify step removed (story GNOCL): idea → one generate turn; the pins above now apply to generate and refine only · user decision; earlier lines keep their history
- 2026-12-10 · `--setting-sources project,local` (`args.ts:CLAUDE_SETTING_SOURCES`) on every generator call · the user's ~/.claude/settings.json (language, outputStyle, hooks, plugins) bent the output language and ran user hooks in the child; project/local load nothing in the mkdtemp cwd (GLANG-T1)
- 2026-12-10 · generator and refine output always Vietnamese, technical terms in English, `{{variable}}` names English snake_case ASCII (story GVIET); reverses GLANG's language-of-the-idea output rule · user decision "Cách A"; `--setting-sources project,local` stays: it still isolates the user's settings and hooks
