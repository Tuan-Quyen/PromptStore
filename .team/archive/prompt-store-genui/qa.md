# QA report: prompt-store-genui (T2) · r1 · execution

Verdict: PASS (no blocking findings). 5 known minor findings still open; F1 and F3 confirmed by tests (`it.fails`).

## Evidence
- typecheck: 0 errors. lint: 0 errors, 4 react-refresh warnings (BridgeProgress x2, ClarifyQuestion, RefineChat).
- npm test (full): last run 84 files, 1281 passed + 9 expected-fail (7 builder it.fails, 2 QA probes). One earlier full run had 1 failure in src/main.test.tsx (timeout under parallel load with the builder session); 3 isolated reruns and 2 later full runs green. Not in scope; flaky under load.
- generator + router tests (13 files, 231 to 235 tests) run 5 times: green each time.

## RTM
| AC | Test | Result |
|---|---|---|
| AC29 | flow "Analyze creates the row..." | pass |
| AC30 | clarify/IdeaPage empty, 4001, no type | pass |
| AC31 | clarify/ClarifyStep render | pass |
| AC32 | flow round 2 resumes | pass |
| AC33 | ClarifyStep round 3; flow | pass |
| AC34 | ClarifyStep + flow Generate now | pass |
| AC35 | flow schema violation | pass |
| AC36/37 | ResultView, RefineChat, flow refine | pass |
| AC38/38a/E17 | SaveToStoreDialog (kinds, set one row, twice, busy) | pass |
| AC40 | flow cancel; RefineChat; result cancel | pass |
| AC46 (D7) | IdeaPage health, flow Continue disabled | pass |
| AC48 | flow load failure Retry; HistoryPage states | pass |
| AC53 | flow + router tests | pass |
| AC60 | HistoryPage order, 100-char cut, History link | pass |
| AC61 | qa: ready row opens result, error row opens last step with Retry; flow clarifying | pass (QA added) |
| AC62 | HistoryPage loading/empty/error | pass |
| AC63/E22 | HistoryPage delete flows | pass |
| AC64 | HistoryPage + qa non-uuid id: no DB read, no bridge call | pass |
| E12 | ClarifyStep + flow 0 questions | pass |
| E14 | flow expired session restart | pass |
| E15 | qa 409 session_busy via real bridge client; busy disable | pass (QA added) |
| E18 | flow stored unanswered message | pass |

## Findings (all non-blocking)
- F1 confirmed: `checkFiles('set',{a:5e6 chars,b})` returns ok (qa.test it.fails).
- F2 not tested (race), code read only; open.
- F3 confirmed: interrupted alert renders before autostart (MutationObserver, qa it.fails).
- F4 3/3 green, flake not reproduced; open.
- F5 confirmed: test name at generatorFlow.test.tsx:513 still says placeholder.

## Not run
- Live browser walkthrough (needs cloud Supabase, forbidden); live Claude smoke (optional, skipped).
- F2 race; focus and a11y by real screen reader; visual design check vs DESIGN.md.
