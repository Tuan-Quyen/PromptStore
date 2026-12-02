Verdict: PASS · r1 · not-run: live Claude CLI (resume across fresh cwd F6, --json-schema acceptance, 50-file generate, real grandchild tree of claude.exe), UI ACs of T12/T18-T20/T22-T24, AC36, AC58, AC60, AC62-64

# prompt-store-core — QA

> Owner: **team-qa**. Execution of PROM-T11, T13, T14, T15, T16, T17, T21 (tier T2). Logic level only: no real Claude run, no Supabase, no browser.
> Findings live in `.team/items/prompt-store.json`; referenced by ID. F3-F6 known; F7, F8 new (non-blocking, no ID yet).

## Scope and plan
- Tier: T2 — locked-down subprocess (AC44), kill-tree, 409/cancel state machine, persisted session recovery, zip layout of stored data.
- Planning: approved. The 6 pre-check spec findings are closed by architect decisions D1-D6, N1-N7 (2026-12-02), each now covered by a test below.
- ACs: AC23-25, 28, 29-35, 37, 38, 38a, 39, 40, 44, 45, 53, 55-57, 59, 61 · E1-E4, E12-E16, E18, E21 · scope out: AC26/27 (T12), AC36/AC58 (UI), AC60/62-64 (T22).
- Environments: Vitest `unit` (jsdom) and `bridge` (node) projects; Windows 11; fake env only; Claude never spawned; `spawn` and `killTree` seams, `node -e` stand-ins for argv and the process tree.
- Patched data: fake child outputs follow the spike's recorded shapes (`spike/claude-cli-spike.md`); they prove the bridge against that contract, never the CLI.
- Exit: every AC checked or in not-run · no open blocking finding · suite green · no skipped or weakened test.

## RTM
| Condition | Source | Ticket | Level · owner | Test (file::name) | Status |
|---|---|---|---|---|---|
| Parser defaults (`null` vs `""`), D1 cleared default renders empty and is not unfilled, bare cleared stays source | AC23-25, E1, E3, D1 | T11 | unit · qa | builder/template.qa.test.ts::D1 | pass |
| Values literal (`$&`, `$1`, `{{x}}`), prototype names, malformed stays literal | E2, E4 | T11 | unit · qa | builder/template.qa.test.ts::literal values | pass |
| Pathological input stays fast (`{{`x50000, 100k spaces, 16000 vars) | E5 (assumed 250 ms) | T11 | unit · qa | builder/template.qa.test.ts::performance | pass; `{{a|`x25000 takes 4.8 s (F7) |
| SafePath table (`.`/`..` segments, `./a.md`, unicode, NUL, 200/201) | E16, N3 | T13 | unit · qa | shared/generator/qa.files.test.ts::SafePath | pass |
| `checkFiles` reasons, folder prefix by folder not string, empty main (D4), set index never blank | AC38a, AC59, D4, N3 | T13 | unit · qa | shared/generator/qa.files.test.ts::reasons | pass |
| Non-string file value from stored jsonb makes `checkFiles` throw | AC59 | T13 | unit · qa | repro in F8 | fail (F8, non-blocking) |
| Duplicate path, `__proto__` keys, GenerationResult bounds, TurnRequest bounds, uuid-only claudeSessionId | E16, N1, N7 | T13 | unit · qa | shared/generator/qa.files.test.ts | pass |
| Argv round trip of both real JSON schemas and empty `--tools` value through a real node process | AC29, AC44 | T13, T14 | integration · qa | bridge/integration-generator.test.ts::argv through a real process | pass |
| Argv list, `--resume` only with uuid, forbidden flags absent, max turns 3 | AC44, N6 | T14 | unit · dev + e2e · qa | args.test.ts + integration-generator.test.ts::clarify | pass |
| Stdout assembly: multi-byte split, `exit` then late data then `close` | E13 | T14 | integration · qa | integration-generator.test.ts::multi-byte | pass |
| Failures never leak stderr/stdout; sync ENOENT throw; stdin EPIPE; exit 0 without output = 502 (N2); Zod fail = 422 | E13, N2 | T14, T16 | integration · qa | integration-generator.test.ts::E13, N2, EPIPE, ENOENT | pass |
| Unknown `--resume` = 410, restart with history spawns without `--resume` | E14 | T14, T16 | integration · qa | integration-generator.test.ts::E14 | pass |
| Resume across a different cwd (each run owns a fresh temp dir) | E14, AC32 | T14 | live · orchestrator | none possible offline | not run (F6) |
| Real process tree (parent + grandchild) killed by `killTree`, dead pid no throw | AC40, AC45 | T14 | integration · qa | integration-generator.test.ts::killTree real tree | pass (win32 path) |
| Cancel: tree killed, turn 499, `{canceled:true}` after settle, resubmit not 409; repeat cancels kill once; child never closes gives up | AC40, E15, D5 | T16 | integration · qa | integration-generator.test.ts::cancel | pass |
| Timeout via `createApp({claudeTimeoutMs})` = 504 and one kill; default 120000; timer cleared on success | AC45, D6 | T16 | integration · qa | integration-generator.test.ts::D6 | pass |
| Real socket: client drop kills the child and frees the session; bound to 127.0.0.1 | AC40, AC41 | T16 | integration · qa | integration-generator.test.ts::real socket | pass |
| Two concurrent same-session turns: one 409, one spawn; other session independent; guards first (no spawn) | E15, AC42, AC43 | T16 | integration · qa | integration-generator.test.ts::E15, guards | pass |
| N1: non-uuid claudeSessionId = 400 before spawn and registry entry | N1, AC44 | T16 | integration · qa | integration-generator.test.ts::N1 | pass |
| Prompt pins: language, ASCII path rule, kebab name, main file per kind, 0-4 questions, recommended, set/prompt file counts | N5, AC31, AC38, E12 | T15 | unit · qa | bridge/prompts/prompts.qa.test.ts | pass |
| Untrusted text verbatim once, collision-free tag, history notice, refine carries every file | AC37, E14 | T15 | unit · qa | bridge/prompts/prompts.qa.test.ts | pass |
| `untrustedData` on adversarial `user_data_n` text | AC37 | T15 | unit · qa | repro in F3 | known F3 (1.8 s for 500 KB) |
| Reload at any point equals live state; running/canceling/error reload as `interrupted` with same request, all steps | AC61, E18, D2, D3 | T17 | unit · qa | generator/tests/core/qa.machine.test.ts::reload | pass |
| Round cap, E12 at round 3, 4th clarify dropped on load, answer normalisation, restart history (no pending msg, cap 100), stale events, hostile messages | AC32-35, E12, E14, E15 | T17 | unit · qa | generator/tests/core/qa.machine.test.ts | pass |
| `runTurn`/`cancelTurn` status mapping, abort, wrong shape | AC35, AC40, E14, E15 | T17 | unit · dev | src/lib/bridge.test.ts | pass (dev, reviewed) |
| `api.ts` session writes (whole-array append, replace trailing user, status) | AC32, D3, E18 | T17 | unit · dev | generator/tests/core/api.test.ts | pass (dev, reviewed) |
| Slug: "Đánh giá" = danh-gia, NFKD, ligatures, 64 cut, emoji-only = kind | E21, N4 | T21 | unit · qa | lib/export/qa.export.test.ts::exportName | pass |
| Zip layout: skill under `<name>/`, others flat, exact keys, refusals, round trip Vietnamese + empty files, 50 x 100k | AC39, AC55-57, AC59 | T21 | unit · qa | lib/export/qa.export.test.ts | pass |
| `zipEntries` with an unsafe `name` | E16 | T21 | unit · qa | repro in F5 | known F5 |
| Mutation probe on `args.ts` | AC44 | T14 | scratch | not run | by construction only: dev test is one exact `toEqual` of the full list |

## Non-blocking and separate
- Pre-existing (not this item): `npm run typecheck` fails in `src/features/prompts/fakePromptsDb.ts:104` (unused `columns`) and `src/main.test.tsx` fails; both are the M2 session's files, not these tickets.
- F3 `pickTag` quadratic (1.8 s / 500 KB), F4 history `payload`/`at` unbounded, F5 `zipEntries` trusts `name`: open, minor, unchanged.
- F7 (new, minor): `variablePattern` is quadratic on many unclosed `{{a|`: 100 KB takes 4.8 s on the live preview thread.
- F8 (new, minor): `checkFiles` throws TypeError on a non-string file value (DB only checks `jsonb_typeof = object`), so export would throw instead of "Cannot export".
- Side effect: each run's fresh cwd leaves a new folder in `~/.claude/projects` (session transcripts are per cwd); never cleaned.

## Residual risk
- F6 (major, open, not testable offline): sessions are stored per cwd (`~/.claude/projects/<cwd>`), `run.ts` uses a new temp cwd per run, so `--resume` may answer "No conversation found" every round. ADR-0003 cites docs ("works from any directory"); the spike resumed from one dir only. The app would degrade to 410 then restart-with-history, not break.
- Unverified without a real run: `--json-schema` accepting the full Zod JSON Schema, 50-file generate under `--max-turns 3`, real claude.exe grandchildren, Linux/macOS group-kill path (seam only).

## Decision log
- 2026-12-02 · PASS at logic level; F6 stays an open risk resolved by the orchestrator's live smoke (2 runs, second with `--resume`) · no test can prove it offline
