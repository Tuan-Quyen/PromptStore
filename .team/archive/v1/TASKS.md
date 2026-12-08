# Task board

> Owner: **team-pm** — sprints, tickets, estimates, progress, risks, status report. Everyone else reads it. Status: todo · doing · blocked · review · done — during a build loop derived from `.team/items/<slug>.json` at each board sync; the item wins when they disagree.
> Item = epic: one `##` section per item. Tickets that run in parallel must have disjoint `Files`.
> IDs: `<KEY>-T<n>` ticket · `<KEY>-AC<n>` acceptance criterion; KEY is the item's `key`; the heading starts with the item's label (`[CART] [CHECKOUT]`, see STATE.md) · `S<n>` sprint · `R<n>` risk. Findings (`F1`) live in `.team/items/<slug>.json`, never as tickets. Write an ID with its summary the first time in a line: `CART-T2 (save button)`.
> `Est (d)` is days of real work for a human engineer (an assumption, 0.5-day steps, ≤ 2d per ticket); `Agent time` only from measured time in a status or board-sync brief (`25m`), `–` until then. Sprint days count `Est (d)`.
> **Budget:** open tickets only, one row each, `Summary` ≤ 12 words. Done tickets collapse into one `Done:` line per item (ID ranges, with their days); closed sprints into one line under Sprints; a closed item leaves the board as one line under Closed items, and its risks close or move to `ISSUES.md`; their detail stays in git.

## Sprints

Current: none · no sprint opened
Next: none
Closed: none

## Closed items

- PROM prompt-store — Build local Prompt Store app · Done: PROM-T1–PROM-T25 (43d, M1–M5) · closed 2026-12-02 · release 0.1.0 gate GO; live checks not run by user choice, tracked in ISSUES I1, I2, I14, I15, I22, I25, I26, I47
- LIB library-catalog — Library catalog from local Claude Code install · Done: LIB-T1–LIB-T14 (20.5d) · closed 2026-12-02 · review PASS r1, qa PASS r1; F2–F5 in ISSUES I62–I65, qa notRun in I66–I69 · detail in .team/archive/library-catalog/
- LACT library-active-only — Library Sync lists only enabled plugins, skills and MCP servers · closed and archived · tickets and days not on the board · detail in .team/archive/library-active-only/
- LSYN library-synced-plugins — Library Sync also reads plugins synced from the claude.ai account · closed and archived · tickets and days not on the board · detail in .team/archive/library-synced-plugins/
- PTE prompts-template-editor — Template editor split view, Hint/Example, no Builder, glass theme · Done: PTE-T1–PTE-T7 (11d) · closed 2026-12-02 · review PASS r0 (code-reviewer, security, dba), qa PASS r0; migration 0003 applied 2026-12-02; leftovers accepted by user in ISSUES I71–I74, I77
- UIR ui-refresh, PQU prompts-quick-use — no tickets, no board section · closed 2026-12-02 · qa notRun checks tracked in ISSUES I75 (UIR), I76 (PQU)

## Risks

| Risk | Summary | Likelihood | Impact | Owner | Mitigation | Source | Status |
|---|---|---|---|---|---|---|---|
| none | – | – | – | – | – | – | – |

## Status report — 2026-12-02 · no sprint

- Done since last report: PTE closed (PTE-T1–T7, 11d; review PASS r0, qa PASS r0; migration 0003 applied); UIR and PQU had no board sections and are closed as one line
- In progress / next: none open; user tags and pushes release 0.1.0 (not yet done); migration 0002 only after a separate explicit user OK (ADR-0007, I66)
- Blockers: none
- Risks: none open; PTE had no board risks; its leftovers are in ISSUES I71–I74, I77, UIR in I75, PQU in I76 (all P3)
- Sprint burn: 0d of 0d · no sprint opened; 74.5d of tickets done (PROM 43d, LIB 20.5d, PTE 11d); LACT, LSYN days not on the board
- Verified by the build-loop gates (review PASS r0, qa PASS r0, per the close brief; not re-run by pm); agent time per ticket not measured
