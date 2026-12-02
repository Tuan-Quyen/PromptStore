# library-active-only — requirements

Status: draft

## Goal
Admin: Library Sync lists only what Claude uses (installed and enabled plugins, skills not off, MCP servers not disabled).

## Out of scope
- Showing disabled items with a badge; PRODUCT.md edit (T1).

## User stories
- S1 — As an admin, I want Sync to skip disabled items so that the Library matches what Claude uses.

## Acceptance criteria
| ID | Story | Given | When | Then |
|---|---|---|---|---|
| LACT-AC1 | S1 | Installed `a@m` true in user `enabledPlugins`; `b@m` false; `c@m` no key; `d@m` scope project, `projectPath` P, true in `P/.claude/settings.json` (`settings.local.json` overrides); `e@m` same P, no key; `b` stored | Sync | `a`, `d` and their commands, skills, MCP listed; `b`, `c`, `e` not (stored rows "Not found on last sync", LIB-AC6); missing P or settings = not enabled; malformed P settings = unknown, keep, not marked (E22) |
| LACT-AC2 | S1 | `a@m` true and in `blocklist.json` | Sync | `a` excluded |
| LACT-AC3 | S1 | `skillOverrides` `pdf`:"off", `tt:review`:"off", `tt:plan`:"on" | Sync | `pdf`, `tt:review` not listed; `tt:plan` listed; applies to synced and extra-dir skills too |
| LACT-AC4 | S1 | `~/.claude.json` server `x` in `disabledMcpServers` of project P1 only, `y` in P1 and P2 (both projects scanned) | Sync | `x` listed, `y` excluded; plugin MCP follows its plugin (AC1) |
| LACT-AC5 | S1 | `settings.json` malformed | Sync | Nothing excluded or marked on that basis (LIB-E22); file absent → nothing disabled |

## Edge cases
| ID | Case | Expected behaviour |
|---|---|---|
| LACT-E1 | Disabled item re-enabled, then Sync | Returns, no duplicate |

## As-is and impact
| Area | Today (file:line) | Change | Regression risk |
|---|---|---|---|
| Scan | `bridge/src/library/scan.ts` reads installed_plugins only; no enable filter [E: grep] | Add filters | LIB-AC5/AC6/E22 |

## Facts and assumptions
| Fact | Basis (C / E / A) | Source |
|---|---|---|
| Only active items; disabled = not found | C | user 2026-12-02 |
| No `enabledPlugins` key = disabled | E | `claude plugin list` "disabled" |
| Project/local-scoped plugin in use if enabled at user scope or in its `projectPath` settings; only those two files read, read-only | C | user 2026-12-02 |
| Blocked = excluded | A | orchestrator |
| Extra-dir/synced have no enable flag: kept | A | orchestrator |

## Open questions
none

## Decision log
- 2026-12-02 · disabled counts as not found · user decision, orchestrator default
