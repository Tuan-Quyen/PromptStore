# ADR 0001 — Stack fixed by the user

Status: accepted · Date: 2026-12-02 · Item: prompt-store

> Owner: **team-architect**. File: `.team/adr/ADR-0001-stack.md`.

## Context
- The user named the full stack in the request (`.team/archive/prompt-store/requirements/prompt-store.md` § Source, verbatim 2026-12-02); it is not open for re-proposal.
- Local-only, single admin, no deploy; Windows dev machine; repo is greenfield.

## Decision
- Frontend: React, TypeScript strict, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), shadcn/ui, React Router, TanStack Query, React Hook Form, Zod, Lucide React.
- Data/auth: Supabase cloud (Auth email/password, Postgres, RLS).
- Bridge: Node.js + Hono (`@hono/node-server`) calling the Claude Code CLI headless.
- Tests: Vitest + React Testing Library. Dev: one `npm run dev` running Vite and the bridge via `concurrently`.

## Alternatives
| Option | Why not |
|---|---|
| Any other stack | User decision; out of the architect's remit |

## Consequences
- Zod 4 assumed, so `z.toJSONSchema()` derives `--json-schema` from the schema the app validates with (Zod docs: json-schema.mdx).
- With Zod 3 the developer would need `zod-to-json-schema` (`unverified` which major gets installed).
- Tailwind v4 means shadcn theme tokens are written in OKLCH CSS variables (DESIGN.md "OKLCH for v4"), no `tailwind.config`.
- shadcn/ui on Tailwind v4 needs the `@/*` alias in `tsconfig` and `vite.config` (shadcn docs: installation/vite).
- The bridge runs TypeScript directly via a dev runner (e.g. `tsx`); no build step, consistent with no-deploy.
