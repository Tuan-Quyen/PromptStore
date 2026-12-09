# app-ui-settings — frontend design

Follows: `frontend-design/DESIGN.md` (icon colours, ripple, multi-select, connection status rules live there)

> **Budget:** ≤ 150 lines. Story UISET; ACs in contract order = UISET-AC1…AC10. Fields, limits, codes from `.team/system-design/app-ui-settings.md` § Contracts (SD). Desktop only (1024, 1440); touch = `(hover: none)`.

## Users and tasks
| User | Task | Frequency |
|---|---|---|
| Admin | Read a prompt in full, then copy it (or fill a template and copy) | daily |
| Admin | Delete several prompts or Library items; connect Supabase / the bridge | weekly / rare |

## Flows
- FL1 bulk delete prompts: tick a card's checkbox → selection bar replaces the count line, all checkboxes show → tick more (Shift+click = range; bar box = select all shown) → Delete selected → one confirm → toast, selection cleared, focus → H1.
- FL1 cancel / clear / retry: confirm Cancel or Esc → selection kept, focus → Delete selected. Clear selection or Esc in grid/bar clears. Partial failure: dialog stays, error toast, deleted cards leave (cache update, no refetch), failed items stay selected; Delete again retries.
- FL1 rules: selection = ids in the current view; changing search, category or Favorites clears it ("Selection cleared"). Card click still opens the detail; only the checkbox selects.
- FL2 detail: click card / Enter or Space on its title → S3, focus on its default button → Copy → clipboard, toast `copiedMessage(missing)`, dialog closes, focus → card title.
- FL2 cancel / error: Close, Esc, X, overlay → clipboard untouched, focus → card title. Clipboard denied → error toast, dialog stays open, focus on Copy; retry = Copy again.
- FL3 template with variables: S3 default = Fill and copy → S3 closes, `QuickUseDialog` opens (unchanged PQU flow, closes to card title). S3 Copy (outline) copies the raw template, as the card Copy icon does (PROM-AC14).
- FL4 from S3: heart toggles favorite (optimistic, dialog stays); Edit → `/prompts/:id`; Delete → S3 closes, `DeletePromptDialog` opens; cancel → card title, deleted → H1.
- FL5 Library single (bridge and hosted builds): hover/focus a row → trash → S5 → toast, row gone, open detail cleared if it was that row; focus → next row's trash, else section `h2`. Cancel → trash. Error → S5 stays + error toast.
- FL6 Library bulk: tick rows (a ticked plugin shows its children ticked + disabled; SD expands them) → bar above the list → Delete selected → S5 → toast, focus → H1. Partial as FL1. Bridge build: Sync and Delete block each other while running.
- FL7 Settings (signed in): footer Settings → S7 lists Supabase and Bridge (bridge build only) with status + summary → row → S7 closes, S8 (view-only) or S9 opens. Esc → focus Settings.
- FL8 Supabase from the login screen (S10, signed out): Settings → S7 (Supabase row only, both builds; no Bridge before sign-in) → row → S8 editable → Connect → Connecting… (fields read-only) → "Connected to <host>. Reloading…" → page reloads to S10. Error: status-line message, field at fault `aria-invalid` + focus. Retry = Connect.
- FL8 cancel: Cancel / Esc while connecting aborts; the saved connection is kept (never saved on failure, SD); focus → Settings button. Forget saved connection (only when source = saved) → clears and reloads to build defaults or first run.
- FL8 login probe: S10 probes on open; failure → warning mark on its Settings button + Alert "Can't reach your Supabase project" with Open settings (→ S8 editable). Sign-in form stays usable.
- FL9 Supabase signed in: S8 view-only: status chip, Project URL, full publishable key, source (saved in this browser / build default), note "sign out to change". Check again re-runs the probe. No inputs, Edit, Disconnect or Forget.
- FL10 first run (no stored value, no valid build default): pre-router screen with the sign-in look, form disabled, Connect → S8 editable → FL8 → reload to S10. Focus: Connect on load.
- FL11 bridge connect: S9 → Address (default `http://127.0.0.1:8787`) + Access token (from `npm run bridge:token`) → Connect → Connecting… (10 s) → Connected (focus Close) or error. Cancel aborts; failure never saves; a stored pairing stays live.
- FL11 reconnect: when paired, Address editable, token blank with placeholder "Saved — leave blank to keep"; Reconnect with a blank token keeps the stored one.
- FL12 bridge settings (paired only): timeout, extra folders → Save → Saving… → toast "Bridge settings saved" (next run / scan). Port and allowed origin read-only (edit `.data/bridge.json`, restart). Disconnect → confirm → Not connected.

## Screens
| Screen | Route | Primary action | Covers ACs |
|---|---|---|---|
| S1 Prompt list + selection bar | `/prompts` (+ Favorites, category) | New prompt (header); bar: Delete selected (outline destructive) | AC1, AC5, AC6 |
| S2 Delete prompts confirm | overlay on S1 | Delete N prompts | AC1 |
| S3 Prompt detail dialog | overlay on S1 | Copy (plain) / Fill and copy (template with variables) | AC3, AC4 |
| S4 Library list: row trash + selection bar (both builds) | `/library` | Sync (header, bridge build); bar: Delete selected | AC2, AC5, AC6 |
| S5 Delete from Library confirm (1 or N) | overlay on S4 | Delete from Library / Delete N items | AC2 |
| S6 Shell sidebar (icons, heart, Settings item) | all protected | none | AC4–AC7, AC9 |
| S7 Settings popover | S6 footer | none (rows open S8/S9) | AC7, AC9 |
| S8 Supabase dialog: editable (signed out) / view-only (signed in) | overlay | Connect / Close | AC7, AC8 |
| S9 Bridge dialog (bridge build) | overlay | Connect / Save | AC7, AC9 |
| S10 Login screen: Settings entry + first run (replaces `ConfigErrorScreen`) | `/login`, pre-router | Sign in / Connect | AC7, AC8 |
| S11 HealthBadge popover (copy + action) | S6 footer | Check again | AC7 |

## State matrix
| Screen | Empty | Loading | Success | Validation error | System error | No permission |
|---|---|---|---|---|---|---|
| S1 | existing EmptyStates (Favorites: `Heart`, new copy); no checkboxes | skeleton grid, no bar | bar "N selected"; selected card `border-primary` + ticked box | n/a | all failed: toast, selection kept. Partial: deleted leave, failed stay selected, toast with counts | non-admin: existing "not allowed" (new copy) |
| S2 / S5 | n/a | destructive button "Deleting…" + `aria-busy`; Cancel, Esc disabled | toast, closes | n/a | dialog stays + error toast | as S1 |
| S3 | no description / category → omitted | none (rows carry full `content`) | Copy toast, closes; missing refs → warning Alert above content | n/a | clipboard denied → toast, stays open | as S1 |
| S4 | "Nothing synced yet" / no match (existing); no bar | ListSkeleton; no boxes or trash | bar as S1; ticked plugin → children ticked + disabled | n/a | as S1 | as S1 |
| S7 | — | row chip `Checking…` (Supabase probe on open; bridge health) | chip (icon + text) + summary | n/a | chip per error code | hosted: Supabase row only |
| S8 editable | prefilled from resolved config | `Loader2`, fields `readOnly`, Connect `aria-busy`; Cancel aborts | `CircleCheck` + reload | `invalid_url`, `secret_key`, `host_not_allowed`, empty, > 512: under field | `invalid_key`, `timeout`, `unreachable`, `unexpected`: status line | n/a |
| S8 view-only | — | chip Checking… | Connected + URL + full key + source | n/a | chip error + message + Check again; nothing editable | n/a |
| S9 not paired / error | Address default, token empty; Not connected | as S8 | `CircleCheck` + "Claude CLI <version>"; CLI missing → `TriangleAlert` | Address not `http://127.0.0.1:<port>` or `http://localhost:<port>`, token < 32: under field | `unreachable`, `unauthorized` (token field), `forbidden`, `timeout`, `unexpected` | — |
| S9 paired | — | Save "Saving…" `aria-busy` | toast; timeout shows `ceil(ms / 1000)` | timeout not 1–3600; > 20 folders; line not `/`, `X:\`, `\\` or > 1024; `invalid_request` → its field / line | `config_write_failed`; connection codes → status line | — |
| S10 | first run: sign-in look, form disabled, Connect | chip Checking… (probe on open) | sign-in form + chip Connected <host> | existing | probe failed: Settings warning mark + Alert + Open settings | not admin → existing Alert, new copy |

## Layout (same at 1024 and 1440)
| Element | Structure |
|---|---|
| S1 card header | `Checkbox` (first, `relative z-10`, 16 px box, 24 px hit area) · title activator · heart · copy · more. Box uses the hover-reveal classes; visible when ticked, when any card is ticked, and on `(hover: none)` |
| Selection bar (S1, S4) | `sticky top-0 z-20 flex items-center gap-3 rounded-lg border bg-popover backdrop-blur-2xl px-3 py-2 shadow-xs` (overlay per Glass rules); S1 replaces the count `p`, S4 tops the list pane |
| Bar content | left: tri-state `Checkbox` + "N selected" (`tabular-nums`, `role="status"`) + Clear selection (ghost sm); right: disabled reason (muted xs) + Delete selected (`outline border-destructive text-destructive` sm, `Trash2`) |
| S2 / S5 | AlertDialog: title, consequence, up to 5 names then "and N more", Cancel (focused) + destructive verb |
| S3 header | frame `DialogContent sm:max-w-3xl max-h-[calc(100svh-4rem)] flex flex-col gap-0 p-0`; header `border-b px-6 py-4 pr-20`: title; heart toggle beside X; meta row = Folder + category, Template badge, "N variables" |
| S3 body | `min-h-0 overflow-y-auto p-6 space-y-4`: full description, missing Alert, content `pre` mono `text-sm leading-6 whitespace-pre-wrap rounded-md border bg-muted/50 p-3` |
| S3 footer | `border-t px-6 py-4`: left Edit (ghost, `Pencil`), Delete (ghost destructive, `Trash2`); right Close (outline) + [Copy (outline) + Fill and copy] or [Copy] |
| S4 row | `li.flex items-start gap-1`: Checkbox · chevron/spacer · row button `flex-1` · trash (ghost `icon-sm`, hover-reveal as S1) |
| S6 footer | first: `SidebarMenu` > Settings (`SidebarMenuButton`, `Settings` icon, tooltip); then HealthBadge + ThemeToggle row; then email + Sign out (unchanged) |
| S6 attention | `SidebarMenuBadge` `CircleAlert` warning + sr "needs attention" when Supabase probe errors or (bridge build) Bridge is not connected / in error; rail tooltip "Settings — 1 connection needs attention" |
| S7 | `PopoverContent side="top" align="start" w-80 p-2` (`side="right"` collapsed); `h2` "Settings"; label "Connections"; rows: full-width button with ripple: icon tile (`Database`, `Cable`) · name + summary `text-xs truncate` · status chip · `ChevronRight` |
| S8 / S9 frame | `DialogContent sm:max-w-lg`: header; fields stacked (`Label` + `Input`, mono); status line `rounded-md border bg-card px-3 py-2` (`ConnectionStatus`); footer: destructive ghost left (Forget / Disconnect), Cancel/Close + primary right |
| S8 view-only | `dl`: Status (chip), Project URL, Publishable key (mono, full, `break-all`), Source; note under it; footer: Check again (outline) · Close (default). No inputs |
| S9 paired | Connection block: Address, Access token, Reconnect (outline sm); `Separator`; `h3` "Bridge settings": timeout (`type="number"`, 1–3600, suffix "s"), folders (`Textarea`), port + allowed origin read-only, restart note; footer Save |
| S10 entry | under the login card: `mt-4 flex items-center gap-2`: Supabase chip + host (muted xs) + Settings (ghost sm, `Settings` icon; `CircleAlert` warning mark on probe failure). Both builds |
| S10 probe Alert | destructive Alert above the form: title + body + Open settings (outline sm) |
| S10 first run | same frame; form fields and Sign in `disabled` with a visible reason line; primary Connect (opens S8) |
| Supabase fields | Project URL, Publishable key: plain mono `Input`, `spellCheck={false}`, not masked (public key, SD) |
| Bridge token | `type="password"`, `autoComplete="off"`, Show/Hide button (`Eye`/`EyeOff`, `aria-pressed`, "Show token"); never prefilled |

## Focus and keys
- Checkbox: Space toggles, Shift+click range, Esc clears; select-all `aria-checked="mixed"` when partial; names `Select "<title>"`. S3: `onOpenAutoFocus` → default footer button; `onCloseAutoFocus` → card title.
- S7: focus first row; Esc → Settings. S8/S9: focus first empty field (editable) or Close (view-only, connected); close → the button that opened it (Settings in S6 or S10, Open settings, HealthBadge).
- One `role="status"` region per dialog announces Connecting / Connected / error; the field error is the field's `aria-describedby`.

## Components
- Reuse: Card, Button, Dialog, AlertDialog, Popover, Input, Textarea, Label, Form, Alert, Badge, Separator, Sidebar (`SidebarMenuBadge`), CopyButton (`variant`, `onCopied`), FavoriteToggle, HealthBadge, QuickUseDialog, DeletePromptDialog, EmptyState.
- New kit file: shadcn `checkbox` (`src/components/ui/checkbox.tsx`, Radix) — none in the kit.
- New: `RippleLayer` (SD: CSS `hover-ripple` utility is fine if it meets DESIGN Ripple), `SelectionBar`, `PromptDetailDialog`, `ConnectionStatus`, `SettingsMenu`, `SupabaseConnectDialog` (`mode: 'edit' | 'view'`), `BridgeConnectDialog`, `DeleteLibraryItemsDialog` (replaces RemoveItemDialog's confirm).
- Change: card hover hint removed (activator keeps `aria-haspopup="dialog"`, drops `aria-describedby`); `Star` → `Heart`; icon colours per DESIGN; LoginPage gets the S10 entry + probe Alert; the pre-router first-run screen (SD `ConnectSupabaseScreen`) reuses its frame; copy naming `.env`, `BRIDGE_TOKEN`, `VITE_*` (HealthBadge, bridge Alerts) points to Settings.

## Copy
| Place | Text |
|---|---|
| Selection bar | "N selected" · sr "Select all N" · Clear selection · Delete selected · "Selection cleared" · S4 reason "Wait for Sync to finish." |
| S2 | Delete N prompts? · This can't be undone. (+ any template) Prompts created from these templates are kept. · Cancel · Delete N prompts · Deleting… |
| S2 toasts | "Deleted N prompts" · "Deleted X of N prompts. Y couldn't be deleted and are still selected. Try again." · "Couldn't delete the prompts. Try again." |
| S3 | title = prompt title · sr description "Prompt details" when none · "N variables" · Edit · Delete · Close · Copy · Fill and copy · missing Alert "N Library references not found" / "Copy still copies the full text." |
| Favorites | nav Favorites (Heart) · "Your favorite prompts, newest first." · "No favorites yet" / "Click the heart on a prompt to keep it here." · toggle names unchanged |
| S4 | trash `Delete "<name>" from the Library` · child box "Included with <plugin>" · LibraryDetail missing Alert button "Delete from Library" (was Remove) |
| S5 body, bridge build | "<It is / These are> only references synced from Claude Code through the bridge. Nothing is uninstalled; the next Sync adds <it / them> back if still installed." |
| S5 body, hosted | "<It is / These are> only references synced from Claude Code. Nothing is uninstalled; <it comes / they come> back only after a Sync from the local app." |
| S5 body 2 | "Prompts that use <it / them> keep their text and show <it / them> as missing." · plugins: "<The plugin / The N plugins> take<s> M commands, skills and connectors with <it / them>." |
| S5 title / buttons / toasts | Delete "<name>" from the Library? · Delete N items from the Library? · Cancel · Delete from Library / Delete N items · Deleting… · "Deleted from Library" / "Deleted N items from the Library" · "Couldn't delete. Try again." · partial as S2 |
| S7 | Settings · Connections · Supabase · Bridge · summary `abcd.supabase.co` / `127.0.0.1:8787 · Claude CLI 2.x` / "Not connected" |
| Status chips | Checking… · Connecting… · Connected · Connection failed · Not connected · Claude CLI missing · Unreachable · Token rejected · Address not allowed · Timed out |
| S8 editable | "Supabase connection" · "Prompt Store keeps your prompts in your Supabase project." · Project URL (e.g. https://abcd.supabase.co) · Publishable key (hint "Project Settings → API Keys, starts with sb_publishable_") |
| S8 buttons | Cancel · Connect · Connecting… · Forget saved connection · status "Connected to <host>. Reloading…" |
| S8 view-only | labels Status · Project URL · Publishable key · Source = "Saved in this browser" / "Build default" · note "To change the project, sign out and use Settings on the sign-in screen." · Check again · Close |
| S8 URL errors | `invalid_url` "Enter an https:// project URL without a path, like https://abcd.supabase.co" · `host_not_allowed` "This deployment only connects to <host>." |
| S8 key errors | empty "Enter the publishable key" · > 512 "That's too long for a publishable key." · `secret_key` "This is a secret key. Use the publishable key." · `invalid_key` "Supabase rejected the key. Copy the publishable key again." |
| S8 status errors | `timeout` "<host> didn't answer in 10 s. Try again." · `unreachable` "Couldn't reach <host>. Check the URL and your connection." · `unexpected` "Supabase answered with an error (<status>). Try again." |
| S9 | "Local bridge" · "The bridge runs Claude Code on this computer for Sync, the Generator and the Inbox." · Address · Access token (hint "Run npm run bridge:token in the project folder.") · paired placeholder "Saved — leave blank to keep" · Connect · Reconnect · Cancel |
| S9 field errors, `unexpected` | "Enter the address, like http://127.0.0.1:8787" · "Paste the full token from npm run bridge:token" · `unexpected` "The bridge answered with an error (<status>). Try again." |
| S9 status errors 1 | `unreachable` "Couldn't reach the bridge at <address>. Start it with npm run dev, then connect again." · `unauthorized` "The bridge rejected the token. Run npm run bridge:token and paste it again." |
| S9 status errors 2 | `forbidden` "The bridge doesn't accept this page's address (<window.location.origin>). Set allowedOrigin in .data/bridge.json, then restart npm run dev." · `timeout` "The bridge didn't answer in 10 s. Try again." || S9 settings | "Bridge settings" · Claude timeout (seconds) · Extra plugin folders ("One absolute path per line, up to 20.") · Port · Allowed origin · Save · Saving… · Disconnect · restart note "Edit .data/bridge.json, then restart npm run dev." |
| S9 settings errors | "Enter a whole number from 1 to 3600" · "Up to 20 folders" · "Line <n> isn't an absolute path" / "Line <n> is too long" · `invalid_request` = bridge message on that field / line · `config_write_failed` "Couldn't save the bridge settings." |
| Disconnect bridge | "Disconnect the bridge?" / "Sync, the Generator and the Inbox stop until you connect again." · Cancel · Disconnect · toasts "Bridge connected" / "Bridge settings saved" / "Bridge disconnected" |
| S10 first run | "Connect to Supabase" · reason line "Connect your Supabase project to sign in." · Connect |
| S10 probe Alert | "Can't reach your Supabase project" · "<host> didn't answer. Check your connection, or change the project in Settings." · Open settings · entry button Settings |
| Not allowed | "This account is not allowed. Set ADMIN_EMAIL to it and run npm run admin:create, then sign in again." |
| S11 | `not_configured` "Bridge not connected" / "Connect the bridge to use Sync, the Generator and the Inbox." · unauthorized "The bridge rejected the token." · unreachable "Start the bridge, then check again." · + Connect… (opens S9) |

## AC map
| AC | Where |
|---|---|
| UISET-AC1 | FL1, S1, S2 |
| UISET-AC2 | FL5, FL6, S4, S5 |
| UISET-AC3 | FL2–FL4, S3 |
| UISET-AC4 | S6 nav, FavoriteToggle, S3 header, Favorites copy |
| UISET-AC5 | DESIGN Icon colours; S1, S3, S4, S6, S7 |
| UISET-AC6 | DESIGN Ripple; hosts S1 card, S4 row, S6 nav, S7 row |
| UISET-AC7 | FL7, FL9, FL11, FL12, S6–S9, S11 |
| UISET-AC8 | FL8, FL10, S8, S10 |
| UISET-AC9 | S6/S7 hosted: no Bridge row, no HealthBadge; S10 entry shows Supabase only |
| UISET-AC10 | build gate, no screen |

## Decision log
- 2026-12-09 · card click opens S3; Copy copies; hover hint removed; card Copy icon kept · user decision; an explicit Copy button stays a fast path
- 2026-12-09 · template with variables: S3 default Fill and copy (→ QuickUseDialog), Copy outline copies the raw template · keeps PQU fill and PROM-AC14 raw copy; no stacked dialogs
- 2026-12-09 · selection by checkbox only; cleared on filter/search change · one meaning per click target; never delete what isn't visible
- 2026-12-09 · Library delete on both builds, hosted confirm says it returns only after a local Sync; "Remove" → "Delete from Library" · user decisions ("Hiện cả trên Vercel"; "Nút Delete")
- 2026-12-09 · Supabase editable only signed out (login Settings, first-run screen); signed in = view-only with full key and source; first run = sign-in look, form disabled, Connect; no Bridge before sign-in · user decision (changed); SD § Dialog fields
- 2026-12-09 · publishable key plain; only the bridge token masked, never prefilled, blank keeps it · public key vs secret (SD)
- 2026-12-09 · port, token, allowed origin read-only in S9 with restart note · SD: they change only in `.data/bridge.json`
