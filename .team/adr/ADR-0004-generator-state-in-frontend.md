# ADR 0004 — Generator session state is written by the frontend; the bridge is stateless

Status: accepted · Date: 2026-12-02 · Item: prompt-store

> Owner: **team-architect**. File: `.team/adr/ADR-0004-generator-state-in-frontend.md`. Schemas: `.team/ARCHITECTURE.md` § Generator model.

## Context
- `generator_sessions` (intent, output_type, status, messages jsonb, claude_session_id) must survive a bridge restart (PROM-E18) and obey RLS (PROM-AC8).
- The bridge holds no Supabase credentials; a service-role key bypasses RLS, a forwarded user JWT needs verification.
- Clarify/result payloads must be validated in one place and also feed Claude's `--json-schema` (PROM-AC29, AC35).

## Decision
- The frontend creates and updates `generator_sessions` via supabase-js with the user's session (RLS applies).
- The bridge only runs Claude turns and returns `{ claudeSessionId, data }`; its only state is the in-memory run map (409, cancel).
- Zod schemas live once in `shared/generator/`, imported by `src/` and `bridge/`.
- The bridge derives JSON Schema with `z.toJSONSchema` and validates `structured_output` with the Zod schema before replying.

## Alternatives
| Option | Why not |
|---|---|
| Bridge writes with the service-role key | Secret with RLS bypass on the machine; bridge must also know the user id |
| Bridge writes with a forwarded user JWT | JWT forwarding + Supabase client in the bridge for no user-visible gain |
| Sessions only in browser memory | Fails PROM-E18 and AC32 "messages persisted" |

## Consequences
- Good: the bridge stays a thin, credential-free process runner; future connectors reuse the shape.
- Bad: closing the tab mid-run loses that turn's reply; the row stays at the previous step until retried. Acceptable for one user.
- `shared/` needs a path alias usable by Vite, Vitest and the bridge runner.
