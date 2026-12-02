Verdict: PASS · r2

# prompt-store-core — security

> **T2 only.** Owner: **team-security**. PASS = no open blocking finding. Never write secret values.

## Scope
- In scope: PROM-T11, T13, T14, T15, T16, T17, T21 files only (brief list): `bridge/src/claude/{args,run,killTree}.ts`, `bridge/src/{runs,app,index}.ts`, `bridge/src/routes/generator.ts`, `bridge/src/prompts/*`, `shared/generator/*`, `src/lib/export/*`, `src/lib/bridge.ts`, `src/features/generator/{api,machine}.ts`, `src/features/builder/template.ts`, plus their tests.
- Read for context, not reviewed as diff: `bridge/src/guard.ts`, `bridge/src/claude/childEnv.ts` (M1, PASS). Other sessions' files (M2 UI, I3/I5 env/vite/supabase) out of scope.
- Trust boundaries: browser -> Vite proxy -> bridge `/api/generator/{turn,cancel}` (guard chain, then Zod) -> `claude -p` child (args, env, cwd, stdin) -> stdout JSON -> Zod re-validation -> client re-validation -> Supabase `generator_sessions` -> zip export.
- Checked, no finding: `shell:false`, args only from `buildClaudeArgs` with schema from code, prompt on stdin, `--resume` only a `z.uuid()` (N1); locked tool surface `--tools "" --strict-mcp-config --disallowedTools mcp__* --permission-mode dontAsk --max-turns 3` (`args.ts:CLAUDE_MAX_TURNS`); no `--dangerously-skip-permissions`/`--allowedTools`/`--add-dir`.
- Checked, no finding: `env: childEnv(process.env)` on the runner spawn and on `taskkill`; cwd = fresh `mkdtemp` removed in `finally`; guards mounted before the routes (`app.ts:createApp`); 400 before any spawn; `index.ts` passes `claudeTimeoutMs` (D6).
- Checked, no finding: error bodies are fixed texts (`run.ts:MESSAGE`, route catch-all 502, `onError` 500), stderr capped 8 KiB and never returned; one run per session (409); timeout + tree kill + 5 s grace; client disconnect aborts; abort during `mkdtemp` now cancels (F2).
- Checked, no finding: SafePath rejects `..`/`.`/`\`/drive/leading `/`; `checkFiles` re-run in `zipEntries`; untrusted-data tag absent from all data; `renderTemplate` uses a replacer.
- Scanners: `npm audit` and `npm audit --omit=dev` -> 0 vulnerabilities; secret-pattern grep (JWT, `sk-ant-`, `sb_secret_`, `service_role`, AKIA, PEM) over scope -> 0 hits; risky-call grep (`shell: true`, `exec`, `eval`, `dangerously`, `bypassPermissions`) -> comments in `args.ts` only.
- Tests: `vitest run` on the scope test files -> 20 files, 386 tests passed.
- Repros: scratch scripts run with `tsx` and a fake spawn seam (no real Claude run).
- Skipped: gitleaks (not installed, install needed); real Claude runs (forbidden); raw body-size 413 (backlog per N7).

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| F2 | major | `bridge/src/claude/run.ts:runClaude` | DoS / cancel bypass | `runClaude({...,timeoutMs:1500,signal}, {spawn:fake})` then `ac.abort()` at once -> now spawned=0, `canceled` in 3 ms; test `run.test.ts` "an abort while the temp dir is being created" | done | fixed |
| F3 | minor | `bridge/src/prompts/generate.ts:pickTag` | DoS (CPU) | `untrustedData([{name:'intent',text:'user_data_0 … user_data_31999 user_data'}])` -> 1832 ms for 500 KB; quadratic | Collect `user_data_N` numbers in one regex pass, use max+1, or a random nonce tag | open |
| F4 | minor | `shared/generator/schemas.ts:Message` | Input limits | `TurnRequest.safeParse({…, history:[{…,payload:{message:'x'*2e7},at:'x'*2e7}]})` -> success | Bound `Message.at` and the serialized `payload` size (or total history size) | open |
| F5 | minor | `src/lib/export/layout.ts:exportName,zipEntries` | Zip-slip (defense in depth) | `zipEntries('skill','../../evil',{'SKILL.md':'x'})` -> entry `../../evil/SKILL.md` | Validate `name` with `KEBAB_CASE`, fall back to slug | open |

## Notes (not findings)
- F3 runs before `runs.register`, so it is not limited by one-run-per-session; only the token holder can send it (same trust as the host user).
- `--resume` accepts any local Claude session UUID; only the token holder can send it.
