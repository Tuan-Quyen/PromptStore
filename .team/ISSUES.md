# Issues

> Generated from `.team/stories/*.json` and `.team/backlog.json` by the plugin — do not edit; the hooks move statuses.

Next ID: I95

| ID | Title | Type | Severity | Priority | Area | Status | Story | Source |
|---|---|---|---|---|---|---|---|---|
| I1 | Run RLS live test and apply migration | debt | major | P3 | DB | open | – | prompt-store-m1, -finish qa, notRun |
| I2 | Check real login, reload, expiry, admin:create | debt | major | P3 | AUTH | open | – | prompt-store-m1, auth-admin-bootstrap qa, notRun |
| I14 | Run M2 live DB checks (AC13, AC16, AC19, | debt | major | P3 | DB | open | – | prompt-store-m2 qa run, notRun |
| I22 | Live check: claude.exe tree kill, 50-file, schema | debt | major | P3 | BRIDGE | open | – | prompt-store-core qa run, notRun |
| I25 | Live generator and builder save walkthrough, real Supabase | debt | major | P3 | GENERATOR | new | – | prompt-store-genui, -finish qa, notRun |
| I66 | Verify 0002 up-down-up and run rls.live tests (AC5, | debt | major | P3 | DB | new | – | library-catalog qa notRun, R14, R17 |
| I6 | Template delete bumps derived prompts updated_at | bug | minor | P3 | DB | open | – | prompt-store-m1#F4 |
| I7 | Category name stored untrimmed | bug | minor | P3 | DB | open | – | prompt-store-m1#F5 |
| I8 | Migration lock note understates auth.users lock | debt | minor | P3 | DB | open | – | prompt-store-m1#F6 |
| I9 | Vite config extensionless imports warn on start | debt | minor | P3 | SETUP | open | – | prompt-store-m1 qa run, spec-17 |
| I10 | No explicit table grants to authenticated | bug | minor | P3 | DB | needs-info | – | prompt-store-m1#F7 |
| I11 | Plain insert before RPC suppresses Other | bug | minor | P3 | DB | open | – | fix-i3-i5#F3 dba review |
| I12 | Design docs still say security invoker, UPDATE-only trigger | debt | minor | P3 | DB | open | – | fix-i3-i5 qa run, spec drift |
| I13 | Typed asterisk in search also matches any char | bug | minor | P3 | PROMPTS | open | – | prompt-store-m2#F4 |
| I15 | Check AC49 focus ring, AC50 no h-scroll live | debt | minor | P3 | UI | open | – | prompt-store-m2 qa run, notRun |
| I16 | Search query can span title/content boundary | bug | minor | P3 | DB | open | – | prompt-store-m2 qa run, AC17 |
| I17 | Quadratic pickTag blocks bridge event loop | bug | minor | P3 | BRIDGE | open | – | prompt-store-core#F3 |
| I18 | History message payload and at unbounded | bug | minor | P3 | GENERATOR | open | – | prompt-store-core#F4 |
| I19 | zipEntries trusts unvalidated export name | bug | minor | P3 | EXPORT | open | – | prompt-store-core#F5 |
| I21 | checkFiles throws on non-string file value | bug | minor | P3 | GENERATOR | open | – | prompt-store-core#F8 |
| I23 | Check Linux/macOS kill and real client-disconnect abort | debt | minor | P3 | BRIDGE | open | – | prompt-store-core qa run, notRun |
| I24 | Install gitleaks and run secret scan | debt | minor | P3 | SETUP | open | – | prompt-store-core qa run, notRun |
| I26 | Check dark theme, Tab order, 1024px, screen reader | debt | minor | P3 | UI | new | – | builder/genui/finish qa runs, notRun |
| I27 | Edited files skip size cap before save/refine | bug | minor | P3 | GENERATOR | new | – | prompt-store-genui#F1 |
| I28 | Preview drops value of __proto__ variable | bug | minor | P3 | BUILDER | new | – | prompt-store-builder#F1 |
| I30 | Preview differs from Copy for U+E000, {{ a | bug | minor | P3 | BUILDER | new | – | prompt-store-builder#F3 |
| I32 | Cancel during assistant write leaves orphan pair | bug | minor | P3 | GENERATOR | new | – | prompt-store-genui#F2, not reproduced |
| I33 | Interrupted alert flashes before autostart | bug | minor | P3 | GENERATOR | new | – | prompt-store-genui#F3 |
| I34 | BridgeProgress does not focus Cancel button | bug | minor | P3 | GENERATOR | new | – | prompt-store-genui leftovers |
| I35 | Copy disabled without hint on blank render | enhancement | minor | P3 | BUILDER | new | – | prompt-store-builder leftovers |
| I37 | RefineChat panel not collapsible | enhancement | minor | P3 | GENERATOR | new | – | prompt-store-genui leftovers |
| I43 | Export disabled on any dirty field | bug | minor | P3 | EXPORT | new | – | prompt-store-finish, stricter than AC58 |
| I45 | __proto__ path dropped from zip | bug | minor | P3 | EXPORT | new | – | prompt-store-finish#F1, security |
| I46 | .env.example BRIDGE_TOKEN example looks real | bug | minor | P3 | SETUP | new | – | prompt-store-finish#F2, security |
| I47 | Run npm run dev check (AC51, SHA256 guard) | debt | minor | P3 | SETUP | new | – | prompt-store-finish, auth-admin-bootstrap qa, notRun |
| I48 | Bare npx vitest run starts live project | debt | minor | P3 | TEST | new | – | prompt-store-finish qa incident |
| I49 | CI runs twice on PR branches | debt | minor | P3 | CI | new | – | prompt-store#F1, infra review |
| I50 | CI cancel-in-progress also cancels main runs | debt | minor | P3 | CI | new | – | prompt-store#F2, infra review |
| I51 | CI actions pinned by tag, not SHA | debt | minor | P3 | CI | new | – | prompt-store#S1, security |
| I52 | CI checkout leaves GITHUB_TOKEN in .git/config | debt | minor | P3 | CI | new | – | prompt-store#S2, security |
| I53 | DB rollback leaves 0001 schema_migrations row | debt | minor | P3 | DB | new | – | release dba N2 |
| I56 | Run npm audit and vite build | debt | minor | P3 | SETUP | new | – | release qa, notRun |
| I57 | Install actionlint, see first GitHub Actions run | debt | minor | P3 | CI | new | – | release qa, notRun |
| I58 | Bare 422 treated as admin exists | bug | minor | P3 | SETUP | new | – | auth-admin-bootstrap#F3, security |
| I59 | getEnv throw leaves auth status loading | bug | minor | P3 | AUTH | new | – | auth-admin-bootstrap#F6, review |
| I60 | Admin email SHA-256 guessable by dictionary | enhancement | minor | P3 | AUTH | new | – | auth-admin-bootstrap#F2, accepted local |
| I61 | Specs still name VITE_ADMIN_EMAIL | debt | minor | P3 | DOCS | new | – | auth-admin-bootstrap qa, spec drift |
| I62 | Scan route lacks single-flight | bug | minor | P3 | LIBRARY | new | – | library-catalog#F2, qa run |
| I63 | Truncated alert always says Too many items | bug | minor | P3 | LIBRARY | new | – | library-catalog#F3, qa run |
| I64 | Quadratic comment regex stalls frontmatter parse | bug | minor | P3 | LIBRARY | new | – | library-catalog#F4, qa run |
| I65 | NUL in scanned description fails whole Sync | bug | minor | P3 | LIBRARY | new | – | library-catalog#F5, qa run |
| I67 | Live Generator turn with Library items on real | debt | minor | P3 | GENERATOR | new | – | library-catalog qa notRun, R12, R13 |
| I68 | Check scan on real ~/.claude and Claude desktop | debt | minor | P3 | LIBRARY | new | – | library-catalog qa notRun, R9, R10 |
| I71 | Quick-add inserts at stale selection range | bug | minor | P3 | PROMPTS | new | – | prompts-template-editor F2 |
| I72 | No DB-side size cap on prompts.variables | debt | minor | P3 | DB | new | – | prompts-template-editor F3, F4 |
| I73 | Live check hint and e.g. in quick-use dialog | debt | minor | P3 | PROMPTS | new | – | prompts-template-editor qa notRun, AC18-AC22 |
| I74 | Live glass check: login, session screen, fallback | debt | minor | P3 | UI | new | – | prompts-template-editor qa notRun, AC30-32, E11, E17 |
| I75 | Live check ui-refresh: login, inbox drafts, history rows | debt | minor | P3 | UI | new | – | ui-refresh qa notRun |
| I76 | Live check card star click, focus after failed | debt | minor | P3 | PROMPTS | new | – | prompts-quick-use qa notRun, PQU-E1 |
| I77 | Verify 0003 applied as prompt_variables; run live asserts | debt | minor | P3 | DB | new | – | prompts-template-editor qa notRun, migration name differs |
| I38 | healthCopy duplicates HealthBadge reasons | debt | trivial | P3 | GENERATOR | new | – | prompt-store-genui leftovers |
| I39 | Router test heading assertion race-prone | debt | trivial | P3 | TEST | new | – | prompt-store-genui#F4 |
| I40 | src/main.test.tsx timed out once under load | debt | trivial | P3 | TEST | new | – | genui, finish full-run flake |
| I41 | Four react-refresh lint warnings in generator | debt | trivial | P3 | GENERATOR | new | – | genui, finish lint |
| I42 | Stale test name in generatorFlow test | debt | trivial | P3 | TEST | new | – | prompt-store-genui#F5 |
| I55 | README says dev checks .env, only bridge vars | debt | trivial | P3 | DOCS | new | – | release devops, README section 4 |
| I69 | Library list load-fail and bridge-down live checks | debt | trivial | P3 | LIBRARY | new | – | library-catalog qa notRun, AC8, E13 |
| I78 | Hosted bundle still ships library scan sync mutation | debt | minor | – | LIBRARY | new | – | DEPLOY#F1 |
| I79 | CSP connect-src hardcodes Supabase origin | debt | minor | – | CI | new | – | DEPLOY#F4 |
| I80 | verifyDist tests skip secret-key and CSP hash checks | debt | minor | – | TEST | new | – | DEPLOY#F8 |
| I81 | Removed frontmatter argument-hint is never cleared | bug | minor | – | LIBRARY | new | escaped GLEAN | GLEAN dba gate, user 2026-12-10 |
| I82 | Second empty-Library turn gets stale reminder | bug | minor | – | GENERATOR | new | escaped GLEAN | GLEAN code-reviewer F5, user 2026-12-10 |
| I83 | Khmer default-ignorable chars survive cleaner | bug | minor | – | LIBRARY | new | escaped GLEAN | GLEAN security round 1, user 2026-12-10 |
| I84 | Library search or() escaping unverified live | debt | minor | – | LIBRARY | new | – | PAGE gates 2026-12-11 |
| I90 | genIcons validatePart allowlist lacks unit test | debt | minor | – | UI | new | – | VIVID gates 2026-12-11 |
| I91 | No drift test for generated icon data | debt | minor | – | UI | new | – | VIVID gates 2026-12-11 |
| I92 | validateAnimCss denylist is bypassable | debt | minor | – | UI | new | – | VIVID gates 2026-12-11 |
| I93 | CopyButton copied check icon has no motion | enhancement | minor | – | UI | new | – | ICON gates 2026-12-11 |
| I94 | FavoriteToggle heart never turns pink on hover | bug | minor | – | UI | fixed | I94 | VIVID gates 2026-12-11 |
| I85 | listPage awaits commands head count serially | debt | trivial | – | LIBRARY | new | – | PAGE gates 2026-12-11 |
| I86 | Tag chip counts truncated past 1000 prompts | debt | trivial | – | PROMPTS | new | – | PAGE gates 2026-12-11 |
| I87 | No GIN index on prompts.tags | debt | trivial | – | DB | new | – | PAGE gates 2026-12-11 |
| I88 | useSaveDraft leaves tag chip counts stale | bug | trivial | – | PROMPTS | new | – | PAGE gates 2026-12-11 |
| I89 | servePage test double sorts by localeCompare, DB differs | debt | trivial | – | TEST | new | – | PAGE gates 2026-12-11 |
| I20 | Template regex quadratic on unclosed "{{a\ | bug | – | – | P3 | open | – | open |
