Verdict: PASS · r1

# prompt-store-genui — security

> **T2 only.** Owner: **team-security**. PASS = no open blocking finding. Never write secret values.

## Scope
- In scope: `src/features/generator/{IdeaPage,ClarifyStep,ClarifyQuestion,BridgeProgress,ResultView,RefineChat,SaveToStoreDialog,SessionPage,HistoryPage,DeleteSessionDialog}.tsx`, `useGeneratorSession.ts`, `index.ts`, `keys.ts`; `src/app/router.tsx`; `src/features/prompts/api.ts:PromptInput`
- Trust boundaries: Claude output via bridge (`GenerationResult`, `ClarifyResponse`) -> React render; stored `generator_sessions.messages` jsonb -> `parseMessages`; route param `:sessionId` -> Supabase/bridge; edited files -> `prompts` insert; browser -> `/api` Vite proxy (token server-side, ADR-0002)
- Scanners: `npm audit` -> 0 vulnerabilities (prod and all); gitleaks, semgrep -> not available (need install), not run
- Skipped: live Supabase RLS and real bridge (brief: no cloud/real Claude calls); RLS read from `supabase/migrations/0001_init.sql` only

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| F1 | minor | `src/features/generator/SaveToStoreDialog.tsx:save` | Input limits | `checkFiles('set',{'a.md':'x'.repeat(5e6),'b.md':'y'})` -> `{ok:true}`; dialog inserts it; `prompts.files` has no DB size check | Reject any file over `CONTENT_MAX` (as `prompts/schema.ts` does) before insert and before REFINE | open |

## Checked, no finding
- XSS: all Claude/jsonb text (name, summary, questions, options, refine text, intent, paths) rendered as React text; no `dangerouslySetInnerHTML` in scope
- `MarkdownPreview`: probe with `javascript:`/`vbscript:`/`data:` links, reference-style JS link, raw `<script>`/`<img onerror>`, remote image -> none in DOM (`skipHtml`, default `urlTransform`, `img` replaced); links `target=_blank rel=noopener noreferrer`
- Paths: `GeneratedFile.path` is `SafePath` (ASCII segments, no `..`); `name` is kebab-case; preview chooses Markdown only by `.md`
- `:sessionId`: `getSession` rejects non-UUID before any DB call; writes and `cancelTurn` run only after a loaded row; `CancelRequest` schema-checked
- Bridge: relative `/api/*` only, no token or secret in client code, URLs or logs; `runTurn` validates `TurnRequest` before sending
- Save: `kind` comes from the stored row (DB check), `checkFiles` runs before insert, `user_id` from DB default + RLS insert check
- Delete/list: owner-only RLS on `generator_sessions` (select/update/delete `auth.uid() = user_id`)
- Redirects: `navigate` targets are constant or DB ids (`/prompts/${saved.id}`, `/generator/${session.id}`); `location.state` holds only `autostart: boolean`
- DoS: result bounded by schema (50 files x 100,000 chars); F1 covers user edits beyond that
- Known leftovers F3-F8 (prompt-store-core): not made worse; F1 edits can also reach stored refine payloads (F4 class), owner-only

## Decision log
- 2026-12-02 · F1 minor, non-blocking · owner-only self-inflicted size, no AC broken, single-admin app
