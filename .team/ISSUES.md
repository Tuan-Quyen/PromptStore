# Issues

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Next ID: I98

| ID | Title | Type | Severity | Priority | Area | Status | Story | Source |
|---|---|---|---|---|---|---|---|---|
| I14 | Live check prompt search with metacharacters | check | minor | P2 | PROMPTS | verified | – | prompt-store-m2 qa run, notRun |
| I33 | Interrupted alert flashes before autostart | bug | minor | P2 | GENERATOR | fixed | GENB | prompt-store-genui#F3 |
| I48 | Bare npx vitest run starts live project | debt | minor | P2 | TEST | fixed | TCI | prompt-store-finish qa incident |
| I56 | Run npm audit | debt | minor | P2 | SETUP | fixed | TCI | release qa, notRun |
| I68 | Live check Library scan on real ~/.claude | check | minor | P2 | LIBRARY | verified | – | library-catalog qa notRun, R9, R10 |
| I71 | Quick-add inserts at stale selection range | bug | minor | P2 | PROMPTS | fixed | TMPLB | prompts-template-editor F2 |
| I96 | verify:dist misses legacy service_role JWT | bug | minor | P2 | SETUP | fixed | LEFT | TCI gates 2026-12-24 (batch B3) |
| I1 | Run RLS live test and apply migration | debt | major | P3 | DB | wontfix | – | prompt-store-m1, -finish qa, notRun |
| I66 | Verify 0002 up-down-up and run rls.live tests (AC5, | debt | major | P3 | DB | wontfix | – | library-catalog qa notRun, R14, R17 |
| I2 | Check real login, reload, expiry, admin:create | check | minor | P3 | AUTH | verified | – | prompt-store-m1, auth-admin-bootstrap qa, notRun |
| I6 | Template delete bumps derived prompts updated_at | bug | minor | P3 | DB | wontfix | – | prompt-store-m1#F4 |
| I10 | No explicit table grants to authenticated | debt | minor | P3 | DB | fixed | DBTAG | prompt-store-m1#F7 |
| I15 | Check AC49 focus ring, AC50 no h-scroll live | debt | minor | P3 | UI | duplicate | – | prompt-store-m2 qa run, notRun |
| I19 | zipEntries trusts unvalidated export name | bug | minor | P3 | EXPORT | wontfix | – | prompt-store-core#F5 |
| I20 | Template regex quadratic on unclosed {{a/ | bug | minor | P3 | PROMPTS | fixed | TMPLB | prompt-store-core#F7 |
| I23 | Check Linux/macOS kill and real client-disconnect abort | debt | minor | P3 | BRIDGE | wontfix | – | prompt-store-core qa run, notRun |
| I25 | Live Generator walkthrough with Library links, real Supabase | debt | minor | P3 | GENERATOR | fixed | LIVE | prompt-store-genui, -finish qa, notRun |
| I26 | Check dark theme, keyboard focus, 1024px, screen reader | debt | minor | P3 | UI | fixed | LIVE | builder/genui/finish qa runs, notRun |
| I27 | Edited files skip size cap before save/refine | bug | minor | P3 | GENERATOR | fixed | GENB | prompt-store-genui#F1 |
| I34 | BridgeProgress does not focus Cancel button | bug | minor | P3 | GENERATOR | fixed | GENB | prompt-store-genui leftovers |
| I43 | Export disabled on any dirty field | bug | minor | P3 | EXPORT | wontfix | – | prompt-store-finish, stricter than AC58 |
| I45 | __proto__ path dropped from zip | bug | minor | P3 | EXPORT | wontfix | – | prompt-store-finish#F1, security |
| I46 | .env.example BRIDGE_TOKEN example looks real | bug | minor | P3 | SETUP | wontfix | – | prompt-store-finish#F2, security |
| I47 | Run npm run dev check (AC51, SHA256 guard) | debt | minor | P3 | SETUP | duplicate | – | prompt-store-finish, auth-admin-bootstrap qa, notRun |
| I53 | DB rollback leaves 0001 schema_migrations row | debt | minor | P3 | DB | wontfix | – | release dba N2 |
| I58 | Bare 422 treated as admin exists | bug | minor | P3 | SETUP | wontfix | – | auth-admin-bootstrap#F3, security |
| I59 | getEnv throw leaves auth status loading | bug | minor | P3 | AUTH | wontfix | – | auth-admin-bootstrap#F6, review |
| I60 | Admin email SHA-256 guessable by dictionary | enhancement | minor | P3 | AUTH | wontfix | – | auth-admin-bootstrap#F2, accepted local |
| I61 | Specs still name VITE_ADMIN_EMAIL | debt | minor | P3 | DOCS | wontfix | – | auth-admin-bootstrap qa, spec drift |
| I63 | Truncated alert always says Too many items | bug | minor | P3 | LIBRARY | wontfix | – | library-catalog#F3, qa run |
| I64 | Quadratic comment regex stalls frontmatter parse | bug | minor | P3 | LIBRARY | wontfix | – | library-catalog#F4, qa run |
| I65 | NUL in scanned description fails whole Sync | bug | minor | P3 | LIBRARY | wontfix | – | library-catalog#F5, qa run |
| I67 | Live Generator turn with Library items on real | debt | minor | P3 | GENERATOR | duplicate | – | library-catalog qa notRun, R12, R13 |
| I73 | Live check quick use: hint, e.g., star, focus | debt | minor | P3 | PROMPTS | fixed | LIVE | prompts-template-editor qa notRun, AC18-AC22 |
| I74 | Live visual check: login, session, fallback, inbox, history | check | minor | P3 | UI | wontfix | – | prompts-template-editor qa notRun, AC30-32, E11, E17 |
| I75 | Live check ui-refresh: login, inbox drafts, history rows | debt | minor | P3 | UI | duplicate | – | ui-refresh qa notRun |
| I76 | Live check card star click, focus after failed | debt | minor | P3 | PROMPTS | duplicate | – | prompts-quick-use qa notRun, PQU-E1 |
| I77 | Verify 0003 applied as prompt_variables; run live asserts | debt | minor | P3 | DB | wontfix | – | prompts-template-editor qa notRun, migration name differs |
| I80 | verifyDist tests skip secret-key and CSP hash checks | debt | minor | P3 | TEST | fixed | TCI | DEPLOY#F8 |
| I95 | Closing some dialogs drops focus to body | bug | minor | P3 | UI | fixed | FOCUS | LIVE#F1, live check 2026-12-24 |
| I97 | Editor loses focus in two dialog cases | bug | minor | P3 | PROMPTS | fixed | LEFT | live check 2026-12-24 after merging batch B6 |
| I7 | Category name stored untrimmed | bug | trivial | P3 | DB | fixed | LEFT | prompt-store-m1#F5 |
| I8 | Migration lock note understates auth.users lock | debt | trivial | P3 | DB | wontfix | – | prompt-store-m1#F6 |
| I9 | Vite config extensionless imports warn on start | debt | trivial | P3 | SETUP | wontfix | – | prompt-store-m1 qa run, spec-17 |
| I11 | Plain insert before RPC suppresses Other | bug | trivial | P3 | DB | fixed | LEFT | fix-i3-i5#F3 dba review |
| I12 | Design docs still say security invoker, UPDATE-only trigger | debt | trivial | P3 | DOCS | wontfix | – | fix-i3-i5 qa run, spec drift |
| I13 | Typed asterisk in search also matches any char | bug | trivial | P3 | PROMPTS | fixed | LEFT | prompt-store-m2#F4 |
| I16 | Search query can span title/content boundary | bug | trivial | P3 | DB | fixed | LEFT | prompt-store-m2 qa run, AC17 |
| I17 | Quadratic pickTag blocks bridge event loop | bug | trivial | P3 | BRIDGE | fixed | BLIB | prompt-store-core#F3 |
| I18 | History message payload and at unbounded | bug | trivial | P3 | GENERATOR | fixed | LEFT | prompt-store-core#F4 |
| I21 | checkFiles throws on non-string file value | bug | trivial | P3 | GENERATOR | fixed | GENB | prompt-store-core#F8 |
| I22 | Live check Windows claude.exe tree kill | debt | trivial | P3 | BRIDGE | wontfix | – | prompt-store-core qa run, notRun |
| I24 | Install gitleaks and run secret scan | check | trivial | P3 | SETUP | wontfix | – | prompt-store-core qa run, notRun |
| I28 | Preview drops value of __proto__ variable | bug | trivial | P3 | PROMPTS | fixed | TMPLB | prompt-store-builder#F1 |
| I30 | Preview differs from Copy for U+E000, {{ a | bug | trivial | P3 | PROMPTS | fixed | TMPLB | prompt-store-builder#F3 |
| I32 | Cancel during assistant write leaves orphan pair | bug | trivial | P3 | GENERATOR | fixed | LEFT | prompt-store-genui#F2, not reproduced |
| I35 | Copy disabled without hint on blank render | enhancement | trivial | P3 | PROMPTS | fixed | TMPLB | prompt-store-builder leftovers |
| I37 | RefineChat panel not collapsible | enhancement | trivial | P3 | GENERATOR | wontfix | – | prompt-store-genui leftovers |
| I38 | healthCopy duplicates HealthBadge reasons | debt | trivial | P3 | GENERATOR | fixed | GENB | prompt-store-genui leftovers |
| I39 | Router test heading assertion race-prone | debt | trivial | P3 | TEST | wontfix | – | prompt-store-genui#F4 |
| I40 | src/main.test.tsx timed out once under load | debt | trivial | P3 | TEST | wontfix | – | genui, finish full-run flake |
| I41 | Three react-refresh lint warnings in generator | debt | trivial | P3 | GENERATOR | wontfix | – | genui, finish lint |
| I42 | Stale test name in generatorFlow test | debt | trivial | P3 | TEST | wontfix | – | prompt-store-genui#F5 |
| I49 | CI runs twice on PR branches | debt | trivial | P3 | CI | wontfix | – | prompt-store#F1, infra review |
| I50 | CI cancel-in-progress also cancels main runs | debt | trivial | P3 | CI | fixed | TCI | prompt-store#F2, infra review |
| I51 | CI actions pinned by tag, not SHA | debt | trivial | P3 | CI | wontfix | – | prompt-store#S1, security |
| I52 | CI checkout leaves GITHUB_TOKEN in .git/config | debt | trivial | P3 | CI | fixed | TCI | prompt-store#S2, security |
| I55 | README says dev checks .env, only bridge vars | debt | trivial | P3 | DOCS | wontfix | – | release devops, README section 4 |
| I57 | Install actionlint, see first GitHub Actions run | debt | trivial | P3 | CI | wontfix | – | release qa, notRun |
| I62 | Scan route lacks single-flight | bug | trivial | P3 | LIBRARY | fixed | BLIB | library-catalog#F2, qa run |
| I69 | Library list load-fail and bridge-down live checks | debt | trivial | P3 | LIBRARY | duplicate | – | library-catalog qa notRun, AC8, E13 |
| I72 | No DB-side size cap on prompts.variables | debt | trivial | P3 | DB | fixed | DBTAG | prompts-template-editor F3, F4 |
| I79 | CSP connect-src hardcodes Supabase origin | debt | trivial | P3 | CI | wontfix | – | DEPLOY#F4 |
| I83 | Khmer default-ignorable chars survive cleaner | bug | trivial | P3 | LIBRARY | fixed | BLIB | GLEAN security round 1, user 2026-12-10 |
| I86 | Tag chip counts truncated past 1000 prompts | debt | trivial | P3 | PROMPTS | wontfix | – | PAGE gates 2026-12-11 |
| I87 | No GIN index on prompts.tags | debt | trivial | P3 | DB | wontfix | – | PAGE gates 2026-12-11 |
| I88 | useSaveDraft leaves tag chip counts stale | bug | trivial | P3 | PROMPTS | fixed | DBTAG | PAGE gates 2026-12-11 |
| I90 | genIcons validatePart allowlist lacks unit test | debt | trivial | P3 | UI | wontfix | – | VIVID gates 2026-12-11 |
| I91 | No drift test for generated icon data | debt | trivial | P3 | UI | wontfix | – | VIVID gates 2026-12-11 |
| I92 | validateAnimCss denylist is bypassable | debt | trivial | P3 | UI | wontfix | – | VIVID gates 2026-12-11 |
| I93 | CopyButton copied check icon has no motion | enhancement | trivial | P3 | UI | wontfix | – | ICON gates 2026-12-11 |
| I78 | Hosted bundle still ships library scan sync mutation | debt | minor | – | LIBRARY | wontfix | – | DEPLOY#F1 |
| I81 | Removed frontmatter argument-hint is never cleared | bug | minor | – | LIBRARY | wontfix | escaped GLEAN | GLEAN dba gate, user 2026-12-10 |
| I82 | Second empty-Library turn gets stale reminder | bug | minor | – | GENERATOR | wontfix | escaped GLEAN | GLEAN code-reviewer F5, user 2026-12-10 |
| I84 | Library search or() escaping unverified live | debt | minor | – | LIBRARY | duplicate | – | PAGE gates 2026-12-11 |
| I94 | FavoriteToggle heart never turns pink on hover | bug | minor | – | UI | fixed | I94 | VIVID gates 2026-12-11 |
| I85 | listPage awaits commands head count serially | debt | trivial | – | LIBRARY | wontfix | – | PAGE gates 2026-12-11 |
| I89 | servePage test double sorts by localeCompare, DB differs | debt | trivial | – | TEST | wontfix | – | PAGE gates 2026-12-11 |
