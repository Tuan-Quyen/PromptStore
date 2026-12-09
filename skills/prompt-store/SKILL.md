---
name: prompt-store
description: Send a reusable prompt to the user's local Prompt Store app (inbox at http://localhost:4717/inbox). Use when the user asks to save, store or turn something into a prompt ("lưu thành prompt", "tạo prompt cho việc này", "đưa vào prompt store", "save this as a prompt").
---

# prompt-store — send prompts to the Prompt Store inbox

The Prompt Store app lives at `D:/code/AI/side-project/PromptStore`. Drafts go to its inbox; the user reviews and saves them in the app. You never write to Supabase directly.

## 1. Check the app is running

```
npm --prefix D:/code/AI/side-project/PromptStore run -s prompt:send -- --list
```

"cannot reach the app" → tell the user to run `npm run dev` in that folder (or start it if they agree), then retry. Do not start other servers.

## 2. Pick a mode

| Situation | Mode |
|---|---|
| The prompt should capture what happened in THIS session (a workflow that worked, corrections the user made, a brief) | **A — write it yourself** (you have the context) |
| The user gives only a short purpose ("a prompt for reviewing PRs") | **B — ask the bridge's Claude** |

### A — write the draft yourself

1. Write the prompt following the house style below.
2. Save a JSON file in your scratchpad (never in the user's repo):
   `{ "drafts": [ { "title": "...", "description": "...", "category": "Engineer", "isTemplate": true, "content": "..." } ] }`
3. Send it:
   `npm --prefix D:/code/AI/side-project/PromptStore run -s prompt:send -- --file "<absolute path to the json>"`

### B — ask the bridge's Claude

`npm --prefix D:/code/AI/side-project/PromptStore run -s prompt:send -- "<purpose, in the user's words plus key constraints>" --category <name>`

Takes up to ~2 minutes; run it in the foreground with a 200 s timeout.

## House style (mode A; the bridge applies the same rules in mode B)

- Sections `## Goal`, `## Context`, `## Task` (numbered), `## Constraints`, `## Output`; drop a section that adds nothing.
- Goal = one sentence. Each step or bullet ≤ 2 lines. No filler.
- Constraints are concrete and checkable (what not to touch, ask-before, never commit unless asked, no fabricated results).
- Output says exactly what to return (table, bullets, file path).
- Per-use parts become `{{snake_case}}` or `{{name|default}}` placeholders → `isTemplate: true`.
- Content in English; title (≤ 80 chars) and description (one sentence, ≤ 200 chars) in Vietnamese.
- Category: one of Engineer, Research, Marketing, Video, Writing, Other.
- Never put secrets, tokens, personal data or private paths from the session into the prompt; generalize them into placeholders.

## Report

One line per draft sent (title + category), then: "Mở http://localhost:4717/inbox để xem và Save."
