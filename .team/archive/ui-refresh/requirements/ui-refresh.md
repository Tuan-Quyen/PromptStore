# ui-refresh — requirements

Status: draft

## Goal
Admin finds the UI plain and generic; make every screen clearer and more polished, behaviour unchanged.

## Out of scope
- Behaviour, routes, data, API, bridge.

## Acceptance criteria
| ID | Given | When | Then |
|---|---|---|---|
| UIR-AC1 | Any `src/features/*` screen or shell | Viewed | Same spacing scale, type scale and one primary button, per `DESIGN.md` |
| UIR-AC2 | Light and dark theme | Each screen is viewed | Same layout; text ≥4.5:1, controls and focus ring ≥3:1 |
| UIR-AC3 | Viewport 1024px, then 1440px | Each screen is opened | No horizontal page scroll; no clipped controls |
| UIR-AC4 | Refreshed UI | Inspected | No gradients, glows, emoji or decorative animation; only Tailwind v4, shadcn/Radix, Lucide |
| UIR-AC5 | Current test suite | Run | All tests pass; roles and accessible names unchanged |

## Facts and assumptions
| Fact | Basis | Source |
|---|---|---|
| Request wording | C | user, 2026-12-02 |
| A new UI kit needs designer justification | A | brief |

## Decision log
- 2026-12-02 · T1 spec, no PRODUCT.md edit · brief
- 2026-12-02 · Desktop/laptop only kept; AC3 checks 1024px and 1440px, no 375px · orchestrator
