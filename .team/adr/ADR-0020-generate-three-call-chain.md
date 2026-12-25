# ADR 0020 — Step generate runs three Claude calls; only the first owns the Claude session

Status: accepted, amended by ADR-0023 (2026-12-19) · Date: 2026-12-10 · Story: GSPLIT

> Owner: **team-architect**. File: `.team/adr/ADR-0020-generate-three-call-chain.md`. Detail: `.team/archive/generator-split-generate-prompt/generator-split-generate-prompt.md` § Contracts. Amended by ADR-0023: P1 and the Library block are removed; generate = P2 → P3, and P2's session id is returned.

## Context
- User 2026-12-10 agreed to split step generate into P1 chon-library-item → P2 viet-prompt-spec → P3 dong-goi-ket-qua; "Chỉ tách và tổ chức lại, không thêm tính năng mới": HTTP contract and `PromptResult` unchanged.
- The bridge returns one `claudeSessionId` per turn (ADR-0004); the frontend resumes it for refine and treats it as holding the Library block it sent (`src/features/generator/libraryDigest.ts:markSent`, GLEAN-AC9).
- Only the Library choice needs that block; the body writer and the packager need only explicit inputs.

## Decision
- P1 runs only when Library items are sent or `libraryResumed`, and is the only call with `--resume <claudeSessionId>`; P2 and P3 always start fresh sessions that are never returned.
- The turn returns P1's session id, or P2's when P1 was skipped. Data between calls is passed by the bridge as untrusted data blocks.

## Alternatives
| Option | Why not |
|---|---|
| One session for the whole chain | P2 and P3 see the 500-item list and earlier rules, undoing the split; ~3× input tokens |
| Return P3's session id | that session holds no Library block, so the frontend's digest would be wrong for refine |
| Keep one call | the user chose the split |

## Consequences
- Good: ADR-0004 holds (bridge stateless, one response); refine and the frontend are unchanged; each prompt is focused.
- Bad: up to 3 Claude processes per generate (latency, cost); a legacy pre-GNOCL session's clarify answers in its Claude session do not reach P2; refine resumes a session whose last turn is P1, not the full generate.

## Decision log
- 2026-12-19 · Amended by ADR-0023: no P1, no Library catalog; a separate keyword call runs before the turn; P2 and P3 still start fresh sessions · DICT, user decisions 2026-12-18 and 2026-12-19
