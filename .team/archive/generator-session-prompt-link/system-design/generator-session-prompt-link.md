# generator-session-prompt-link — system design

Status: draft

## Approach
- Link nằm ở phía prompt: cột mới `prompts.source_session_id` → `generator_sessions`, cùng kiểu với `source_template_id` đã có (0001). Một session có tối đa một prompt liên kết (unique partial index).
- Lần Save đầu tiên: một `insert` prompt có kèm `source_session_id`. Tạo prompt và tạo link nằm trong cùng một câu lệnh nên atomic, không có vấn đề thứ tự ghi.
- Các lần Save sau: dialog đọc prompt đang liên kết với session (`source_session_id = sessionId`), rồi `update` prompt đó (đường `update` của editor). Không có dòng mới, không trùng.
- Prompt liên kết đã bị xoá thì không còn dòng nào được tìm thấy, nên Save quay về tạo mới kèm link (tức là relink). Xoá session thì FK đặt cột về null, prompt vẫn còn (giữ nguyên `deleteSession`: "saved prompts are unaffected").
- "History kept": `messages` của session không đổi khi Save; prompt không có lịch sử phiên bản (ngoài scope).
- Trade-off đã chọn: atomic + DB chặn trùng (unique), đổi lại mỗi lần mở dialog tốn một query đọc link, và `generator_sessions` cần thêm unique `(id, user_id)` cho composite FK.

## Components and files
| Area | Files | Change |
|---|---|---|
| data | `supabase/migrations/0006_prompt_source_session.sql`, `supabase/rollback/0006_prompt_source_session.down.sql` | cột, composite FK, unique partial index, trigger `updated_at` bỏ qua cột mới |
| data test | `supabase/tests/rls.live.test.ts` | các case GLINK + probe `schema: migration 0006 applied` |
| frontend prompts | `src/features/prompts/api.ts`, `src/features/prompts/keys.ts`, `src/features/prompts/hooks.ts` | `PromptInput.source_session_id?`, `getBySourceSession`, `unlinkSession`, query `useSessionPrompt` |
| frontend generator | `src/features/generator/SaveToStoreDialog.tsx`, `ResultView.tsx`, `SessionPage.tsx` | prop `sessionId?` (SessionPage → ResultView → dialog); dialog có mode create / update |
| tests | `src/features/generator/SaveToStoreDialog.test.tsx` | các AC test của story + các case bên dưới |

## Contracts
- **Schema** (0006):
  - `prompts.source_session_id uuid null`.
  - FK `prompts_source_session_fkey (source_session_id, user_id) → generator_sessions (id, user_id) on delete set null (source_session_id)`. Cần thêm `generator_sessions_id_user_id_key unique (id, user_id)`.
  - Chỉ cho link tới session của cùng user: FK check bỏ qua RLS, nên FK một cột thường sẽ cho user B gắn vào id của A; composite FK đưa về lỗi `23503`. Cùng cách làm với `prompts_category_fkey` (0001), không cần trigger.
  - `prompts_source_session_id_key unique (user_id, source_session_id) where source_session_id is not null`: một prompt mỗi session (FK buộc user_id = chủ session), `23505` khi trùng; theo user để user khác không dò được session đã link (luôn `23503`); index này cũng dùng cho lookup và FK.
  - `prompts_set_updated_at()`: thêm `source_session_id` vào danh sách bỏ qua, để unlink / xoá session không bump `updated_at` của prompt (không làm đổi thứ tự list).
- **`prompts/api.ts`**:
  - `getBySourceSession(sessionId): Promise<PromptRow | null>` = `select ROW_COLUMNS .eq('source_session_id', sessionId).maybeSingle()`. Trả `null` khi không có link. Lỗi DB thì throw.
  - `create(input)`: `PromptInput.source_session_id?: string`, được gửi y như các field khác. `23505` trên index này nghĩa là một tab khác đã link trước.
  - `unlinkSession(promptId): Promise<void>` = `update({ source_session_id: null }).eq('id', promptId)`. 0 dòng thì vẫn là OK (prompt đã biến mất cũng là đúng trạng thái muốn).
  - `update(id, patch)` giữ nguyên, và throw `PromptNotFoundError` khi 0 dòng.
- **Patch khi update từ generator**: chỉ `title`, `category_id`, `is_template`, `content`, `refs`. Không bao giờ gửi `description` hay `variables` (do editor sở hữu), `is_favorite` hay `source_session_id`.
- **`SaveToStoreDialog` props**: thêm `sessionId?: string`. Không có prop này thì hành vi y như hôm nay (create-only), nên các caller khác của `ResultView` không đổi.
- **Dialog flow** (khi có `sessionId`):
  - Lúc mở: `useSessionPrompt(sessionId)`, key `promptKeys.bySession(id)`, `gcTime: 0`, để mỗi lần mở là đọc mới, bắt được xoá/sửa ở tab khác. Đang tải thì nút Save bị disable (giống `loadingCategories`). Lỗi thì hiện Alert "Couldn't check the saved prompt." + Retry, Save disable.
  - `null` → **create mode**: UI như hôm nay; insert kèm `source_session_id`.
  - Có row → **update mode**: title, category và `is_template` prefill từ prompt đang liên kết (giữ tên đã sửa tay); content và refs lấy từ session hiện tại.
  - Nút chính **Update prompt** → `update(linked.id, patch)`.
  - Nút phụ **Save as new prompt** → `unlinkSession(linked.id)` → `create({...input, source_session_id})`. Session từ đó theo prompt mới.
  - `update` throw `PromptNotFoundError` (bị xoá giữa lúc mở dialog và lúc bấm) → tự `create` kèm link, toast "The saved prompt was deleted, so a new one was created."
  - `create` gặp `23505` (tab khác vừa link) → toast.error "This session was just saved in another tab. Try again to update that prompt.", invalidate `bySession`, dialog chuyển sang update mode, không ghi gì thêm.
  - Thành công: create giữ toast "Saved to store" + Open; update dùng "Prompt updated" + Open. Cả hai đều invalidate `promptKeys.lists` (các hook đã có).
- **Wording** (UI hiện tại là tiếng Anh, giữ tiếng Anh):
  - update mode: tiêu đề "Update saved prompt"; mô tả: Updates “{title}” in your store. Its description and variable hints stay the same.
  - Nút: Cancel · Save as new prompt · Update prompt; khi đang chạy: "Saving…".
- **Ghi đè chỗ đã sửa tay trong editor**: ghi đè trực tiếp, không phát hiện xung đột. Lý do: app một user, update mode nêu rõ tên prompt sẽ bị ghi đè, và "Save as new prompt" là lối thoát. Phát hiện xung đột cần thêm cột lưu `updated_at` của lần save trước, không đáng ở bước này.

## Data and migrations
Files: `supabase/migrations/0006_prompt_source_session.sql`, `supabase/rollback/0006_prompt_source_session.down.sql`, tests `supabase/tests/prompt_source_session.sql` + GLINK case in `supabase/tests/rls.live.test.ts`. Real size (hosted, read-only 2026-12-10): 27 prompts, 27 sessions, PG 17.
| # | Release | Migration | Lock + duration | Rollback |
|---|---|---|---|---|
| 1 | expand | `generator_sessions` add `generator_sessions_id_user_id_key unique (id, user_id)` | ACCESS EXCLUSIVE on generator_sessions (index build), ms | drop constraint (after the FK) |
| 2 | expand | `prompts` add `source_session_id uuid null`, no default | ACCESS EXCLUSIVE on prompts, catalog-only, no rewrite, ms | drop column (drops 3 and 4 with it) |
| 3 | expand | FK `prompts_source_session_fkey (source_session_id, user_id) → generator_sessions (id, user_id) on delete set null (source_session_id)` | SHARE ROW EXCLUSIVE on both; validates all-null rows, ms; blocks writes only | with column |
| 4 | expand | unique partial index `prompts_source_session_id_key on prompts (user_id, source_session_id) where source_session_id is not null`; per user so B gets 23503, never 23505, on A's linked session | SHARE on prompts, ms; blocks prompt writes | with column |
| 5 | expand | `prompts_set_updated_at()` ignores `source_session_id` too; else = 0001 body (only definition; equals hosted body) | pg_proc row, no table lock | `.down.sql` restores 0001 body |
- One transaction, `lock_timeout 5s`; all locks held until commit, well under 1 s. No backfill.
- Apply 0006 BEFORE the GLINK-T2 build; older builds never name the column. Apply only via `apply_migration` after the user's OK; never `supabase db push`.
- The FK's set-null on session delete is a row UPDATE on prompts and fires the BEFORE trigger; step 5 keeps `updated_at`.
- Not run: up → down → up and the SQL tests (no local Postgres: no psql/supabase CLI, Docker daemon off). Live test needs 0006 on the hosted DB, not applied.

## Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Ghi đè nội dung đã sửa tay trong editor | mất chỉnh sửa tay | update mode nêu tên prompt; có "Save as new prompt"; description/variables không bị đụng |
| "Save as new": unlink xong nhưng create lỗi | session mất link, lần Save sau tạo mới | chấp nhận được: không trùng, không mất dữ liệu; toast lỗi, dialog vẫn mở |
| Hai tab cùng Save lần đầu | có thể sinh 2 prompt | unique index → `23505`, xử lý như trên |
| Body hiện hành của `prompts_set_updated_at` có thể đã bị một migration sau 0001 thay | rollback/forward sai body | dba lấy body từ migration mới nhất định nghĩa nó và so với remote trước khi viết |
| AC 3 của story được viết cho link ở phía session | AC không khớp thiết kế | sửa wording AC (xem Handoff) |

## Rejected alternatives
- `generator_sessions.saved_prompt_id` → prompts on delete set null: hai lần ghi không atomic (insert prompt rồi update session). Nếu lần ghi thứ hai lỗi, prompt mất link và lần Save sau sinh bản trùng; hai tab Save cùng lúc cũng ra hai prompt. Ưu điểm duy nhất là link đi kèm row session đã load, nhưng dialog vẫn phải đọc prompt để prefill nên không tiết kiệm được query nào.
- Trigger kiểm tra cùng user thay cho composite FK: thêm code, lệch pattern 0001.
- Phát hiện xung đột với sửa tay (cột `saved_at` / so `updated_at`): thêm cột và một nhánh UI cho một app một user; để sau nếu cần.
- RPC "save and link": không cần, vì insert đã atomic.

## Implementation plan
| Step | What | Files | Depends on | ACs |
|---|---|---|---|---|
| GLINK-T1 (dba) | Migration 0006 + rollback; live test: probe 0006, B không link được vào session của A (`23503`), link thứ hai cho cùng session → `23505`, xoá session → `source_session_id` null mà prompt còn và `updated_at` không đổi, xoá prompt → link mất. Không apply khi chưa có user OK | `supabase/migrations/0006_prompt_source_session.sql`, `supabase/rollback/0006_prompt_source_session.down.sql`, `supabase/tests/rls.live.test.ts` | – | AC3 |
| GLINK-T2 (developer) | API + hook + dialog create/update mode, prop `sessionId` đi qua ResultView/SessionPage; test trước: AC1, AC2, cùng các case `23505`, "Save as new prompt", patch không chứa `description`/`variables`, không có `sessionId` thì create-only | `src/features/prompts/{api,keys,hooks}.ts`, `src/features/generator/{SaveToStoreDialog,ResultView,SessionPage}.tsx`, `src/features/generator/SaveToStoreDialog.test.tsx` | – (unit test mock `api.ts`); live check cần T1 đã apply | AC1, AC2 |
| Live check (qa) | generate → save → refine → save: số prompt không đổi, nội dung được cập nhật | – | T1 apply (user OK), T2 | AC4 |
- T1 và T2 chạy song song được, vì các file không giao nhau. Sau khi merge: architect cập nhật `ARCHITECTURE.md` § Data (`prompts.source_session_id`) và § Key flows "Save result".

## Decision log
- 2026-12-10 · Link ở `prompts.source_session_id` (composite FK, unique partial) chứ không ở `generator_sessions.saved_prompt_id` · insert atomic, DB chặn trùng, cùng pattern `source_template_id`
- 2026-12-10 · Chỉ link cùng user bằng composite FK `(source_session_id, user_id)` · FK bỏ qua RLS; pattern 0001
- 2026-12-10 · Prompt liên kết đã bị xoá → tạo mới + link; sửa tay → ghi đè, có "Save as new prompt" · app một user; tránh thêm cột phát hiện xung đột
- 2026-12-10 · Update không gửi `description`, `variables` · do editor sở hữu
- 2026-12-10 · Unique index theo user `(user_id, source_session_id)`, không global · index global trả 23505 cho user khác, lộ việc session của A đã link (security F1); FK đã buộc user_id = chủ session nên vẫn một prompt mỗi session
- 2026-12-10 · Không viết ADR · một cột có pattern sẵn, đảo ngược bằng rollback; không đổi cấu trúc
