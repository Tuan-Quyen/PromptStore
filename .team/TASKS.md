# Task board

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Sprint: none open

## Running

| Story | Title | Status | Step | Round | Open blockers | Next |
|---|---|---|---|---|---|---|
| [LIBRARY] LLOCAL | Library mirrors this machine only | blocked | tickets | 0 of 3 | – | pm splits the 5 plan steps into tickets |

## [GENERATOR] GLINK — Generator session saves update its linked prompt · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GLINK-T1 | Migration 0006 prompts.source_session_id | dba | done | – | – | supabase/migrations/0006_prompt_source_session.sql supabase/rollback/0006_prompt_source_session.down.sql supabase/tests/ |
| GLINK-T2 | Save dialog updates the linked prompt | developer | done | – | – | src/features/prompts/api.ts src/features/prompts/keys.ts src/features/prompts/hooks.ts src/features/generator/SaveToStor |

## [GENERATOR] GSPLIT — Generator: split generate into three steps · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GSPLIT-T1 | Refine golden snapshots, move shared prompt pieces | developer | done | – | – | bridge/src/prompts/shared.ts bridge/src/prompts/refine.ts bridge/src/prompts/generate.ts bridge/src/prompts/refine.test. |
| GSPLIT-T2 | P1/P2/P3 schemas and prompt builders | developer | done | – | GSPLIT-T1 | shared/generator/schemas.ts shared/generator/jsonSchema.ts bridge/src/prompts/generate.ts bridge/src/prompts/index.ts br |
| GSPLIT-T3 | Route runs the three-call chain | developer | done | – | GSPLIT-T2 | bridge/src/routes/generator.ts bridge/src/routes/generator.test.ts bridge/src/integration-generator.test.ts bridge/src/p |

## [GENERATOR] GVIET — Generator: Vietnamese prompt body, English variable names · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GVIET-T1 | Language and variable-name rules in generator prompts | developer | done | – | – | bridge/src/prompts/generate.ts bridge/src/prompts/refine.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/refin |

## [UI] I94 — FavoriteToggle heart never turns pink on hover · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| I94-T1 | FavoriteToggle heart never turns pink on hover | developer | done | – | – | src/components/FavoriteToggle.tsx src/components/FavoriteToggle.test.tsx |

## [UI] ICON — Artifact icons replace lucide-react · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| ICON-T1 | Icon component, generator and icon data | developer | done | – | – | scripts/genIcons.ts scripts/icons/source.json src/components/icons/data.ts src/components/icons/motion.css src/component |
| ICON-T2 | Move call sites to Icon, drop lucide-react | developer | done | – | ICON-T1 | src/app/ src/components/ src/features/ scripts/noLucide.test.ts package.json package-lock.json |

## [LIBRARY] LLOCAL — Library mirrors this machine only · blocked

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LLOCAL-T1 | Scan contract and bridge reader | developer | blocked | – | – | shared/library.ts shared/libraryFiles.ts shared/library.test.ts shared/libraryFiles.test.ts bridge/src/library/scan.ts b |
| LLOCAL-T2 | Library from scan, mirror page | developer | doing | – | LLOCAL-T1 | src/features/library/hooks.ts src/features/library/model.ts src/features/library/index.ts src/features/library/LibraryPa |
| LLOCAL-T3 | Generator copy and flow on scan | developer | doing | – | LLOCAL-T2 | src/features/generator/IdeaPage.tsx src/features/generator/SessionPage.tsx src/features/generator/BridgeProgress.tsx src |
| LLOCAL-T4 | Editor picker and chips on scan | developer | doing | – | LLOCAL-T2 | src/features/library/LibraryPicker.tsx src/features/library/LibraryPicker.test.tsx src/features/prompts/PromptEditor.tsx |
| LLOCAL-T5 | Hosted: no Library route or nav | developer | doing | – | LLOCAL-T2 | src/app/router.tsx src/app/navigation.ts src/app/router.test.tsx src/components/HealthBadge.tsx src/components/HealthBad |
| LLOCAL-T6 | Cleanup gate leftovers | developer | doing | – | LLOCAL-T5 | src/features/generator/BridgeProgress.tsx src/features/generator/tests/clarify/BridgeProgress.test.tsx src/features/libr |

## [LIBRARY] LNOMCP — Remove MCP type from Library · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LNOMCP-T1 | Drop mcp from schema, bridge, generator | developer | done | – | – | shared/library.ts shared/library.test.ts shared/libraryFiles.ts bridge/src/library/scan.ts bridge/src/library/scan.test. |
| LNOMCP-T2 | Drop MCP from Library UI | developer | done | – | LNOMCP-T1 | src/features/library/ImportDialog.tsx src/features/library/AddItemDialog.tsx src/features/library/LibraryList.tsx src/fe |

## [LIBRARY] LSKILL — Library adds skills from .skill files · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LSKILL-T1 | Read .skill zip in Add item | developer | done | – | – | src/features/library/skillArchive.ts src/features/library/skillArchive.test.ts src/features/library/dropFiles.ts src/fea |
| LSKILL-T2 | Nested SKILL.md and missing archive tests | developer | done | – | – | src/features/library/skillArchive.ts src/features/library/skillArchive.test.ts src/features/library/dropFiles.test.ts |

## [PAGE] PAGE — Server-side pagination for prompts and library · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| PAGE-T2 | Pager component and pagination helpers | developer | done | – | – | src/lib/pagination.ts src/lib/pagination.test.ts src/components/Pager.tsx src/components/Pager.test.tsx src/lib/searchPa |
| PAGE-T3 | Prompts paged data layer | developer | done | – | PAGE-T2 | src/features/prompts/api.ts src/features/prompts/api.test.ts src/features/prompts/keys.ts src/features/prompts/hooks.ts  |
| PAGE-T4 | Library paged data layer | developer | done | – | PAGE-T2 | src/features/library/api.ts src/features/library/api.test.ts src/features/library/hooks.ts src/features/library/model.ts |
| PAGE-T5 | Prompt list pager UI | developer | done | – | PAGE-T2 PAGE-T3 | src/features/prompts/helpers.ts src/features/prompts/FacetBar.tsx src/features/prompts/PromptListPage.tsx src/features/p |
| PAGE-T6 | Library pager UI | developer | done | – | PAGE-T2 PAGE-T4 | src/features/library/LibraryPage.tsx src/features/library/LibraryList.tsx src/features/library/LibraryPage.test.tsx |

## [PTAG] PTAG — Bulk tagging and generator tag suggestions · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| PTAG-T1 | Share tag normalizer and result tag schema | developer | done | – | – | shared/tags.ts src/features/prompts/tags.ts shared/generator/schemas.ts shared/generator/schemas.test.ts |
| PTAG-T4 | Add bulk tag edit data layer | developer | done | – | – | src/features/prompts/bulkTags.ts src/features/prompts/bulkTags.test.ts src/features/prompts/api.ts src/features/prompts/ |
| PTAG-T2 | Add tag block and rules to bridge prompts | developer | done | – | PTAG-T1 | bridge/src/prompts/shared.ts bridge/src/prompts/generate.ts bridge/src/prompts/refine.ts bridge/src/prompts/generate.tes |
| PTAG-T3 | Send tags and prefill Save to store | developer | done | – | PTAG-T1 | src/features/generator/catalog.ts src/features/generator/tests/core/catalog.test.ts src/features/generator/useGeneratorS |
| PTAG-T5 | Add bulk tag dialogs to prompt list | developer | done | – | PTAG-T4 | src/features/prompts/BulkTagsDialog.tsx src/features/prompts/BulkTagsDialog.test.tsx src/features/prompts/PromptListPage |

## [TAGU] TAGU — Tags by task and domain, no facets · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| TAGU-T1 | Shared task/domain vocabulary and generator tag rule | developer | done | – | – | shared/tags.ts shared/tags.test.ts bridge/src/prompts/shared.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/r |
| TAGU-T2 | Drop facet chips; vocabulary in tag input | developer | done | – | TAGU-T1 | src/features/prompts/FacetBar.tsx src/features/prompts/FacetBar.test.tsx src/features/prompts/PromptListPage.tsx src/fea |

## [TAGV] TAGV — Add build and media tags · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| TAGV-T1 | Add build and media to tag vocabulary | developer | done | – | – | shared/tags.ts shared/tags.test.ts bridge/src/prompts/shared.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/_ |

## [UI] UIMF — UI motion, material, theme, prompt facets · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| UIMF-T1 | Theme, elevation and motion tokens | developer | done | – | – | src/index.css src/styles/motion.css src/styles/motion.test.ts |
| UIMF-T2 | UI kit material and motion | developer | done | – | UIMF-T1 | src/components/ui/button.tsx src/components/ui/card.tsx src/components/ui/badge.tsx src/components/ui/dialog.tsx src/com |
| UIMF-T3 | Route transitions and feature touch points | developer | done | – | UIMF-T1 | src/app/Layout.tsx src/app/navigation.tsx src/app/PageHeader.tsx src/features/generator/ (progress/status components onl |
| UIMF-T7 | Migration 0007 prompt tags and live tests | dba | done | – | – | supabase/migrations/0007_prompt_tags.sql supabase/rollback/0007_prompt_tags.down.sql supabase/tests/prompt_tags.sql supa |
| UIMF-T8 | Tags model, TagChip and data layer | developer | done | – | – | src/features/prompts/tags.ts src/features/prompts/tags.test.ts src/features/prompts/TagChip.tsx src/features/prompts/sch |
| UIMF-T9 | TagInput, editor Details, Save dialog tags | developer | done | – | UIMF-T8 | src/features/prompts/TagInput.tsx src/features/prompts/TagInput.test.tsx src/features/prompts/PromptEditor.tsx src/featu |
| UIMF-T10 | List tag chips, derived facets and card | developer | done | – | UIMF-T2 UIMF-T8 | src/features/prompts/helpers.ts src/features/prompts/helpers.test.ts src/features/prompts/FacetBar.tsx src/features/prom |
| UIMF-T11 | Favorite heart overshoot keyframes | developer | done | – | UIMF-T1 UIMF-T2 | src/styles/motion.css src/styles/motion.test.ts src/components/FavoriteToggle.tsx src/components/FavoriteToggle.test.tsx |
| UIMF-T12 | Library chips restyle and touch points | developer | done | – | UIMF-T2 UIMF-T9 UIMF-T10 UIMF-T11 | src/features/library/LibraryPage.tsx src/features/library/LibraryPage.test.tsx |

## [UI] VIVID — Icon artifact update: vivid, sparks, props · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| VIVID-T1 | Generator and Icon: new data, vivid effects | developer | done | – | – | scripts/genIcons.ts scripts/icons/source.json src/components/icons/data.ts src/components/icons/motion.css src/component |
| VIVID-T2 | Cards and list rows play on hover | developer | done | – | VIVID-T1 | src/features/prompts/PromptCard.tsx src/features/library/LibraryList.tsx src/features/library/ItemTickList.tsx src/featu |
