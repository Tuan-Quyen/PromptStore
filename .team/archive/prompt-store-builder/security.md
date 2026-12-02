Verdict: PASS · r1

# prompt-store-builder — security

> **T2 only.** Below T2 security writes no file: verdict and findings go in its structured output. Owner: **team-security**. PASS = no open blocking finding. Never write secret values.
> Findings live in `.team/items/<slug>.json` (`F1`, `F2`…), each a failing test or repro with a title ≤ 8 words: reference them by ID, never renumber. Current truth only: rewrite in place.
> **Budget:** ≤ 60 lines, every line ≤ 300 characters, cells ≤ 25 words.

## Scope
- In scope: PROM-T12 — `src/features/builder/**` (api, hooks, model, BuilderPage, SaveAsNewDialog, TemplatePreview, VariableForm, index) and `src/app/router.tsx` `builderRoute` / `prompts/:id/build`; T11 template files excluded.
- Trust boundaries: `:id` route param → `usePrompt` query; user-typed variable values and title → preview DOM, clipboard, `prompts` insert; insert → Postgres RLS + CHECKs + same-owner composite FK; DB errors → toast; toast [Open] / Back → router.
- Insert: sends only kind, title, description, category_id, is_template=false, content, files, source_template_id; no `user_id` (DB default `auth.uid()`), RLS `prompts_insert` checks it; `prompts_source_template_fkey (source_template_id, user_id)` blocks cross-user template refs.
- id param: `isUuid(id)` gates the query (`BuilderPage.tsx:165-166`); invalid id renders "Prompt not found" with no request.
- XSS: no `dangerouslySetInnerHTML` / `innerHTML` / markdown in builder; preview, labels, defaults and title render as React text nodes; variable names limited to `[A-Za-z_][A-Za-z0-9_]*`, so `var-${name}` ids are safe.
- Clipboard: `CopyButton` writes the plain rendered string via `navigator.clipboard.writeText`; no HTML flavor.
- Errors: `toUserMessage` maps to fixed copy; FK/CHECK/unknown codes fall back to "Couldn't save prompt. Try again." — no DB detail leaks.
- Size limits: client `validateSave` (title ≤200 trimmed, content ≤100,000) mirrors DB CHECKs (`0001_init.sql:84-86`); DB is the backstop; field values unbounded client-side (self-only CPU cost, not a finding).
- Navigation: [Open] goes to `/prompts/${saved.id}` (DB-issued uuid); Back uses `navigate(-1)` only when `location.key !== 'default'` (in-app entry), else `/prompts` — no open redirect.
- Scanners: `npm audit` → found 0 vulnerabilities; `npm audit --omit=dev` → 0; `gitleaks`, `semgrep` → not available (not installed, not run).
- Skipped: live RLS/FK behaviour not exercised (no cloud Supabase calls per brief); verified by reading `supabase/migrations/0001_init.sql`.

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| F1 | minor | `src/features/builder/model.ts:55` | integrity (preview ≠ clipboard) | `npx tsx -e "import('./src/features/builder/model.ts').then(m=>console.log(JSON.stringify(m.toSegments('Hi {{__proto__}}',{['__proto__']:'Bob'}))))"` prints `Hi {{__proto__}}`, expected `Hi Bob` | Build `marked` with `Object.create(null)` (or a Map); no prototype pollution occurs today | open |
