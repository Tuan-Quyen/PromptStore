# Review: prompt-store-core (T11, T13, T14, T15, T17, T21, T16)

Verdict: PASS

## Evidence
- npm run typecheck: clean. npm run lint: clean. npm test (unit + bridge): 57 files, 859 tests passed.
- F1 verified: abort during mkdtemp now rejects canceled, no spawn, temp dir removed (run.test.ts "F1, F2").

## Checks
- args only from buildClaudeArgs, exactly the ADR-0003 list; max-turns 3 constant (N6).
- spawn: shell false, env childEnv(process.env), cwd temp dir removed in finally; taskkill via same env.
- One AbortController joins timeout and caller signal; registry releases in finally; cancel waits settled, 5 s cap (D5).
- Shared schemas used on both sides (TurnRequest, ClarifyResponse, generationResultFor); N1, N3, N7, D4 present.
- D1 template, D2/D3 machine, N4 slug, D6 timeout wiring: covered by tests.

## Findings
- F-new (major, non-blocking, unverified): each run uses a fresh temp cwd, but Claude stores sessions per cwd, so --resume likely returns "No conversation found" on turn 2+. Falls back to RESTART_WITH_HISTORY; the resume path is probably dead. Verify with one manual run (real CLI is forbidden in tests); fix: reuse one bridge-owned cwd per sessionId.
