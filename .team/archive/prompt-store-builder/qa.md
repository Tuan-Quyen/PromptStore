Verdict: PASS · r1 · not-run: AC50/AC49 inside the real app shell (sidebar) in a browser; AC48 skeleton visual; dark theme; real Supabase (RLS, FK) behaviour

# prompt-store-builder — QA

## Scope and plan
- Tier: T2 — new page that writes rows (Save as new) and parses user-controlled template text.
- Planning: approved
- ACs: PROM-AC23..AC28, AC48 (builder), AC49, AC50, AC53 (builder flow), E1..E4 · scope out: generator, editor, list
- Environments, data, tools: Vitest + RTL over the real route table, shell and Providers; patched data at `supabase.from` (`src/features/prompts/qaHarness.tsx`, `fakePromptsDb.ts`); live check on a scratch Vite harness (stub supabase, no env, no network).
- Exit: every AC checked · no open blocking finding · suite green · no skipped or weakened test

## RTM
| Condition | Source | Ticket | Level · owner | Test (file::name / preview step) | Status |
|---|---|---|---|---|---|
| Defaults prefilled, empty var empty, preview shows source placeholder | AC23 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC23/24/25/26 | pass |
| Preview updates live | AC24 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC23/24/25/26 | pass |
| Warning by name, highlight, Copy and Save allowed; cleared default not unfilled | AC25 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC25 Copy; template.qa.test.ts | pass |
| Copy puts rendered text, toast Copied; denied clipboard errors | AC26 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC23/24/25/26, denied clipboard | pass |
| Save as new: content, is_template false, source id, category, title | AC27 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC27 payload, no category, double submit, over limit | pass |
| No variables message, preview = content | AC28 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC28 | pass |
| Loading, error with Retry, not found, not a template | AC48 | PROM-T12 | integ · qa | builder.qa.test.tsx::AC48 Retry, Mark as template, non-prompt kind | pass |
| Keyboard order, dialog trap and Esc, focus ring | AC49 | PROM-T12 | integ + live · qa | builder.qa.test.tsx::Tab walks, dialog traps; live Tab ring | pass (N2 non-blocking) |
| Two panes 1024..1920, no horizontal scroll | AC50 | PROM-T12 | live + static · qa | scratch harness at 1024 and 1920; builder.qa.test.tsx::AC50 | pass (shell not in harness) |
| Variable syntax, malformed, repeats, literal values | E1..E4 | PROM-T11 | unit + integ · qa | template.qa.test.ts; builder.qa.test.tsx::E1/E3 | pass |
| Back, id change resets values | edge | PROM-T12 | integ · qa | builder.qa.test.tsx::Back x2, moving between URLs | pass |
| Preview equals Copy for `__proto__`, U+E000, spaced placeholder | AC24/AC26 | PROM-T12 | unit · qa | known.qa.test.ts (F1, N1) | fail (non-blocking) |
| Multi-file template copy keeps files | AC27 | PROM-T12 | unit · qa | known.qa.test.ts (F2) | fail (non-blocking) |
| Dialog returns focus to opener | AC49 / DESIGN.md | PROM-T12 | integ · qa | focus.qa.test.tsx (N2) | fail (non-blocking) |

## Non-blocking and separate
- Open findings are run with `QA_KNOWN=1` (red repro); by default they use `it.fails`, so the suite stays green and flips red when a fix lands: drop `.fails` then.
- Pre-existing (not this item): generator lint warnings (react-refresh, 4); `src/main.test.tsx` flaky under load (did not fail this run).
- Enhancements / out of scope: Copy is disabled with no hint when the filled text is whitespace only.

## Residual risk
- Shell sidebar narrows the content area: not measured in a browser; panes follow viewport width (`lg`), so each pane is narrower than the harness showed.
- DB constraints (RLS, FK on `source_template_id`) are faked.

## Decision log
- 2026-12-02 · new findings carry no id until the item JSON is updated · main session imports them
