# Review r1 - prompt-store-builder (PROM-T12)

Verdict: PASS (no blocking findings)

## Evidence
- `npx vitest run --project unit src/features/builder src/app`: 8 files, 107 tests passed.
- `npx eslint src/features/builder src/app/router.tsx`: no output (clean).
- `npm run typecheck`: clean (tsc --noEmit, no errors).

## Known findings
none

## Findings
| id | title | severity | blocking | file:line | test / repro | AC |
|---|---|---|---|---|---|---|
| "" | Preview drops value of `__proto__` variable | low | no | src/features/builder/model.ts:56-59 | `toSegments('A {{__proto__}}', Object.fromEntries([['__proto__','x']]))` returns text `A {{__proto__}}` unmarked, Copy gives `A x`; `marked[name]=` hits the `__proto__` setter. Fix: build `marked` with `Object.create(null)` or `Object.defineProperty`. | AC24, AC26 |
| "" | Multi-file template copy saves empty files | low | no | src/features/builder/model.ts:35 | `toFromTemplateInput({kind:'skill', files:{'SKILL.md':'x'}, ...}, 't', 'r').files` is `{}`: export reports "SKILL.md is missing". Only reachable for a manually flagged non-prompt template (editor and generator never set it). Ignore or hide Save for such kinds. | AC27 (design D9) |

## Checked and fine
- AC23-AC28, E1-E4 covered by BuilderPage/model/route tests; states, Retry, not-found, Mark as template (kind prompt only), focus-trapped dialog with Esc, 2-pane lg layout.
- Developer's design decisions do not break an AC.
- Same cache effects as the prompts create/update hooks; insert includes `source_template_id`, same-owner FK holds.
