Verdict: PASS · r2

# prompt-store-m2 — security

> **T2 only.** Owner: **team-security**. PASS = no open blocking finding. Never write secret values.
> Findings live in `.team/items/prompt-store.json`; none raised this round.

## Scope
- In scope: M2 (PROM-T7..T10) `src/components` (CopyButton, EmptyState, ErrorState, FavoriteToggle, FileTree, KindBadge, MarkdownPreview), `src/features/categories`, `src/features/prompts`, `src/lib/errors.ts`, `src/app/Layout.tsx`, `src/app/router.tsx`; `0001_init.sql` read only (tables, RLS, RPC, triggers).
- Trust boundaries: stored prompt/file/category text (later also Claude-generated) → React DOM and Markdown preview; URL query (`q`, `category`, `view`, `:id`) → PostgREST filters; browser → Supabase (anon key + user JWT, RLS owner-only); Supabase errors → toasts/alerts; app → clipboard.
- Scanners: `npm audit` and `npm audit --omit=dev` → 0 vulnerabilities; secret-pattern grep (JWT, `sb_secret_`, `service_role`, `sk-ant-`, AKIA, PEM, `*.supabase.co`) over the M2 paths → no hit; gitleaks / trufflehog not installed (install needed) → not run.
- XSS probe (scratch script, react-markdown + remark-gfm with the app's `skipHtml` and default `urlTransform`, 16 payloads): `javascript:` (mixed case, entity-encoded, leading spaces, reference-style, autolink), `data:`, `vbscript:` → `href=""`; raw `<img onerror>`, `<svg onload>`, `<a href=javascript:>` → dropped; fence info-string quote → escaped in `class`. `img` override renders alt text only (no remote load); links `rel="noopener noreferrer"`.
- Code review: no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `window.open` in scope; all user text rendered as React text nodes (card, chips, dialogs, FileTree paths, aria-labels).
- Injection: `q` goes only to `.ilike('search_text', toIlike(q))` (one filter value, never inside `or()`), `%`, `_`, `\` escaped; `category` reaches `.eq` only after it matches a loaded category (gate in `PromptListPage`); editor `:id` must pass `isUuid` before `get`; new-prompt `?category` checked against the loaded list.
- Authz / RLS reliance: client never sends `user_id`, `is_system`, `id`, timestamps or `search_text`; `toUpdatePatch` whitelists title, description, category_id, is_template, content, files; `create` forces kind `prompt`. DB backs it: owner-only RLS `to authenticated`, `user_id default auth.uid()` + `with check`, same-owner composite FKs block cross-tenant `category_id`, protect trigger refuses client `is_system` insert and Other delete/rename.
- Seed RPC: SECURITY DEFINER, `search_path = ''`, writes only `auth.uid()` rows, no-op when null, execute revoked from `public, anon`; client calls it only behind `RequireAdmin` (hook used by `Layout` children only).
- Error leakage: every toast/alert uses fixed copy or `toUserMessage` (reads `code/status/message` but returns only mapped strings); `errors.test.ts::never leaks raw database text` passes; delete/save failures show fixed copy.
- Clipboard: `navigator.clipboard.writeText` of the user's own stored/typed text on click only; no read; denial handled with a fixed toast.
- Prototype keys: `mainContent` uses `Object.hasOwn`; `Object.fromEntries` defines own props, so a `__proto__` file path cannot pollute.
- Tests run: `npx vitest run --project unit` on MarkdownPreview, errors, CopyButton, searchPattern, editorModel, categories schema → 6 files, 58 tests passed.
- Fix round 1 delta (r2): `toIlike` escapes `\`, `%`, `_` in one pass then maps `*` to `_` (PostgREST has no `*` escape): over-match by one char only, no filter-syntax break, value still one `.ilike` filter; `PromptEditor` Back uses `navigate(-1)` only when `location.key !== 'default'` and no `firstEntry` state, so history −1 is always an in-app pushState entry (no URL from input, no open redirect); `history.state` (`firstEntry`, `keepEditor`) is same-origin only and gates only remount/back behaviour; `useCreatePrompt`/`useUpdatePrompt` seed `promptKeys.detail` with the server-returned row (own RLS-scoped data, `gcTime: 0`); `router.test.tsx` test-only.
- Tests run (r2): `npx vitest run` searchPattern, PromptEditorPage, router → 3 files, 98 tests passed (re-run 2026-12-02); `npm audit` → 0 vulnerabilities; sink grep (`dangerouslySetInnerHTML`, `innerHTML`, `eval(`, `window.open`, secret prefixes) over `src/features/prompts` → no hit (`router.test.tsx` test cleanup `innerHTML = ''` only).
- Skipped: live RLS / trigger behaviour (`npm run test:live`, cloud Supabase: forbidden); export zip paths (M5); generator args (M4).

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| none | – | – | – | – | – | – |

## Notes (not findings)
- Hardening: `QueryClient` is not cleared on sign-out (`src/app/providers.tsx`, `AuthProvider.signOut`); prompt data stays in tab memory until reload. Not reachable by another account (admin gate renders nothing for it); consider `queryClient.clear()` on sign-out.
- `*` in search: now sent as `_` (`src/features/prompts/searchPattern.ts:toIlike`); documented one-char over-match, not a security issue.
- `q` is stored in the URL and browser history by design (PROM-AC18); avoid pasting secrets in search.
