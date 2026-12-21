# dictionary-generator — frontend design

Follows: `frontend-design/DESIGN.md`

> Story DICT. Read-only Dictionary of keyword tags (1 shared core + 31 domains = 32 scopes, 1,299 keywords); a click shows the Vietnamese meaning.
> Generator: one plain idea → Generate → a professional prompt. The Generator chooses the keywords and installed items itself; the user picks nothing.
> Contract: `.team/stories/DICT.json`. Boards: `.team/research/dictionary-generator/*.dc.html`. Out: Workflow board, editing the dictionary, scan changes.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin (local or hosted) | Look up what a professional keyword means, by domain or by search | weekly |
| Amateur on the local app (knows no domain and no technical term) | Turn one plain idea, often Vietnamese ("làm app bán bánh online"), into a professional prompt | daily |

## Flows
- FL1 Look up: Dictionary → Core technical open by default → pick a domain → click a keyword → its meaning opens under that section → click again or Esc closes. Error: the Supabase read fails → ErrorState + Retry (refetch). Not seeded → ST16.
- FL2 Search: type in search (`/` focuses) → results from every domain, grouped by domain → click a keyword → meaning. Cancel: Esc or Clear search returns to the selected domain. 0 hits → EmptyState + Clear search.
- FL3 Shared core: a technical domain shows "Shared from Core technical" chips (its core sections) → a chip opens that core section's keywords inline → click a keyword → meaning. "Open Core technical" goes to the core scope.
- FL4 Generate: type one idea → Generate → S3 shows progress (choosing keywords, then writing the prompt) → result. No other step, choice or question.
  - Cancel: in either phase, back to the saved idea with Generate. Error: only a failed prompt-writing call is an error; Retry keeps the keywords already chosen.
  - Dictionary missing or the keyword step fails: the run goes on without keywords, and nothing on screen says so.
- FL6 Remove (optional): call line → Remove deletes that line from the prompt text at once, no Claude call.
- FL7 Refine keeps the chosen keywords (unseen) and the remaining call lines. New idea starts clean.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| S1 Dictionary | `/dictionary?domain=<slug>&q=<text>` (local and hosted) | none (read-only; search is the main control) | dictionary.test.ts::32 domains… · DictionaryPage.test.tsx::clicking a keyword tag shows its meaning · api.test.ts::… fails on a short read (ST4) |
| S2 Generator idea | `/generator` (local only) | Generate | AC3, AC12 (an idea alone is enough) |
| S3 Generator session: progress, then result | `/generator/:sessionId` (local only) | Cancel while running; Save to store on the result (unchanged) | AC3, AC11 (keywords chosen silently, or none) · AC4 (call lines) · AC13 (no keyword list) |
- Every screen maps to an AC. The bridge, SQL and seed-script ACs (P2 rule, no Library list, `dictionary.sql`, `dictionarySeed.test.ts`) have no UI of their own.
- Hosted (ADR-0009): S1 yes, same Supabase read as local after sign-in, no bridge (Main board "On Vercel … the dictionary … still work"); S2, S3 redirect to `/prompts` as today.
- Data: one cached dictionary query shared by S1 and the keyword step (`system-design/dictionary-generator.md` Read path). No copy in the app, so no offline fallback.
- Nav: "Dictionary" in Tools after Generator history, in both builds (on hosted it is the only Tools item). `?domain` unknown → Core technical, no error; `q` and `domain` use `replace`.

## S1 Dictionary — layout and content
- PageHeader: title "Dictionary", description "1 shared core and 31 domains, 1,299 keywords. Click a keyword to see its meaning. The Generator uses these keywords."
  - Counts are computed from the loaded data; before that, and in ST4 or ST16, the first sentence is left out. Search under the header, outside the scroller.
- Left pane `nav aria-label="Domains"`: one `h2` per group, board order (Technical, Product and management, Data and AI, Creative and content, Business).
- Technical starts with the Core technical item ("Shared by every technical domain", sage tint), then its 13 domains. Item = link: name + count (`tabular-nums`, muted), `aria-current` when open.
- Right pane (`aria-live="polite"` on the H2 only): H2 = domain name, or "N results" while searching. Technical domains with core links: well "Shared from Core technical" + section chips (`aria-expanded`) → one open core section shows its tags + "Open Core technical" link.
- Sections: `h3` per section (e.g. Languages, Framework, Quality), tags as chip buttons in a wrap row. Tag = disclosure: `aria-expanded` + `aria-controls`; open tag = pressed chip style. One meaning open per page.
- Meaning panel (level 2 card, under the section row, `lang="vi"` on both lines): keyword (semibold, English) · meaning `m` (text-sm) · note `i` (text-sm muted). Esc or the tag again closes; focus stays on the tag. Keywords only, no examples.
- Search: matches keyword text (case-insensitive, contains) across all 32 scopes; results grouped by domain (`h3` = domain name); a keyword in two domains shows under each with that domain's meaning.

## S2 Generator idea — layout and content
- Same card and `max-w-[720px]` column. Content, in order: "Your idea" textarea (autofocus), hint + counter, health Alert when the bridge is not OK, Generate. Nothing else.
- Removed: Keywords section, "From your Library" section, "Sent with your idea" preview, their hints, counts, warnings and Retry buttons. No words about domains, keywords, links, dictionary or scan on this page.
- Dictionary and scan load in the background when the page opens; their loading, failure or emptiness is never shown here and never disables Generate.

## S3 Generator session — progress
- The idea stays visible. One BridgeProgress card (status, elapsed seconds, Cancel), no chips or choices. The text follows the real step:
  1. "Choosing the right keywords for your idea…" (includes any wait for the dictionary)
  2. "Writing your prompt…" (replaces "Generating files…")
- Step 1 is skipped when there is no dictionary. Step 1 failing or timing out moves to step 2 with no alert and no question.
- The elapsed counter covers the whole run; it does not restart at step 2.
- Reload or Back before the first call: the idea + Generate. The line "Your keywords and links were not kept…" is removed.

## S3 Generator result — changes
- The prompt text starts with the call lines (if any), a blank line, then Claude's body. Editor, preview, refine chat and Save to store are unchanged.
- Keywords are used silently: no keyword list, meaning, count or "without keywords" notice on this page. Meanings live on S1 only.
- "Sent with this prompt" is replaced by one level 2 section under the editor:
- **Installed tools used** (`h2`), hint "Already installed on this computer. The prompt starts by telling Claude to use them."
  - One row per call line: type icon (Skill amber `book-open`, Plugin violet, MCP server teal `plug`), the line in mono, "Remove" (ghost, sm, `aria-label` "Remove <name>"). At most 5.
  - The list mirrors the text: a row shows only while its exact line is in the editor. Removed or hand-deleted lines leave the list and are not saved as references. Focus moves to the next row, else the editor.
  - Nothing matched: the whole section is hidden.
- Call lines (user decision 2026-12-18, verbatim forms): `Use the Skill tool: <name>` · `Use the plugin: <name>` · `Use the MCP server: <name>`. Turned-off items are never added.

## Questions from Claude
- None: the chain asks no questions and fills gaps with assumptions, stated in the result summary (`generate.ts:buildSpecPrompt`). An amateur always gets a prompt from one idea.
- If a later story adds questions: language of the idea, everyday words, no technical terms, ready answers to tap, and a "Not sure, you decide" answer on each.

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| S1 | ST1, ST16 (not seeded) | ST2 | ST3 | n/a (search only) | ST4 | ST5 |
| S2 | ST20 | ST21 | → S3 | ST22 | ST23 | ST5, health Alert (existing) |
| S3 progress | existing (session not found) | ST25 | → result | n/a | ST26 | health Alert (existing) |
| S3 Installed tools | hidden | n/a (added before the result shows) | ST30 | n/a | ST31 | existing |
- ST1 Search 0 hits: EmptyState (`search-x`) "No keyword matches “x”" + Clear search (outline). A keyword with no meaning (blocked by the data test) shows "No meaning yet." muted.
- ST2 Query pending: skeleton = domain list 10 rows + 3 sections of 8 tags, `aria-busy`; search disabled. `domain` and `q` stay in the URL and apply once loaded. A cached dictionary shows at once, no skeleton.
- ST3 Domain view or results; one meaning open.
- ST4 Read failed (network, missing table, short read, bad shape): never a partial dictionary. ErrorState "Couldn't load the dictionary", hint "Check your connection and try again." + Retry; search and domain list hidden.
  - Retry refetches the query (no page reload) and shows ST2 meanwhile; focus moves to the H1, because Retry unmounts.
- ST5 Signed out → `/login` (RequireAdmin, as every screen); no per-screen permission.
- ST16 S1, read succeeded with 0 domains (tables exist, not seeded): EmptyState (`book-a`) "The dictionary is empty", hint "No keywords have been added to Supabase yet." + Check again (outline, refetch). Search and domain list hidden. Not an error, not ST1.
  - Check again keeps its place and focus, shows `Loader2` while fetching; still empty → `aria-live` "The dictionary is still empty."
- ST20 Idea empty: placeholder example; Generate enabled (validates on submit).
- ST21 Creating the session: "Generating…", `aria-busy`, textarea disabled (existing).
- ST22 Blank or over 4,000 characters: existing messages under the field; focus the field.
- ST23 Session not created: existing Alert "Couldn't start the session. Try again."; idea kept.
- ST25 Progress steps 1 and 2. Canceling: existing "Canceling…".
- ST26 Prompt writing failed: existing TurnErrorAlert + Retry; Retry goes straight to step 2 when keywords were already chosen.
- ST30 Rows with call lines; during a refine, "Remove" is disabled (the chat shows progress). ST31 Scan failed or not ready in time: section hidden; no line, since the prompt is complete without it.

## Layout
| Screen | Small (375) | Large (1280) |
|---|---|---|
| S1 | One column: search, domain groups as wrapping chip rows (open group shown, others under an "All domains" disclosure), then the domain pane; picking a domain focuses its H2 | Header + search outside the scroller; domains `w-64`, content `minmax(0,1fr)`, each scrolls |
| S2 | Single column; Generate full width | `max-w-[720px]` column: idea, Generate |
| S3 | One column: editor, Installed tools used, refine chat, preview; a call line wraps above its Remove | Unchanged two columns; Installed tools used under the editor |

## Components
- Reuse: PageHeader, Input + Kbd, Toggle chips (`CHIP_CLASS`), Textarea, Card (level 2), Badge outline, EmptyState, ErrorState, Skeleton, Alert, BridgeProgress, TurnErrorAlert, RefineChat, Icon.
- New (feature-local): DomainList, KeywordSection, MeaningPanel (`src/features/dictionary/`, S1 only); InstalledToolsUsed (`src/features/generator/`, replace `SentWithPrompt`). No new app-level component.
- Delete: `KeywordPicker.tsx`, `LinkPicker.tsx`, `SentPreview.tsx`.
- Nav icon: Lucide `book-a` added through `scripts/genIcons.ts`, tone blue (`book-open` already means skill). If it cannot be generated, developer reports it; no reuse of an icon with another meaning.

## Copy
| Place | Text |
|---|---|
| Nav / H1 | Dictionary |
| S1 description | 1 shared core and 31 domains, 1,299 keywords. Click a keyword to see its meaning. The Generator uses these keywords. |
| Search label / placeholder | Search keywords / e.g. coroutine, socket, smoke test (press / to focus) |
| Core item | Core technical — Shared by every technical domain |
| Shared well | Shared from Core technical · Open Core technical |
| Results H2 | 1 result / 24 results |
| Dictionary read failed (S1) | Couldn't load the dictionary — Check your connection and try again. · Retry |
| Dictionary not seeded (S1) | The dictionary is empty — No keywords have been added to Supabase yet. · Check again |
| S2, S3 description | Write one idea. Claude turns it into a professional prompt. |
| S2 label / hint | Your idea / Use your own words, in any language. No technical terms needed. |
| S2 placeholder | e.g. an app to sell cakes online |
| S3 progress | Choosing the right keywords for your idea… / Writing your prompt… |
| S3 Installed tools used | Already installed on this computer. The prompt starts by telling Claude to use them. · Remove |

## Gaps: boards vs today's app
- G1 Board Generator lets the user pick keywords and builds the prompt live; replaced by automatic choice (user 2026-12-19). The full prompt exists only on S3.
- G3 ADR-0022 Q2a (no plugin-level ref) and library-local-scan A1/A4 rejected "Use the plugin: X" / "Use the Skill tool: X"; DICT decision 2026-12-18 requires them as prompt lines. Design treats them as text only: a plugin link saves no `PromptRef` → architect confirms.
- G4 `referenceText` forms (`shared/library.ts`) differ from the new call lines; whether stored refs switch to the new wording → architect.
- G5 Board "Install first" (not installed) is dropped: only installed, turned-on items are ever added.
- G6 Board sample-idea chips, "Workflows" nav and "New" badges: not adopted (demo / out of scope / no badge pattern).
- G7 Board Dictionary empty state "In the real app, you can add it here." conflicts with Out "Editing the dictionary"; dropped.
- G8 `defs/out*.json` names 11 domains in Vietnamese ("Cloud và hạ tầng", "QA và testing", …); after mapping to the board's English names all 1,299 keywords have m + i and no keyword or section is Vietnamese. Without mapping, 117 keywords have no meaning.
- G9 129 keywords appear in two scopes with different meanings (e.g. Deadlock in Core technical and Database): meanings are per domain.
- G10 Board visuals are flat white; app follows DESIGN.md (glass panel, level 2 cards, chip tokens). Board "Detected domain" is not shown.
- G11 Plugin skill call line: name form for a plugin skill (`plugin:skill` vs bare) is not on the boards → architect.

## Needs from the system design (architect)
- N1 The page must know when step 1 ends, to change the progress text. If one request covers both steps, use one text: "Choosing keywords and writing your prompt…".
- N2 Chosen keywords and matched links are saved with the session, so Retry and later refines reuse them, and reload shows the same call lines.
- N3 Step 1, including the dictionary wait, has its own time limit and cannot use up the time of prompt writing. The scan never delays the run.
- N5 One requirement per term: the same keyword from two domains is chosen once, with the domain that fits the idea.
- N6 Title matching must be strict (whole titles): a wrong call line is added without the user's check.

## Assumptions
- A1 Claude gets keyword names by domain to choose from, and only the chosen terms for writing; never meanings or notes.
- A2 The app prepends the call lines itself, so Claude cannot drop or reword them. Claude never gets the installed list or descriptions.
- A3 At most 12 keywords and 5 call lines; fewer is normal. No count or cap is shown.

## Decision log
- 2026-12-19 · Dictionary is read-only, keywords only, one meaning open at a time, shown inline under its section · user decision 2026-12-18; board layout; Out: editing
- 2026-12-19 · Dictionary is in the hosted build (read from Supabase, no bridge); Generator and Library stay bridge-only · Main board "On Vercel … the dictionary … still work"; ADR-0009
- 2026-12-19 · Dictionary is read from Supabase, no copy in the app; loading, failed read and not-seeded states on S1; Generate never blocked by them · user "dictionary phải lưu ở supabase chứ."
- 2026-12-19 · The Generator chooses keywords and installed items itself; idea page = idea + Generate; pickers and preview removed · user "the generator don't need user choose the keywords from dictionary"; replaces Q1a
- 2026-12-20 · Result page shows no keywords; they are chosen and used silently, meanings on the Dictionary page only · user "don't need show keyword used list UI in generator prompt."
- 2026-12-19 · Removing a call line is a text edit, no Claude call · it is one exact line
- 2026-12-19 · Dictionary nav item in Tools on both builds, icon `BookA` blue (DESIGN.md Icon colours, Navigation) · `book-open` already means skill
- 2026-12-19 · Library items reach Claude only as `Use the Skill tool: X` / `Use the plugin: X` / `Use the MCP server: X` · user decision 2026-12-18
