# Task board

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Sprint: none open

## Running

| Story | Title | Status | Step | Round | Open blockers | Next |
|---|---|---|---|---|---|---|
| [GENERATOR] GMCP | Generator reads Library through bridge MCP | todo | 2 — design (redefined) | 0 of 3 | – | PAUSED (user 2026-12-10: "Làm M1+M2+Unicode" first, story GLEAN). Resume only after an eval of ~20 intents with vs without file content, or Library > ~150 items. Design/ADR-0017 drafts stale. |
| [LIBRARY] LPROJ | Library reads chosen projects and marketplace roots | todo | 2 — design, paused | 0 of 3 | – | PAUSED, waiting for the user: they are rethinking the Library (no sync from the machine, or user scope only). Start no new step. |

## Waiting on the user

- GMCP: Refresh detail source per origin: GitHub item needs its repo/path kept; dropped item has no source to re-read (re-drop?) — architect

## [DEPLOY] DEPLOY — Deploy SPA to Vercel · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| DEPLOY-T1 | Vercel config and CI build | devops | done | – | – | vercel.json .github/workflows/ci.yml package.json scripts/verifyDist.ts |
| DEPLOY-T2 | Bridge off in hosted build | developer | done | – | – | vite.config.ts src/ vitest.config.ts |

## [GENERATOR] GCAT — Generator suggests the prompt's category · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GCAT-T1 | Category suggestion in generator turns | developer | done | – | – | shared/generator/schemas.ts shared/generator/schemas.test.ts shared/generator/jsonSchema.ts shared/generator/jsonSchema. |

## [GENERATOR] GCLR — Clarify checklist and pinned Sonnet model · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GCLR-T1 | Clarify checklist + --model sonnet | developer | done | – | – | bridge/src/prompts/clarify.ts bridge/src/prompts/clarify.test.ts bridge/src/claude/args.ts bridge/src/claude/args.test.t |

## [GENERATOR] GLANG — Generator ignores user Claude settings · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GLANG-T1 | Stop claude child loading user settings | developer | done | – | – | bridge/src/claude/args.ts bridge/src/claude/args.test.ts |

## [GENERATOR] GLEAN — Lean Library context with argument hints · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GLEAN-T1 | Add library_items.argument_hint column migration | dba | done | – | – | supabase/migrations/0005_library_argument_hint.sql supabase/rollback/0005_library_argument_hint.down.sql supabase/tests/ |
| GLEAN-T2 | Read argument-hint and strip invisible Unicode | developer | done | – | – | shared/library.ts shared/libraryFiles.ts shared/library.test.ts shared/libraryFiles.test.ts |
| GLEAN-T6 | Send Library only when new or changed | developer | done | – | – | src/features/generator/useGeneratorSession.ts src/features/generator/libraryDigest.ts src/features/generator/tests/flow |
| GLEAN-T3 | Add argument_hint to the bridge library block | developer | done | – | GLEAN-T2 | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/clarify.ts bridge/src/prompts/refi |
| GLEAN-T4 | Store argument_hint on add and import | developer | done | – | GLEAN-T1 GLEAN-T2 | src/features/library/api.ts src/features/library/model.ts src/features/library/ImportDialog.tsx src/features/library/api |
| GLEAN-T5 | Send argument_hint in the turn catalog | developer | done | – | GLEAN-T4 | src/features/generator/catalog.ts src/features/generator/tests/core/catalog.test.ts |
| GLEAN-T7 | Library digest includes argument_hint | developer | done | – | GLEAN-T5 GLEAN-T6 | src/features/generator/libraryDigest.ts src/features/generator/tests/flow/generatorFlow.test.tsx |

## [GENERATOR] GLIB — Generator uses the whole Library itself · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GLIB-T1 | Auto Library in generator turns | developer | done | – | – | shared/library.ts shared/library.test.ts shared/generator/schemas.ts shared/generator/schemas.test.ts bridge/src/prompts |
| GLIB-T2 | Bridge child env keeps USER, LOGNAME | developer | done | – | – | bridge/src/claude/childEnv.ts bridge/src/claude/childEnv.test.ts |

## [GENERATOR] GMCP — Generator reads Library through bridge MCP · todo

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| – | no tickets | | | | | |

## [GENERATOR] GNOCL — Generator skips clarify, generates first · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GNOCL-T1 | Remove clarify step end to end | developer | done | – | – | shared/generator/schemas.ts shared/generator/jsonSchema.ts bridge/src/prompts/clarify.ts bridge/src/prompts/index.ts bri |
| GNOCL-T2 | Lean, focused generated prompts | developer | done | – | – | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/refine.ts bridge/src/prompts/refin |

## [GENERATOR] GSPEC — Generated prompts specify goal and constraints · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GSPEC-T1 | Spec-shaped prompt rules | developer | done | – | – | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/refine.ts bridge/src/prompts/promp |

## [GENERATOR] GTUNE — Tune prompt rules from the 10-case eval · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| GTUNE-T1 | Grounded additions and fixed headings | developer | done | – | – | bridge/src/prompts/generate.ts bridge/src/prompts/generate.test.ts bridge/src/prompts/refine.ts bridge/src/prompts/promp |

## [LIBRARY] LCOL — Collapsible sections; Import misses MCP servers · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LCOL-T1 | Collapse and expand section headers | developer | done | – | – | src/features/library/LibraryList.tsx src/features/library/LibraryList.test.tsx src/features/library/ItemTickList.tsx src |
| LCOL-T3 | Scan schema gains origins and disabled | developer | done | – | – | shared/library.ts shared/library.test.ts |
| LCOL-T2 | Bridge scan reads every MCP origin | developer | done | – | LCOL-T3 | bridge/src/library/scan.ts bridge/src/library/scan.test.ts |
| LCOL-T4 | Import shows origins and disabled mark | developer | done | – | LCOL-T3 LCOL-T1 | src/features/library/ImportDialog.tsx src/features/library/ImportDialog.test.tsx src/features/library/ItemTickList.tsx s |

## [LIBRARY] LFOLD — Extra plugin folder picker and dedupe · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LFOLD-T1 | Shared pick schemas and no_plugins reason | developer | dropped | – | – | shared/bridgeSettings.ts shared/bridgeSettings.test.ts shared/library.ts shared/library.test.ts |
| LFOLD-T2 | Native folder picker module | developer | dropped | – | LFOLD-T1 | bridge/src/settings/pickFolder.ts bridge/src/settings/pickFolder.test.ts |
| LFOLD-T3 | Pick-folder route, folder normalisation | developer | dropped | – | LFOLD-T2 | bridge/src/routes/settings.ts bridge/src/routes/settings.test.ts bridge/src/app.ts bridge/src/config.ts bridge/src/confi |
| LFOLD-T4 | Scan: in-use filter, identity by name | developer | dropped | – | LFOLD-T1 | bridge/src/library/scan.ts bridge/src/library/scan.test.ts |
| LFOLD-T5 | Settings folder picker UI, Sync note | developer | dropped | – | LFOLD-T1 | src/lib/bridge.ts src/lib/bridge.test.ts src/features/settings/BridgeConnectDialog.tsx src/features/settings/BridgeConne |
| LFOLD-T6 | Migration 0004: sync_library prune | dba | dropped | – | – | supabase/migrations/0004_library_sync_prune.sql supabase/migrations/0004_library_sync_prune.down.sql supabase/tests/libr |
| LFOLD-T7 | Picker hardening: bin, one line, bytes | developer | dropped | – | LFOLD-T2 | bridge/src/settings/pickFolder.ts bridge/src/settings/pickFolder.test.ts |
| LFOLD-T8 | Shape-based folder normalisation | developer | dropped | – | LFOLD-T3 | bridge/src/config.ts bridge/src/config.test.ts |
| LFOLD-T9 | Scan: extra-folder hiding rule, test gaps | developer | dropped | – | LFOLD-T4 | bridge/src/library/scan.ts bridge/src/library/scan.test.ts bridge/src/library/lsyn.qa.test.ts |
| LFOLD-T10 | Dialog: re-check list after pick | developer | dropped | – | LFOLD-T5 | src/features/settings/BridgeConnectDialog.tsx src/features/settings/BridgeConnectDialog.test.tsx |
| LFOLD-T11 | Migration 0004 header, prune guard tests | dba | dropped | – | LFOLD-T6 | supabase/migrations/0004_library_sync_prune.sql supabase/tests/library_sync_prune.sql |
| LFOLD-T12 | Move 0004 down script, header as applied | dba | dropped | – | LFOLD-T11 | supabase/rollback/0004_library_sync_prune.down.sql supabase/migrations/0004_library_sync_prune.down.sql supabase/migrati |

## [LIBRARY] LMAN — Library as a user-managed list with import · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| LMAN-T1 | Live RLS tests for plain insert and import | dba | done | – | – | supabase/tests/rls.live.test.ts |
| LMAN-T2 | Shared contracts: item draft, slim scan shape | developer | done | – | – | shared/library.ts shared/library.test.ts shared/bridgeSettings.ts shared/bridgeSettings.test.ts |
| LMAN-T3 | Bridge: user-scope scan reader | developer | done | – | LMAN-T2 | bridge/src/library/scan.ts bridge/src/library/scan.test.ts bridge/src/library/testFixture.ts bridge/src/library/enabled. |
| LMAN-T4 | Bridge: drop extraPluginDirs from config and settings | developer | done | – | LMAN-T3 | bridge/src/config.ts bridge/src/config.test.ts bridge/src/routes/settings.ts bridge/src/routes/settings.test.ts |
| LMAN-T5 | Client data layer: api, model, hooks | developer | done | – | LMAN-T2 | src/features/library/api.ts src/features/library/api.test.ts src/features/library/model.ts src/features/library/model.te |
| LMAN-T6 | Add/edit item form dialog | developer | done | – | LMAN-T5 | src/features/library/ItemFormDialog.tsx src/features/library/ItemFormDialog.test.tsx |
| LMAN-T7 | Import dialog and bridge scan client | developer | done | – | LMAN-T5 | src/features/library/ImportDialog.tsx src/features/library/ImportDialog.test.tsx src/lib/bridge.ts src/lib/bridge.test.t |
| LMAN-T8 | Remove Not found and plugin tree from views | developer | done | – | LMAN-T5 | src/features/library/LibraryList.tsx src/features/library/LibraryList.test.tsx src/features/library/LibraryDetail.tsx sr |
| LMAN-T9 | Library page: remove Sync, add Add and Import | developer | done | – | LMAN-T6 LMAN-T7 LMAN-T8 | src/features/library/LibraryPage.tsx src/features/library/LibraryPage.test.tsx |
| LMAN-T10 | Settings: no extra folders field | developer | done | – | LMAN-T2 | src/features/settings/BridgeConnectDialog.tsx src/features/settings/BridgeConnectDialog.test.tsx |
| LMAN-T11 | Shared file parsers; scan reuses them | developer | done | – | – | shared/libraryFiles.ts shared/libraryFiles.test.ts shared/library.ts shared/library.test.ts bridge/src/library/frontmatt |
| LMAN-T12 | Save as merge upsert; classify | developer | done | – | – | src/features/library/api.ts src/features/library/api.test.ts src/features/library/hooks.ts src/features/library/hooks.te |
| LMAN-T13 | CSP allows GitHub hosts | devops | done | – | – | vercel.json |
| LMAN-T14 | Live test: merge upsert | dba | done | – | – | supabase/tests/rls.live.test.ts |
| LMAN-T15 | Drop reader and item builders | developer | done | – | LMAN-T11 | src/features/library/dropFiles.ts src/features/library/dropFiles.test.ts src/features/library/addSources.ts src/features |
| LMAN-T16 | GitHub reader: every plugin in repo | developer | done | – | LMAN-T11 | src/features/library/github.ts src/features/library/github.test.ts |
| LMAN-T17 | Add dialog; remove form and Edit | developer | done | – | LMAN-T12 LMAN-T15 LMAN-T16 | src/features/library/ItemTickList.tsx src/features/library/ItemTickList.test.tsx src/features/library/AddItemDialog.tsx  |
| LMAN-T18 | List filters, plugin chips, plugin tag | developer | done | – | LMAN-T17 | src/features/library/model.ts src/features/library/model.test.ts src/features/library/LibraryList.tsx src/features/libra |

## [LIBRARY] LPROJ — Library reads chosen projects and marketplace roots · todo

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| – | no tickets | | | | | |

## [PROMPTS] PELAY — Responsive Edit prompt layout · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| PELAY-T1 | Editor layout: no fixed heights, responsive | developer | done | – | – | src/features/prompts/PromptEditor.tsx src/features/prompts/VariablePanel.tsx src/features/prompts/PromptEditorPage.tsx s |

## [GENERATOR] STPL — Generated prompts save as templates · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| STPL-T1 | Save dialog: template default and switch | developer | done | – | – | src/features/generator/SaveToStoreDialog.tsx src/features/generator/SessionPage.tsx src/features/generator/tests/ |

## [APP] UISET — Bulk delete, prompt detail, connection settings · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| UISET-T1 | Admin role gate, drop email hash | developer | done | – | – | src/features/auth/AuthProvider.tsx src/features/auth/schema.ts src/features/auth/fakeSupabase.ts src/features/auth/ scri |
| UISET-T2 | Bridge config file and bridge:token | developer | done | – | – | bridge/src/config.ts bridge/src/config.test.ts bridge/src/env.ts bridge/src/env.test.ts bridge/src/env-isolation.test.ts |
| UISET-T3 | Prompts multi-select bulk delete | developer | done | – | – | src/features/prompts/api.ts src/features/prompts/api.test.ts src/features/prompts/hooks.ts src/features/prompts/PromptLi |
| UISET-T4 | Runtime Supabase config and connect screen | developer | done | – | UISET-T1 | src/lib/connection/supabaseConfig.ts src/lib/connection/supabaseConfig.test.ts src/lib/env.ts src/lib/env.test.ts src/ma |
| UISET-T5 | Bridge CORS guard, Vite without proxy | developer | done | – | UISET-T1 UISET-T2 | bridge/src/guard.ts bridge/src/guard.test.ts shared/allowedOrigin.ts shared/allowedOrigin.test.ts bridge/src/app.ts brid |
| UISET-T6 | Prompt detail dialog with Copy | developer | done | – | UISET-T3 | src/features/prompts/PromptCard.tsx src/features/prompts/PromptDetailDialog.tsx src/features/prompts/PromptDetailDialog. |
| UISET-T7 | Library row delete and multi-select | developer | done | – | UISET-T3 | src/features/library/api.ts src/features/library/api.test.ts src/features/library/hooks.ts src/features/library/LibraryL |
| UISET-T8 | Bridge settings API, live timeout and dirs | developer | done | – | UISET-T5 | bridge/src/routes/settings.ts bridge/src/routes/settings.test.ts shared/bridgeSettings.ts shared/bridgeSettings.test.ts  |
| UISET-T9 | Sign-in screen Settings for Supabase | developer | done | – | UISET-T4 | src/features/auth/LoginPage.tsx src/features/auth/LoginPage.test.tsx src/app/PublicLayout.tsx src/features/settings/Logi |
| UISET-T10 | Browser bridge client with stored pairing | developer | done | – | UISET-T8 | src/lib/connection/bridgeConfig.ts src/lib/connection/bridgeConfig.test.ts src/lib/bridge.ts src/lib/bridge.test.ts src/ |
| UISET-T11 | Shell Settings menu and Bridge dialog | developer | done | – | UISET-T9 UISET-T10 | src/features/settings/SettingsMenu.tsx src/features/settings/SettingsMenu.test.tsx src/features/settings/SupabaseConnect |
| UISET-T12 | Hosted gate for new bridge surfaces | developer | done | – | UISET-T11 | scripts/verifyDist.ts scripts/verifyDist.test.ts src/app/hosted.test.tsx |
| UISET-T13 | Heart icon, icon colours, hover ripple | developer | done | – | UISET-T11 UISET-T6 UISET-T7 | src/components/FavoriteToggle.tsx src/components/FavoriteToggle.test.tsx src/app/navigation.ts src/index.css src/app/Lay |
| UISET-T14 | Docs: env, pairing, admin role | developer | done | – | UISET-T9 UISET-T5 | .env.example .team/docs/runbooks/prompt-store.md README.md |

## [DEPLOY] VDEP — Vercel builds master without system env · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| VDEP-T1 | Branch filter via git.deploymentEnabled | devops | done | – | – | vercel.json .team/docs/runbooks/deploy-vercel.md |
