Verdict: PASS · r1

# prompt-store-genui — code review

## Findings
| ID | Severity | Blocking | Where | Test or repro | Fix direction | Status |
|---|---|---|---|---|---|---|
| "" | minor | no | `useGeneratorSession.ts:183-196` | none (disclosed limit): cancel while the assistant `appendMessage` is in flight leaves a stored pair the UI never shows | After the write, if aborted, dispatch TURN_OK anyway or drop the pair; or accept and document | open |
| "" | minor | no | `SessionPage.tsx:136` | none: first ready render of an autostart session shows the "interrupted" alert until the autostart effect runs [assumed, not observed] | Skip the alert while `autostart` is set and no turn has started | open |
| "" | minor | no | `router.test.tsx:112` | `npx vitest run src/app/router.test.tsx` (3/3 green) | `await heading()` can match the previous page H1; use `findByRole` + `waitFor` on the text | open |
| "" | minor | no | `generatorFlow.test.tsx:513` | none | Test name still says "keeps its placeholder until PROM-T22"; rename | open |

## Checked
- Diff: working tree (untracked repo) · files: generator UI + tests, router, prompts/api
- Evidence: typecheck 0; lint 0 errors, 4 react-refresh warnings; `npm test` 83 files, 1277 passed + 7 expected fail (builder); generator and router tests 3 runs, 231 passed each
- Covered: AC29-AC40, AC46, AC48, AC60-AC64, E12-E15, E17, E18, E22 · run-once per turn, StrictMode, abort/cancel order, valid-prefix writes, D3 statuses, save row shape, history focus
- Needs security review: no new surface beyond the parallel security run
