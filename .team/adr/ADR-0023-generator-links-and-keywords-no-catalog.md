# ADR 0023 — The Generator chooses keywords and links itself, without a Library list; the dictionary lives in Supabase

Status: accepted (user 2026-12-19 "Duyệt cả 4 (a)", then changed by the user's Supabase and "don't need user choose" decisions; 0008 and the seed applied on hosted 2026-12-20) · Date: 2026-12-19 · Story: DICT

> Owner: **team-architect**. Amends ADR-0020 (P1 removed). Supersedes ADR-0017 (proposed, never built). Keeps ADR-0004 and ADR-0022. Detail: `.team/archive/dictionary-generator/system-design/dictionary-generator.md`.

## Context
- User 2026-12-18: skills, plugins and MCP reach Claude as title plus one call line, never the list or descriptions. ADR-0020 P1 reads the whole catalog with descriptions.
- User 2026-12-19: "the generator don't need user choose the keywords from dictionary, take a view an user amateur don't know anydomain…".
- User 2026-12-19: "dictionary phải lưu ở supabase chứ." This overrides the bundled file of the first plan.
- The dictionary is shared reference data (32 domains, 1,299 keywords), not owned by a user; editing it in the app is out of scope.
- The bridge holds no Supabase credentials (ADR-0004).

## Decision
- Four reference tables, readable by any signed-in user and writable by no app role. The source is `supabase/seed/dictionary.json`, loaded by a service-role-only function that replaces everything in one transaction. No build ships a copy.
- The user types one idea and picks nothing. The browser sends the bridge the idea and the keyword names; one extra Claude call chooses ≤ 12, and code keeps only names that were sent.
- Code links installed items whose name matches the idea or a chosen keyword. If choosing fails, generate runs without keywords. Keywords are sent and stored, never shown on the result page.
- Keywords are a private checklist for P2, never features and never one bullet each. P2 writes outcomes the person can see; only expert tasks keep precise technical terms.
- Build ideas get no sign-up, offline mode, notifications or named technology unless asked. The interface is in the idea's language and the prompt has no `{{variables}}`.
- The keyword step never picks a technology the idea does not name.
- `TurnRequest` carries `links` and `keywords`, no `libraryItems`. Generate = P2 → P3; the bridge prepends one `shared/library.ts:callLine` per link.

## Alternatives
| Option | Why not |
|---|---|
| Bundled static module, alone or as a fallback | Overridden by the user; a fallback would drift |
| Per-user rows (`user_id`) like the other tables | Copies the same 1,299 rows per user with no editing to justify it |
| Bridge reads the names from Supabase | Needs a JWT or key on the bridge |
| User picks keywords, or whole-word matching (Q1a) | Rejected by the user: an amateur knows no terms, and a plain Vietnamese idea matches none |
| P2 chooses keywords while writing | The choice could not be checked or used to match links before the prompt is written |
| SQL data migration | ~300 KB of text to pass intact by hand; JSON is testable |
| Keep P1 with titles only, or Library via MCP (ADR-0017) | Still exposes the list |

## Consequences
- Good: an amateur gets a specific prompt from one plain idea; dictionary content changes without an app release.
- Bad: three Claude calls per new idea instead of two; about 16,500 characters of names go out each time.
- Bad: the dictionary needs sign-in and network, and shows an error or empty state on a project without 0008 and the seed.
- Bad: first tables without `user_id`, and the second script that needs the secret key.
- Bad: links are added without asking, so matching is strict and can miss items; `TurnRequest` breaks, so browser and bridge ship together.
- `unverified`: Claude Code acts on `Use the Skill tool: <plugin>:<skill>` and `Use the plugin: <name>`.

## Decision log
- 2026-12-19 · Proposed · user decision 2026-12-18
- 2026-12-19 · Storage moved from a bundled module to Supabase · user "dictionary phải lưu ở supabase chứ."
- 2026-12-19 · Keywords and links chosen automatically, nothing to pick · user decision, replaces Q1a
- 2026-12-20 · Accepted as built locally (DICT-T1..T8, T10..T13) · user decisions 2026-12-19; hosted 0008 and seed wait for the user's separate OK (DICT-T9)
- 2026-12-20 · Keywords are not shown on the result page (DICT-T14) · user "don't need show keyword used list UI in generator prompt."
- 2026-12-20 · Keywords guide P2 silently, nothing unasked is added (DICT-T16); 0008 and seed applied on hosted · blind build comparison: the app prompt won 4/5 but was harder to use
