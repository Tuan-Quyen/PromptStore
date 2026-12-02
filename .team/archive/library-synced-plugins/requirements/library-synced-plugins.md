# library-synced-plugins — requirements

Status: draft

## Goal
Admin: Library Sync also lists plugins synced from the claude.ai account (`~/.claude/plugins/synced/<accountId>_<orgId>/`), no env setup.

## Out of scope
- PRODUCT.md edit (T1); `.bucket-*` entries.

## User stories
- S1 — As an admin, I want Sync to read synced plugins so that the Library matches what Claude desktop uses.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LSYN-AC1 | S1 | Manifest: `capcut-editor` (no generation), `technical-team` (generation 2, marketplace "technical-teams"); folders `capcut-editor`, `technical-team` 0.36.0, `technical-team~g2` 0.41.0, `technical-team~g3`; `.bucket-x` | Sync, no env | Both plugins listed with commands, skills; technical-team is 0.41.0, marketplace "technical-teams", origin = the synced dir; other copies, `.bucket-x` and unlisted folders ignored |
| LSYN-AC2 | S1 | `technical-team@technical-teams` also installed or in an extra dir | Sync | One item, picked by LIB-E19 (`updatedAt` = lastUpdated; synced root after extra dirs); other marketplace = separate item (LIB-E6); two synced dirs: same rule |
| LSYN-AC3 | S1 | Synced `a@m` with user `enabledPlugins["a@m"]` false (`settings.local.json` overrides `settings.json`); `b@m` no key; `c@m` blocklisted; skill `skillOverrides` "off" | Sync | `a` hidden (stored rows "Not found"); `b` listed (manifest = in use); `c` excluded (LACT-AC2); skill hidden (LACT-AC3); settings unknown/malformed hide nothing and mark nothing (LIB-E22) |
| LSYN-AC4 | S1 | No synced dir; or manifest malformed/unreadable/oversized; or entry's folder missing; or entry not an object / `marketplaceName` missing or invalid | Sync | Absent: nothing, no message, stored rows become "Not found" (LIB-E23). Others: skipped with reason under the synced scope; affected stored rows kept, not marked (LIB-E22) |
| LSYN-AC5 | S1 | `name` is `../x`, `a/b`, empty or absolute; `generation` not a positive integer; manifest has more entries than the cap | Sync | Entry skipped `invalid`; nothing outside the synced dir is read; symlinks not followed; read-only, byte caps (LIB-E7), no secrets returned; entries beyond the cap ignored, `truncated` true |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LSYN-E1 | Extra-dir copy of a synced plugin | Matches by name + synced marketplace like LIB-AC29 |

## As-is and impact
| Area | Today | Change | Regression risk |
|---|---|---|---|
| `bridge/src/library/scan.ts` | `loadExtra`, `pickPlugins` | Add synced source | LIB-AC5/AC6/E22 |

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Layout, manifest fields, generation folder rule | E | orchestrator metadata check |
| Manifest = in use; explicit `enabledPlugins` false hides ("Tắt là ẩn") | C | user, 2026-12-02 |

## Open questions
none

## Decision log
- 2026-12-02 · synced plugins scanned automatically · task brief
- 2026-12-02 · explicit enabledPlugins false hides a synced plugin; no key stays listed · user "Tắt là ẩn (Recommended)"
