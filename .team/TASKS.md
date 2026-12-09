# Task board

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Sprint: none open

## Running

| Story | Title | Status | Step | Round | Open blockers | Next |
|---|---|---|---|---|---|---|
| – | | | | | | nothing open |

## [DEPLOY] DEPLOY — Deploy SPA to Vercel · done

| Ticket | Title | Owner | Status | Sprint | Depends on | Files |
|---|---|---|---|---|---|---|
| DEPLOY-T1 | Vercel config and CI build | devops | done | – | – | vercel.json .github/workflows/ci.yml package.json scripts/verifyDist.ts |
| DEPLOY-T2 | Bridge off in hosted build | developer | done | – | – | vite.config.ts src/ vitest.config.ts |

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
