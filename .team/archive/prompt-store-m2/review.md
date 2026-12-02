Verdict: PASS · r3

# prompt-store-m2 — code review

> Owner: **team-code-reviewer**. Scope: PROM-T7..T10 (src/components new files, features/categories, features/prompts, lib/errors.ts, app/Layout.tsx, app/router.tsx). No git history: working tree reviewed directly.

## Findings
| ID | Severity | Blocking | Where | Test or repro | Fix direction | Status |
|---|---|---|---|---|---|---|
| F1 | major | no | `PromptEditor.tsx:133,178` | flow.qa F1 green | firstEntry state carried on replace | verified |
| F2 | major | no | `router.test.tsx:203` | waits for the replace navigation; 3 full runs green | none | verified |
| F3 | minor | no | `PromptEditor.tsx:~96` | flow.qa F3 green | effect resets deleted category id | verified |
| F4 | minor | no | `searchPattern.ts:11` | flow.qa F4, searchPattern.test green | `*` sent as `_`; over-match documented | verified |
| F5 | minor | no | `hooks.ts:37` | flow.qa F5 green | create seeds detail cache | verified |
| F6 | major | no | `PromptEditor.tsx:129-136` | `PromptEditorPage.test` "still guards edits made after a create" green; probe (removed) via /prompts/new and /prompts: dialog, Keep editing, Discard, clean Back all work | `leaving.current` reset right after navigate | verified |

## Checked
- Diff: working tree · ~60 source files · `npm run typecheck` exit 0, `npm run lint` exit 0, `npm test` 69 files / 1118 tests green (r3).
- Covered: ACs 9-12, 14-22a, 38a, 48-50 · E5-E11, E20 · seeding gated on RPC, names trimmed (dba F5), Other has no menu, mainContent invariants, optimistic star with last-click-wins, literal search escaping.
- PROM-T9 `staleTime: 30_000` in categories/hooks.ts: accepted; mutations use invalidateQueries, which ignores staleTime.
- No skipped, weakened or empty tests found.
- Needs security review: no (Markdown preview already drops raw HTML, remote images, javascript: URLs).
