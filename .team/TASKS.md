# Task board

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Sprint: none open

## Running

| Story | Title | Status | Step | Round | Open blockers | Next |
|---|---|---|---|---|---|---|
| [GENERATOR] DICT | Dictionary page and keyword Generator | blocked | build | 2 of 3 | – | T16, T17 built, gates PASS; prompt now rewrites slop wording into domain-expert terms with a Keywords section; not committed |
| [TEST] LIVE | Live checks after fixes (batch B6) | todo | live check | 0 of 3 | – | User accepts or runs by hand: real screen reader, successful copy, plain-card click |
| [LIBRARY] LLOCAL | Library mirrors this machine only | blocked | tickets | 0 of 3 | – | pm splits the 5 plan steps into tickets |

## [BRIDGE] BLIB — Bridge and Library fixes (batch B4) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| BLIB-T1 | Fix I17, I62 and I83 | developer | done | – | – | bridge/src/prompts/shared.ts bridge/src/prompts/generate.test.ts bridge/src/routes/library.ts bridge/src/routes/library. |

## [DB] DBTAG — Database and tag fixes (batch B5) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| DBTAG-T1 | Fix I10 and I72 | dba | done | – | – | supabase/migrations/0009_authenticated_grants.sql supabase/migrations/0010_prompt_variables_size.sql supabase/rollback/0 |
| DBTAG-T2 | Fix I88 | developer | done | – | – | src/features/inbox/hooks.ts src/features/inbox/hooks.test.tsx |

## [GENERATOR] DICT — Dictionary page and keyword Generator · blocked

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| DICT-T1 | Dictionary seed JSON and shared module | developer | doing | – | – | supabase/seed/dictionary.json shared/dictionary.ts shared/dictionary.test.ts |
| DICT-T2 | Generator shared contracts: keywords and links | developer | doing | – | DICT-T1 | shared/generator/schemas.ts shared/generator/jsonSchema.ts shared/generator/index.ts shared/generator/schemas.test.ts sh |
| DICT-T3 | Dictionary read path, page, route, nav, icon | developer | doing | – | DICT-T1 | src/features/dictionary/api.ts src/features/dictionary/keys.ts src/features/dictionary/hooks.ts src/features/dictionary/ |
| DICT-T4 | Bridge: drop P1, keyword rules, call lines | developer | doing | – | DICT-T2 | bridge/src/prompts/generate.ts bridge/src/prompts/refine.ts bridge/src/prompts/shared.ts bridge/src/prompts/index.ts bri |
| DICT-T5 | Generator core: picks, links, session payload | developer | doing | – | DICT-T2 | src/features/generator/links.ts src/features/generator/machine.ts src/features/generator/useGeneratorSession.ts src/feat |
| DICT-T6 | Generator UI: keyword and link pickers | developer | doing | – | DICT-T5 DICT-T3 | src/features/generator/IdeaPage.tsx src/features/generator/SessionPage.tsx src/features/generator/ResultView.tsx src/fea |
| DICT-T7 | Dictionary tables, RLS and replace function | dba | doing | – | DICT-T1 | supabase/migrations/0008_dictionary.sql supabase/rollback/0008_dictionary.down.sql supabase/tests/dictionary.sql supabas |
| DICT-T8 | Dictionary seed script, dist gate, runbook | developer | doing | – | DICT-T7 | scripts/seedDictionary.ts scripts/dictionarySeed.ts scripts/dictionarySeed.test.ts scripts/verifyDist.ts scripts/verifyD |
| DICT-T9 | Apply 0008, seed and live-test on hosted | dba | todo | – | DICT-T8 | supabase/migrations/0008_dictionary.sql |
| DICT-T10 | Gate fixes: search, seed script, pickers | developer | doing | – | DICT-T6 | src/features/dictionary/DictionaryPage.tsx src/features/dictionary/DictionaryPage.test.tsx src/features/dictionary/Dicti |
| DICT-T11 | Tighten 0008 checks to the reader | dba | doing | – | DICT-T7 | supabase/migrations/0008_dictionary.sql supabase/tests/dictionary.sql docs/runbook.md |
| DICT-T12 | Bridge chooses keywords from the idea | developer | blocked | – | DICT-T4 | shared/generator/schemas.ts shared/generator/schemas.test.ts shared/generator/jsonSchema.ts shared/generator/jsonSchema. |
| DICT-T13 | Generator: idea only, no pickers | developer | doing | – | DICT-T12 DICT-T10 | src/lib/bridge.ts src/lib/bridge.test.ts src/features/generator/IdeaPage.tsx src/features/generator/SessionPage.tsx src/ |
| DICT-T14 | Remove Keywords used from the result page | developer | doing | – | DICT-T13 | src/features/generator/KeywordsUsed.tsx src/features/generator/ResultView.tsx src/features/generator/SessionPage.tsx src |
| DICT-T15 | Refine summary language, no unnamed vendors | developer | doing | – | DICT-T12 | bridge/src/prompts/refine.ts bridge/src/prompts/refine.test.ts bridge/src/prompts/shared.ts bridge/src/prompts/keywords. |
| DICT-T16 | Keywords guide the prompt, never become features | developer | doing | – | DICT-T15 | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/shared.ts bridge/src/prompts/keywo |
| DICT-T17 | Keywords as builder references in the prompt | developer | doing | – | DICT-T16 | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/shared.ts bridge/src/prompts/refin |

## [UI] FOCUS — Dialogs return focus to their button · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| FOCUS-T1 | Fix I95 | developer | done | – | – | src/features/generator/ResultView.tsx src/features/generator/SaveToStoreDialog.tsx src/features/generator/tests/result/R |

## [GENERATOR] GENB — Generator fixes (batch B2) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GENB-T1 | Fix I33, I27, I21, I34, I38 | developer | done | – | – | src/features/generator/SessionPage.tsx src/features/generator/machine.ts src/features/generator/ResultView.tsx src/featu |

## [GENERATOR] GENK — Repeated key must not cancel a new run · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GENK-T1 | Guard Cancel against repeated keys | developer | done | – | – | src/features/generator/BridgeProgress.tsx src/features/generator/tests/clarify/BridgeProgress.test.tsx |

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

## [FIX] LEFT — Leftover small bugs before push (batch B7) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LEFT-T1 | Trim category names, always create Other | dba | done | – | – | supabase/migrations/0011_category_invariants.sql supabase/rollback/0011_category_invariants.down.sql supabase/tests/cate |
| LEFT-T2 | Search literally, per field | developer | done | – | – | src/lib/searchPattern.ts src/features/prompts/api.ts src/features/prompts/fakePromptsDb.ts |
| LEFT-T3 | Refuse service_role JWT, limit history messages | developer | done | – | – | scripts/verifyDist.ts scripts/verifyDist.test.ts shared/generator/schemas.ts bridge/src/routes/generator.ts |
| LEFT-T4 | Fix cancel during save and editor focus | developer | done | – | – | src/features/generator/useGeneratorSession.ts src/features/prompts/PromptEditor.tsx |

## [TEST] LIVE — Live checks after fixes (batch B6) · todo

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LIVE-T1 | Live Generator walkthrough (I25) | developer | todo | – | – | – |
| LIVE-T2 | Check theme, keyboard, 1024px, accessibility (I26) | developer | todo | – | – | – |
| LIVE-T3 | Check quick use dialog, star, focus (I73) | developer | todo | – | LIVE-T1 | – |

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

## [CI] TCI — Test and CI fixes (batch B3) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| TCI-T1 | Fix I48 and I80 | developer | done | – | – | vitest.config.ts vitest.live.config.ts package.json tsconfig.json README.md scripts/verifyDist.test.ts |
| TCI-T2 | Fix I50, I52 and I56 | devops | done | – | TCI-T1 | .github/workflows/ci.yml package.json package-lock.json docs/runbook.md |

## [PROMPTS] TMPLB — Editor and prompt template fixes (batch B1) · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| TMPLB-T1 | Fix I71, I20, I28, I30, I35 | developer | done | – | – | src/features/prompts/PromptEditor.tsx src/features/prompts/VariablePanel.tsx src/features/prompts/tests/templateConfig/T |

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
