# prompts-quick-use — requirements

Status: draft

## Goal
Clicking a prompt card copies it at once; a template asks for its values first.

## Out of scope
- Builder page, Save-as-prompt, card layout.

## User stories
- S1 — As a user, I want a card click to copy so that I paste without opening the editor.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| PQU-AC1 | S1 | Card, is_template false (or true with 0 variables) | Click card | `content` copied; toast `copiedMessage(missing)`; no navigation |
| PQU-AC2 | S1 | Card, is_template true, content `Hi {{name}}` | Click card | Dialog opens: field `name`, live preview, Copy and Cancel |
| PQU-AC3 | S1 | AC2 dialog, `name`=Ann | Press Copy | `Hi Ann` copied; toast shown; dialog closes |
| PQU-AC4 | S1 | AC2 dialog | Cancel or Esc | Closes; clipboard unchanged |
| PQU-AC5 | S1 | Any card | Tab to card, Enter/Space; or More > Edit | Same as click; Edit opens `/prompts/:id`; star, copy, menu clicks do not also trigger card action |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| PQU-E1 | Clipboard denied | Existing error toast; dialog stays open |
| PQU-E2 | Variable left empty | Builder rule: preview shows `unfilledMessage`; Copy allowed unless rendered text is blank |

## As-is and impact
| Area | Today | Change | Regression risk |
|---|---|---|---|
| Card | `PromptCard.tsx` title Link to editor | Card activates quick use | Edit and "Use template" stay in More menu |

## Facts and assumptions
| Fact | Basis | Source |
|---|---|---|
| Template = is_template and parseTemplate ≥1 variable | A | orchestrator |
| Dialog reuses Builder form and preview | A | orchestrator |

## Open questions
none

## Decision log
- 2026-12-02 · card click copies · user request
