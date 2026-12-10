# generator-split-generate-prompt — system design

Status: built (approved 2026-12-10)

> Story GSPLIT. Design agreed in chat 2026-12-10 (P1 chon-library-item → P2 viet-prompt-spec → P3 dong-goi-ket-qua). User 2026-12-10: "Chỉ tách và tổ chức lại, không thêm tính năng mới." ADR-0020 records the session choice.

## Approach
- Step `generate` keeps its HTTP contract (`POST /api/generator/turn` → `{ claudeSessionId, data: PromptResult }`, same errors). Inside the route, one `claude -p` call becomes up to three sequential calls through the same `runner` (`routes/generator.ts:GeneratorRouteDeps.runner`), each with its own prompt and `--json-schema`.
- The bridge passes data between calls explicitly (P1 output → P2, P2 output + P1 note/missing → P3); P2 and P3 never see the Library list or each other's session.
- Only P1 touches the user's Claude session (`--resume`), because only P1 needs the Library block a resumed session holds (GLEAN-AC9) and the frontend marks the returned session as holding the Library (`src/features/generator/libraryDigest.ts:markSent`). P2 and P3 are fresh, throw-away sessions.
- Refine is untouched: one call, byte-identical prompt. The pieces it imports move verbatim from `prompts/generate.ts` to a new `prompts/shared.ts`.
- Trade-off chosen: isolation of P2/P3 (focused prompts, no 500-item list in the body writer's context) over session continuity in P2. Cost: up to 3 Claude processes per generate (latency ≈ sum of three calls); a legacy pre-GNOCL session that still holds clarify answers in its Claude session loses them for P2 (see Risks).

## Components and files
| Area | Files | Change |
|---|---|---|
| shared | `shared/generator/schemas.ts`, `shared/generator/jsonSchema.ts` (+ `shared/generator/index.ts` if it re-exports by name, `unverified`) | add `LibraryChoice`, `PromptSpec` Zod schemas and `libraryChoiceJsonSchema`, `promptSpecJsonSchema` via `jsonSchema.ts:toPlain` |
| bridge prompts | `bridge/src/prompts/shared.ts` (new) | moved verbatim from `generate.ts`: `OUTPUT_LANGUAGE_RULE`, `LIMITS`, `DataBlock`, `untrustedData`, `historyBlock`, `HISTORY_NOTICE`, `libraryBlock`, `LIBRARY_NOTICE`, `LIBRARY_RESUMED_NOTICE`, `LIBRARY_EMPTIED_NOTICE`, `libraryNotice`, `categoriesBlock`, `CATEGORIES_NOTICE`, `FOCUS_RULE`, `resultRules`, `OUTPUT_ONLY_RULE`, `section` |
| bridge prompts | `bridge/src/prompts/refine.ts` | import path `./generate` → `./shared`; nothing else |
| bridge prompts | `bridge/src/prompts/generate.ts`, `index.ts` | `buildGeneratePrompt` removed; add `buildChoosePrompt` (P1), `buildSpecPrompt` (P2), `buildPackagePrompt` (P3) and their rule texts |
| bridge route | `bridge/src/routes/generator.ts` | `plan()` keeps refine; generate goes through a private `runGenerate()` chain |
| tests | `bridge/src/prompts/{generate,refine,prompts.qa,library.qa}.test.ts`, `bridge/src/routes/generator.test.ts`, `bridge/src/integration-generator.test.ts`, new `bridge/src/test/chainRunner.ts` | see Implementation plan |
| frontend, DB | none | HTTP contract and stored messages unchanged |

## Contracts
### Call chain (route, step `generate`)
| Call | Runs when | `--resume` | `--json-schema` | Validated with |
|---|---|---|---|---|
| P1 chon-library-item | `libraryItems.length > 0` or `libraryResumed` (as computed in `plan()`) | `req.claudeSessionId` if set | `libraryChoiceJsonSchema` | `LibraryChoice` |
| P2 viet-prompt-spec | always | never | `promptSpecJsonSchema` | `PromptSpec` |
| P3 dong-goi-ket-qua | always | never | `generationJsonSchema` (unchanged) | `PromptResult` (unchanged) |
- Skipped P1 (empty Library on a first turn, or `libraryEmptied`) = choice `null`; no item can be referenced, which is what `LIBRARY_EMPTIED_NOTICE` asked for.
- Response `claudeSessionId` = P1's session id when P1 ran, else P2's. Response `data` = P3's validated `PromptResult`.
- All calls share `run.controller.signal`, `bin`, `CLAUDE_MAX_TURNS`; `timeoutMs` = `getTimeoutMs()` read once per turn and applied per call (as `runClaude` defines it today). Each next call starts only after the previous one validated.
- No streaming or progress events (the route does not stream today); the frontend still shows one "generating" state.

### Errors (surface unchanged: same codes, statuses, fixed messages)
| Where | Cause | Response |
|---|---|---|
| any call | `ClaudeError` (`canceled` 499, `timeout` 504, `claude_unavailable` 503, `claude_failed` 502) | same mapping as today; later calls not started |
| P1 only | `session_expired` 410 (only P1 resumes) | frontend restarts with history (E14), unchanged |
| P1 / P2 / P3 | `structured_output` fails its Zod schema | 422 `schema_violation` "Unexpected response from Claude" |
| route | any other throw | 502 `claude_failed`, fixed text (PROM-E13) |
- Registry: one `runs.register` for the whole chain, released in `finally` after the last call; cancel aborts the running call and no later call spawns (`runClaude` throws `canceled` on an aborted signal at entry).

### Schemas (`shared/generator/schemas.ts`, bridge-internal, keys required, nullable not optional)
- `LibraryChoice` = `{ items: { reference: string, narrowing: string|null, item_description: string|null }[], missing_items: string[], note: string|null }`; `items` ≤ 20, [] = none (old prompt let a multi-stage idea use several items). Bounds generous: strings 1..`MAX_INTENT`, `missing_items` ≤ 20. `""` reads as null and `""` list entries (or an item with `""` reference) are dropped, in `LibraryChoice` and `PromptSpec.assumptions`; JSON schema keeps `minLength` 1.
- `PromptSpec` = `{ prompt_body: string 1..MAX_FILE_CONTENT, assumptions: string[] (≤ 20, each 1..MAX_MESSAGE) }`.
- No cross-field checks (e.g. narrowing without reference) and no check that `reference` exists in the Library: both would be new behaviour.

### Prompt builders (`bridge/src/prompts/generate.ts`, pure)
| Builder | Input | Data blocks (one `untrustedData` call each, own tag) |
|---|---|---|
| `buildChoosePrompt` | `intent`, `libraryItems?`, `libraryResumed?` | `intent`, `library_items` (or `LIBRARY_RESUMED_NOTICE` line when resumed without items) |
| `buildSpecPrompt` | `intent`, `history?`, `choice: LibraryChoice \| null` | `history` (E14), `intent`, `library_choice` (JSON of `items`, `missing_items`; absent when `null`) |
| `buildPackagePrompt` | `spec: PromptSpec`, `choice: LibraryChoice \| null`, `categories?` | `prompt_body` (raw text), `assumptions` (JSON), `library_choice` (JSON of `note`, `missing_items`; absent when `null`), `categories` |
- Model output passed on (P1 JSON, P2 body) is wrapped as untrusted data like user text: it derives from user data.
- Each prompt: preamble names `step "generate"` and its part (`part 1 of 3: chon-library-item` …), then `## Task`, `## Output rules`, `## Data` (notice + blocks), `## Reminder` ending with `OUTPUT_ONLY_RULE` — the layout of today's builder.

### Rule placement (every rule of the old prompt, by ID; the test table uses these IDs)
- P1: L1 whole Library + argument_hint for arguments · L2 pick only on a clear match; L2b several could fit the same job or very short idea → none, reason in `note` · L3 a covering item → an `items` entry with `reference` with arguments per argument_hint; L3b a multi-stage idea may add one item per stage, in stage order · L6 partial fit → one `narrowing` line on that item · L7 `reference` = the item's "reference" text, character for character · L8 never invent an item, never one not in the block · L9a idea names a command/skill not in the block → `missing_items` · L10 a block replaces any earlier one · L11 resumed note · `item_description` = the chosen item's description · U · J.
- P2: G1 single prompt, never a skill/MCP config/plugin, mention only the chosen item · G2 the intent is the only input, no questions · G3 sensible assumptions → `assumptions` only when they change the output, never in the body · G4 `HISTORY_NOTICE` · F1 sections Mục tiêu, Bối cảnh, Yêu cầu, Ràng buộc, Đầu ra, `"## Giai đoạn N: <tên>"` the only other heading · F2 line 1 = `reference` of the item covering the main job (+ its `narrowing` line); in a multi-stage idea each stage block opens with its item's `reference`; cite only `items` · F3 section contents, ≤ 5 Yêu cầu bullets, grounded additions only (idea, domain, `item_description`) · L5 never copy `item_description` into Yêu cầu · L4/F7 never restate or extend the item's process, checks, formats · F4 Ràng buộc: stated limits, no invented stop points, failure branches, approval gates · F5 omit empty sections · F6 what/why/done/limits, no how-to when an item owns the process · F8 400–1000 characters (multi-stage ≈ 1500) · O6/F9 `{{variable}}` placeholders, ≤ 4, each once, `|default` only when given · L9b each missing item → plain words, no stop or failure branch · O7 `OUTPUT_LANGUAGE_RULE` · U · J.
- P3: O1 name kebab 1–`LIMITS.name` · O2/F10 summary 1–`LIMITS.summary` characters and ≤ 3 short sentences, what it is and how to use it, in Vietnamese; includes the assumptions, `note`, and "not in the Library" per missing item (L2c, L9c, G3b) · C1 `CATEGORIES_NOTICE` · O3 exactly 1 file `{path, content}`, content = `prompt_body` verbatim, non-empty, ≤ `LIMITS.fileContent` · O4 path rules · O5 a ".json" file must be valid JSON · O7 `OUTPUT_LANGUAGE_RULE` · never change `prompt_body` · U · J.
- U = untrusted-data notice, J = `OUTPUT_ONLY_RULE`: all three. Old duplicates 1–6 (agreed design) are each stated once in their owner step; 7 kept in P3.
- Wording: keep the old sentence verbatim where it still fits its step; reword only where a step boundary changes the target (e.g. "say so in the summary" → "say why in note").
- `LIBRARY_EMPTIED_NOTICE` (L12) has no prompt home: the emptied case skips P1 and returns a fresh session, so no earlier block is reachable.

## Data and migrations
none

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Latency ≈ 3 calls; a slow chain could look hung | longer wait on generate | per-call timeout (no new 504s); Cancel works at any point; live check records the time |
| Legacy pre-GNOCL session resumed for generate: clarify answers live only in its Claude session, P2 does not see them | body may ignore those answers | accepted: only sessions saved before GNOCL and never generated; after E14 the `history` block reaches P2 |
| Refine resumes P1's session: its earlier turn is P1 (selection rules + choice), not the old full generate prompt | refine context differs slightly | refine sends intent, files, full `resultRules()` every time; `LIBRARY_RESUMED_NOTICE` still finds the block; refine prompt golden-tested |
| P3 alters `prompt_body` when copying | quality drift | rule "copy verbatim"; not enforced in code (would be new behaviour); live check compares |
| Route tests' single fake runner answers every call with a `GenerationResult` → P1/P2 fail validation | many existing tests go red | shared `bridge/src/test/chainRunner.ts` answers by `input.schema` |
| `--resume` may return a new session id (`unverified`) | none: the route returns what P1 reports, as today | — |

## Rejected alternatives
- One Claude session for the whole chain (P2, P3 resume P1) — keeps all context for refine and legacy sessions, but P2 sees the 500-item list and P1's rules, which undoes the split; ~3× the input tokens per turn.
- P1 and P2 chained, P3 fresh — same leak of the Library list into the body writer.
- Return P3's session id — that session holds no Library block, so the frontend digest would mark the Library as held when it is not; refine's resumed reminder would point at nothing.
- Always run P1, even on an empty Library — an extra call that can only answer `null`; the emptied case would also need the user's stale session.
- One deadline for the whole chain — same max wait as today but new 504s when three calls together exceed the setting.
- Bridge writes `files[0].content = prompt_body` itself — deterministic, but changes P3's contract from the agreed design; revisit only if the live check shows drift.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| 1 | Golden-test refine first (file snapshots of `buildRefinePrompt` for: plain; history; library items; `libraryResumed`; `libraryEmptied`; categories; hostile message/file), captured from the current code and shown passing; then move the shared pieces to `shared.ts` verbatim, refine imports from it, tests import from it; golden unchanged | `bridge/src/prompts/shared.ts`, `refine.ts`, `generate.ts`, `refine.test.ts`, `bridge/src/prompts/__snapshots__/`, imports in `generate.test.ts`, `prompts.qa.test.ts` | – | AC4 |
| 2 | `LibraryChoice`, `PromptSpec` + JSON schemas; P1/P2/P3 builders and rule texts per § Rule placement; remove `buildGeneratePrompt`; rewrite generate prompt tests onto the three builders (rule table, untrusted blocks, JSON-only, history in P2 only, resumed note in P1, categories in P3 only) | `shared/generator/schemas.ts`, `shared/generator/jsonSchema.ts`, `bridge/src/prompts/generate.ts`, `index.ts`, `generate.test.ts`, `prompts.qa.test.ts`, `library.qa.test.ts` (prompt part) | 1 | AC1, AC2 |
| 3 | Route chain `runGenerate()` per § Call chain and § Errors; `chainRunner` test helper; update route, integration and library QA route tests; manual live check | `bridge/src/routes/generator.ts`, `generator.test.ts`, `bridge/src/integration-generator.test.ts`, `library.qa.test.ts` (route part), `bridge/src/test/chainRunner.ts` | 2 | AC3, AC5 |

Steps are sequential (2 and 3 share test files and types); no parallel group.

### Acceptance tests (refined wording for `contract.accept`)
- AC1 `bridge/src/prompts/generate.test.ts::every rule of the old generate prompt appears in its owner step (P1, P2 or P3)` — table `RULES: {id, step, marker}` over every ID in § Rule placement.
- AC2 `bridge/src/prompts/generate.test.ts::P1, P2, P3 each wrap user data in untrusted blocks and ask for JSON only` — hostile intent / description / body stays inside a collision-free tag; each prompt ends with `OUTPUT_ONLY_RULE` after the last closing tag.
- AC3 `bridge/src/routes/generator.test.ts::generate runs P1 then P2 then P3 and returns P3's GenerationResult` — plus, in the same file: `P1 is skipped without Library items and without libraryResumed; the response carries P2's session id`; `only P1 gets --resume; the response carries P1's session id`; `a P1 or P2 answer that fails its schema is 422 schema_violation and stops the chain`; `session_expired on P1 is 410`; `cancel during P2 is 499 and P3 never runs`; `E14 history reaches P2 only`.
- AC4 `bridge/src/prompts/refine.test.ts::refine prompt is byte-identical to the golden snapshots taken before GSPLIT`.
- AC5 Live check (manual, real CLI): one idea matching a Library item and one without; both 200 with a valid `PromptResult`; record the summary, the first body line and the wall time. Run 2026-12-10 by qa, real claude CLI: generate 15.4–17.7 s, refine 5.2–6.7 s; a two-stage idea cites one Library item per stage (`/private/tmp/claude-502/s/457572075002/scratchpad/live2.r1.out`, `live3.r1.out`).

## Decision log
- 2026-12-10 · Only P1 resumes; P2, P3 fresh; response id = P1's, else P2's · the returned session must hold the Library block (`libraryDigest.ts:markSent`); P2/P3 isolation is the point of the split · ADR-0020
- 2026-12-10 · P1 runs iff items sent or `libraryResumed` · emptied/empty Library can only yield `null`; a fresh session has no stale block
- 2026-12-10 · Timeout per call, read once per turn · no new 504s; same meaning as `runClaude`'s timeout
- 2026-12-10 · Shared prompt pieces move verbatim to `prompts/shared.ts`, guarded by refine golden snapshots · refine must not change
- 2026-12-10 · P1/P2 output failures map to 422 `schema_violation` · keeps today's error surface
