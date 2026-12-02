Verdict: FAIL · r1

# library-catalog — code review

> **T2 only.** Owner: **team-code-reviewer**. PASS = no open blocking finding.
> Findings get IDs `F<n>` in `.team/items/library-catalog.json` (assigned by the orchestrator); rows below are unnumbered until then.
> **Budget:** ≤ 60 lines, every line ≤ 300 characters, cells ≤ 25 words.

## Findings
| ID | Severity | Blocking | Where | Test or repro | Fix direction | Status |
|---|---|---|---|---|---|---|
| new | major | yes | `src/features/builder/BuilderPage.tsx:108` | `grep -n "copiedMessage\|useMissingRefs" src/features/builder/BuilderPage.tsx` prints nothing; Builder Copy toast is always "Copied" | Pass `message={copiedMessage(countMissing(row.refs, library.data))}` to CopyButton (design step 10, AC32 RTM row); add test | open |
| new | minor | no | `bridge/src/routes/library.ts:15` | two concurrent GETs call `scan()` twice; design § Contracts says single-flight (E11) | Share one in-flight scan promise in the route | open |
| new | minor | no | `src/features/library/LibraryPage.tsx:46` | scan with 2001 files gives `truncated` and the Alert says "Stopped at 500 items. Too many items." | Word the truncated notice generically | open |

## Checked
- Diff: working tree (no commits) · LIB-T1..T14 files; `npm test` 97 files, 1599 pass + 7 expected-fail; `tsc --noEmit` exit 0; `eslint .` 0 errors, 4 warnings
- Covered: does what was asked · correctness · contracts (shared/bridge/RPC/client) · tests (none skipped or weakened) · design fit · readability
- Good: scanner is projection-only, path-confined, junction-tested on Windows; one total-order dedupe comparator; sync keep scopes match the SQL mapping; kind/zip removal grep is clean
- Not run: `rls.live.test.ts`, 0002 up/down/up (no scratch Postgres, hard rule: no live Supabase); migration reviewed statically only, no defect found
- Needs security review: yes — scan route and secret projection (security reviews in parallel)
