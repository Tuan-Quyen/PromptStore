Verdict: PASS · r1 · not-run: live UI check (browser, real Supabase login), `npm run dev` start (AC51 runtime), `npm run test:live`

# prompt-store-finish — QA

> **T2 only.** Owner: **team-qa**.
> Findings: F1, F2 (known, both non-blocking). No new finding.

## Scope and plan
- Tier: T2 — user-facing download of model/DB-produced paths and content (zip-slip class), plus a public-repo README/env file.
- Planning: approved
- ACs: PROM-AC39, AC55-AC59, AC23 (FL6), AC51-AC53 · scope out: AC60-64 (history, covered by an earlier item)
- Environments, data, tools: Vitest + RTL, jsdom; real route table + `qaHarness`; patched data at the `supabase.from` boundary (table fakes), bridge `fetch` faked; zip read back with fflate.
- Exit: every AC checked · no open blocking finding · suite green · no skipped or weakened test

## RTM
| Condition | Source | Ticket | Level · owner | Test (file::name) | Status |
|---|---|---|---|---|---|
| Generator skill/plugin/mcp/set export, exact paths | AC39 | T23 | integration · qa | generator/tests/qa/export.qa.test.tsx::skill, plugin, mcp, set | pass |
| Generator exports edited content, no bridge call | AC39 | T23 | integration · qa | export.qa.test.tsx::exports the CURRENT edited content | pass |
| Generator prompt: no Export | AC39, AC57 | T23 | integration · qa | export.qa.test.tsx::prompt | pass |
| Editor skill sql-review.zip exact entries | AC55 | T23 | integration · dev | prompts/tests/export/ExportInEditor.test.tsx::skill "SQL Review" | pass |
| Editor plugin/mcp/set at root, valid JSON | AC56, AC57 | T23 | integration · dev | ExportInEditor.test.tsx::plugin, mcp, set | pass |
| Dirty files/title disables, hint, Save re-enables | AC58 | T23 | integration · dev | ExportInEditor.test.tsx::dirty file, dirty title | pass |
| Rename + Save + Export uses new slug (Đ/accents) | AC55, AC58 | T23 | integration · qa | prompts/tests/export/exportRename.qa.test.tsx | pass |
| Unsafe path / bad JSON / missing main: toast, no download, no request | AC59 | T23 | integration · dev+qa | ExportInEditor.test.tsx::AC59 x3; export.qa.test.tsx::invalid JSON | pass |
| Zip layout, name slug, round trip, anchor cleanup | AC39, AC55-57 | T23 | unit/integration · qa | src/lib/export/qa.export.test.ts | pass |
| Open in Builder: chips, link, prefilled tone=formal | AC23 | T25 | integration · dev | prompts/tests/builderLink/BuilderLink.test.tsx::template | pass |
| Open in Builder dirty: disabled + "Save first" | FL6 | T25 | integration · dev | BuilderLink.test.tsx::dirty, turning switch on | pass |
| New prompt / multi-file: no entry | FL6, R7 | T25 | integration · dev | BuilderLink.test.tsx::new unsaved, multi-file | pass |
| README (VN): Supabase setup, CLI install, run | AC52 | T24 | static · qa | README.md §1-4 vs .env.example, vite.config.ts, package.json | pass |
| `.env.example` names only; `.gitignore` covers `.env`, `.env*.local` | AC52 | T24 | command · qa | `git check-ignore -v .env .env.local .env.production` -> ignored; assignments blank | pass |
| `npm run dev` = concurrently vite + bridge, `/api` proxy | AC51 | T24 | static · qa | package.json `dev`, vite.config.ts proxy/strictPort | pass (static); runtime not run |
| `npm test` covers parser, favorite, auth/CRUD/builder, generator flow + Zod | AC53 | T24 | suite · qa | `npm test`: 90 files, 1316 pass + 10 expected fail | pass |
| F1 `__proto__` path dropped from zip | known | T23 | unit · qa | src/lib/export/zip.proto.qa.test.ts (`it.fails`) | failing (expected) |
| F2 example BRIDGE_TOKEN looks real | known | T24 | command · qa | `grep -cE "^# Example: BRIDGE_TOKEN=[0-9a-f]{64}$" .env.example` -> 1 | failing |

## Non-blocking and separate
- F1 minor: `src/lib/export/zip.ts:6` `data` is a plain object; key `__proto__` drops the file (fflate then emits junk `0/ 1/ 2/` folders). Needs a user-chosen file named `__proto__`; reachable only for kind=set (skill/plugin/mcp need fixed main files, set has none).
- F2 minor: `.env.example:40` 64-hex example token reads like a real secret; use a placeholder.
- AC58 wording: Export is disabled on any dirty field (also category/description), not only files/title; stricter than spec, harmless (review.md note).
- README says default categories are created "at first login"; code seeds once per session on first authenticated load (review.md note).
- Pre-existing: 4 react-refresh lint warnings in generator components; `src/main.test.tsx` occasional flake (passed 2/2 reruns).

## Residual risk
- Live browser behaviour unverified: real download dialog and file name in a browser, Radix focus/hint layout at 375 and 1280 px, real Supabase save-then-export.
- jsdom fakes `URL.createObjectURL` and `a.click`; the Blob bytes are checked by fflate, but a browser could still treat the file name differently (names are `[a-z0-9-]` slugs, so low risk).

## Decision log
- 2026-12-02 · an accidental `npx vitest run` (all projects) started the `live` project once; it attempted a Supabase sign-in and failed with "fetch failed" (no data read or written, `.env` never opened); afterwards only `npm test` / `--project unit` · slip, disclosed
