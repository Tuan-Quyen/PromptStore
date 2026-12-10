# Task board

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Sprint: none open

## Running

| Story | Title | Status | Step | Round | Open blockers | Next |
|---|---|---|---|---|---|---|
| – | | | | | | nothing open |

## [GENERATOR] GLINK — Generator session saves update its linked prompt · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GLINK-T1 | Migration 0006 prompts.source_session_id | dba | done | – | – | supabase/migrations/0006_prompt_source_session.sql supabase/rollback/0006_prompt_source_session.down.sql supabase/tests/ |
| GLINK-T2 | Save dialog updates the linked prompt | developer | done | – | – | src/features/prompts/api.ts src/features/prompts/keys.ts src/features/prompts/hooks.ts src/features/generator/SaveToStor |

## [GENERATOR] GVIET — Generator: Vietnamese prompt body, English variable names · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GVIET-T1 | Language and variable-name rules in generator prompts | developer | done | – | – | bridge/src/prompts/generate.ts bridge/src/prompts/refine.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/refin |

## [LIBRARY] LNOMCP — Remove MCP type from Library · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LNOMCP-T1 | Drop mcp from schema, bridge, generator | developer | done | – | – | shared/library.ts shared/library.test.ts shared/libraryFiles.ts bridge/src/library/scan.ts bridge/src/library/scan.test. |
| LNOMCP-T2 | Drop MCP from Library UI | developer | done | – | LNOMCP-T1 | src/features/library/ImportDialog.tsx src/features/library/AddItemDialog.tsx src/features/library/LibraryList.tsx src/fe |
