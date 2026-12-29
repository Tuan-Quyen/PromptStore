# Prompt Store

Ứng dụng web cá nhân, chạy local, để một admin duy nhất lưu, phân loại, tái sử dụng và sinh prompt. PromptStore **không** sinh skill, plugin hay MCP config: nó kết hợp những thứ trong **Library** (danh sách bạn tự giữ, có thể nhập một lần từ `~/.claude`) để viết prompt.

- **Thư viện prompt**: tạo/sửa/xoá/copy prompt, danh mục, **tag** (tối đa 10 tag mỗi prompt, chữ thường, 1-32 ký tự; nhập ở trình soạn prompt và hộp thoại **Save to store**), tìm kiếm, sao yêu thích, template với biến `{{param}}` và preview trực tiếp. Bấm vào card mở hộp thoại chi tiết (không ghi gì vào clipboard) với nút **Copy**; template có biến có thêm **Fill and copy** để điền giá trị biến (có preview) rồi mới copy. Chọn nhiều card rồi **Delete selected** để xoá hàng loạt (một lần xác nhận). Hoặc **Add tags** / **Remove tags** để thêm/gỡ tag hàng loạt (prompt vượt quá 10 tag sẽ bị bỏ qua nguyên prompt và vẫn được chọn; thứ tự danh sách và `updated_at` không đổi). Danh sách có hàng chip tag kèm số đếm (chọn nhiều tag thì prompt phải có đủ các tag, AND), kết hợp được với danh mục và tìm kiếm; bộ lọc nằm trên URL (tham số `tag`; tham số cũ `kind`, `source`, `refs`, `fav` bị bỏ qua). Danh sách prompt và danh sách Library phân trang phía server, 20 mục mỗi trang, có thanh chuyển trang bên dưới; trang prompt nằm trên URL (`?page=`) và về trang 1 khi đổi bộ lọc; Select all chỉ chọn các mục trên trang hiện tại; tìm kiếm Library chờ 300 ms và khớp name hoặc description. Tag mô tả cách dùng prompt: một tag tác vụ (build, debug, fix, test, review, refactor, optimize, explain, brainstorm, design, docs, deploy, migrate, plan, research, write) cộng tối đa hai tag lĩnh vực (front-end, back-end, database, api, devops, security, mobile, ui-ux, data, ai, infra, media); ô nhập tag gợi ý tag của bạn trước, rồi bộ từ vựng này (vẫn gõ được tag tự do); từ vựng nằm ở `shared/tags.ts`. Giao diện giữ bề mặt kính mờ, đổi sang tông trung tính ấm với màu nhấn xanh mực (ink-teal), chuyển cảnh và hiệu ứng nhỏ tôn trọng `prefers-reduced-motion`, font Inter. Mỗi prompt là một đoạn text, kèm danh sách tham chiếu (ref) tới command/skill trong Library.
- **Library** (`/library`): danh sách của chính bạn (bảng Supabase `library_items`), thêm bằng **Add item** (chọn loại Plugin / Skill rồi kéo thả file hoặc thư mục; Plugin còn nhận URL GitHub công khai; name và description tự đọc từ frontmatter, không có form nhập tay), xoá từng dòng hoặc nhiều dòng. Bản có bridge có nút **Import from Claude** để sao chép một lần các item trong thiết lập Claude Code (skill ở `~/.claude/skills` và command/skill của plugin cài ở mọi scope; chỉ tên và mô tả; không có loại MCP). Không có Sync và không có "Not found": thư viện không tự đổi theo máy. Trong trình soạn prompt, **Insert from Library** chèn câu tham chiếu tại vị trí con trỏ và thêm một chip ref; ref không còn khớp item nào hiện nhãn missing. Chọn nhiều dòng để xoá một lần (cả trên bản hosted).
- **Generator**: nhập ý tưởng, trả lời các câu hỏi làm rõ, xem/sửa/refine kết quả (chỉ ra prompt, một đoạn text), lưu vào store. Không cần chọn item: mỗi lượt gửi toàn bộ Library (tối đa 500 item) và Claude chỉ dùng item phù hợp, hoặc không dùng item nào; kết quả chỉ liệt kê item đã dùng và lưu kèm các ref đó. Mỗi lượt cũng gửi tên các danh mục của bạn: Claude gợi ý một danh mục, **Save to store** chọn sẵn (đổi được; không hợp thì Other). Claude cũng gợi ý tối đa 3 tag (ưu tiên tag bạn đã có, không thì chọn từ bộ từ vựng tác vụ + lĩnh vực ở trên, ví dụ "sửa lỗi giao diện nút bị lệch trên mobile" ra `fix`, `front-end`, `mobile`): lưu mới thì điền sẵn vào ô Tags của **Save to store** (sửa được); cập nhật prompt đã liên kết thì giữ tag của prompt và có nút **Add suggested**. Prompt có biến `{{param}}` được lưu thành template theo mặc định (công tắc **Use as template** tắt được). Generator gọi Claude Code headless thông qua một **bridge** local (Hono), không gọi trực tiếp từ trình duyệt. Bước generate chạy 3 lệnh Claude nối tiếp (P1 chọn item Library, P2 viết nội dung prompt, P3 đóng gói kết quả), khoảng 15 giây mỗi lượt; refine vẫn 1 lệnh. Chỉ P1 tiếp tục phiên Claude của bạn.
- **Bảo mật**: một admin duy nhất (tài khoản Supabase có `app_metadata.role = "admin"`, do `npm run admin:create` gán; không có email hay hash nào trong bundle), dữ liệu cách ly bằng RLS của Supabase, bridge chỉ nghe trên `127.0.0.1` và chỉ nhận request từ origin của Vite dev server kèm bearer token (ghép cặp trong Settings, mục 3a).

## Công nghệ

React 19 + Vite + TypeScript, Tailwind CSS + shadcn/ui (radix-ui), TanStack Query, React Router, Supabase (Auth + Postgres), Hono (bridge), Vitest + Testing Library.

## Yêu cầu

- **Node.js 24**: dự án ghim phiên bản trong `.nvmrc` (dùng `nvm use` hoặc `fnm use`), CI dùng cùng phiên bản. Bridge dùng `process.loadEnvFile` nên Node >= 20.12 là mức tối thiểu tuyệt đối.
- **npm**.
- Một **project Supabase** (cloud).
- **Claude Code CLI**, đã đăng nhập (chỉ cần cho Generator; phần thư viện prompt chạy được khi thiếu CLI).

## 1. Thiết lập Supabase (cloud)

1. Tạo project mới trên https://supabase.com/dashboard.
2. **Tắt đăng ký công khai**: Dashboard → Authentication → Sign In / Providers (mục Email) → tắt **Allow new users to sign up**. Ứng dụng không có trang đăng ký.
3. **Tạo user admin**: làm sau khi điền `.env` (mục 3 bên dưới, cần `VITE_SUPABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`), chạy `npm run admin:create`. Script dùng Admin API tạo user đã xác nhận email và gán `app_metadata.role = "admin"`; với user đã tồn tại thì chỉ gán role và **không** đổi mật khẩu. Tài khoản không có role này bị từ chối khi đăng nhập. Phương án thủ công không còn đủ: user tạo qua Dashboard vẫn phải chạy `npm run admin:create` để có role.
4. **Áp dụng migration** `supabase/migrations/0001_init.sql` (project mới), bằng một trong hai cách:
   - Mở Dashboard → SQL Editor, dán toàn bộ nội dung file và chạy; hoặc
   - Dùng Supabase CLI: `supabase link --project-ref <project-ref>` rồi `supabase db push`.

   Migration tạo các bảng `categories`, `prompts`, `generator_sessions`, các trigger/index liên quan và bật RLS với policy theo `user_id` (mỗi user chỉ thấy dữ liệu của mình). Danh mục mặc định được app tạo (RPC `ensure_default_categories`) mỗi phiên sau khi qua admin gate, chỉ khi user chưa có danh mục nào (từ `0011`: riêng "Other" luôn được bổ sung nếu thiếu), nên chạy lặp lại vẫn an toàn.

   > **Cảnh báo xoá dữ liệu**: bản có Library cần thêm `supabase/migrations/0002_library_catalog.sql`. Migration này `TRUNCATE` bảng `prompts` và `generator_sessions` (xoá **toàn bộ prompt và phiên Generator của mọi user**, không backup, không khôi phục được); `categories` được giữ. Không có bước tự động nào áp dụng nó: bạn tự chạy, chỉ sau khi đã quyết định bỏ dữ liệu cũ. Thứ tự và cách làm: [`docs/runbook.md`](docs/runbook.md). Project mới tạo xong chạy `0001` rồi `0002` là được (bảng còn trống).

   Thêm `supabase/migrations/0007_prompt_tags.sql` (sau `0006`, cùng cách áp dụng): thêm cột `prompts.tags` (text[], mặc định `{}`) cho tag của prompt. Chỉ thêm cột, không xoá hay sửa dữ liệu. Áp dụng **trước** khi chạy bản mới: thiếu cột này thì mọi thao tác đọc prompt đều lỗi. Rollback: `supabase/rollback/0007_prompt_tags.down.sql` (mất mọi tag đã lưu).

   Thêm `supabase/migrations/0003_prompt_variables.sql` (chạy sau `0002`, cùng cách áp dụng): thêm cột `prompts.variables` (jsonb, mặc định `{}`) cho Hint/Example của biến template. Chỉ thêm cột, không xoá hay sửa dữ liệu. Áp dụng **trước** khi chạy bản mới: thiếu cột này thì mọi thao tác đọc prompt đều lỗi. Rollback thủ công nằm trong comment của file (mất mọi Hint/Example đã lưu).

   Thêm `supabase/migrations/0009_authenticated_grants.sql` và `0010_prompt_variables_size.sql` (sau `0008`, cùng cách áp dụng; đã áp dụng trên project hosted ngày 2026-12-24): `0009` cấp quyền đọc/ghi tường minh cho `authenticated` trên `categories`, `prompts`, `generator_sessions` (bắt buộc với project Supabase mới, tạo từ 2026-05-30, vì không còn các quyền này theo mặc định; nếu thiếu thì app báo lỗi 42501); `0010` giới hạn kích thước `prompts.variables`. Không file nào sửa hay xoá dữ liệu. Câu SQL kiểm tra trước khi chạy và cách rollback: [`docs/runbook.md`](docs/runbook.md).

   Thêm `supabase/migrations/0011_category_invariants.sql` (cùng cách áp dụng, không phụ thuộc `0009`/`0010`; đã áp dụng trên project hosted ngày 2026-12-24): tên danh mục luôn được cắt khoảng trắng ở hai đầu và luôn có danh mục hệ thống "Other". File này **có sửa tên danh mục cũ** còn khoảng trắng thừa (trùng tên thì thêm số, ví dụ `Design (2)`), không xoá danh mục hay prompt nào. Xem [`docs/runbook.md`](docs/runbook.md).

   > **Không dùng `supabase db push` với repo này khi nó đang như hiện tại**: lịch sử migration trên remote dùng version dạng timestamp, không khớp 0001..0004 local, nên push bị từ chối, hoặc sau một lần `migration repair` sai sẽ chạy lại 0001/0002 và 0002 `TRUNCATE` prompt.

   `supabase/migrations/0004_library_sync_prune.sql` (chỉ thay hàm `sync_library`, không đổi bảng) **không còn được bản Library hiện tại dùng**: project mới không cần chạy nó (chạy cũng vô hại). Story Library mới (LMAN) không thêm migration nào. Trên project hosted hiện tại 0004 **đã được áp dụng** ngày 2026-12-09 theo chỉ định của user, qua `apply_migration` của Supabase connector (tên `library_sync_prune`, version remote `20261209083527`): không áp dụng lại. Quyết định của user 2026-12-09: user giờ có thể thả mục từ UI nên không cần script sync, và **không còn bước vận hành nào**: không rollback 0004, không xoá SQL các dòng cũ. Xoá dòng cũ ngay trên trang Library (Select all / Delete); xoá mục cũ trước khi Add item lại, nếu không sẽ có dòng trùng. File rollback `supabase/rollback/0004_library_sync_prune.down.sql` chỉ để tham khảo; chi tiết: `.team/docs/runbooks/prompt-store.md` mục 1c. Hàm `sync_library` và các cột `missing`, `last_seen_at`, `details` thành dead code vô hại (dọn ở một story sau).
5. **Lấy URL và key**: Dashboard → Project Settings → *Data API* (Project URL) và *API Keys*:
   - **Publishable key** (`sb_publishable_...`, trước đây là `anon` / `public`) → nhập ở màn hình đăng nhập (mục 3), hoặc đặt làm mặc định trong `VITE_SUPABASE_PUBLISHABLE_KEY`.
   - **Secret key** (`sb_secret_...`, trước đây là `service_role`) → `SUPABASE_SECRET_KEY`, chỉ dùng cho `npm run admin:create`; nó bỏ qua RLS, **không bao giờ** đặt tiền tố `VITE_` và không commit.
   - Project cũ: tab **Legacy API Keys** vẫn có `anon` và `service_role`, dùng được thay thế.

## 2. Cài Claude Code CLI

```bash
npm install -g @anthropic-ai/claude-code
claude        # chạy một lần để đăng nhập
```

Bridge chạy lệnh `claude` tìm qua `PATH` (bản cài mặc định), spawn không qua shell. Kiểm tra bằng `claude --version` trong terminal; nếu lệnh không chạy, cài lại CLI hoặc thêm thư mục chứa `claude` vào `PATH`.

## 3. Cấu hình `.env`

```bash
cp .env.example .env     # Windows PowerShell: Copy-Item .env.example .env
```

`.env` có thể để trống khi chạy local: kết nối Supabase nhập ngay trên màn hình đăng nhập, bridge ghép cặp trong Settings (mục 3a). Các biến còn lại (giá trị trên một dòng, không đặt trong dấu nháy; rỗng coi như chưa đặt):

| Biến | Khi nào cần | Ý nghĩa và ràng buộc |
|---|---|---|
| `VITE_SUPABASE_URL` | Tuỳ chọn khi chạy local; **bắt buộc trên Vercel**; đọc bởi `admin:create` và `test:live` | URL project Supabase (`https://<project-ref>.supabase.co`), URL tuyệt đối hợp lệ. Là giá trị mặc định khi trình duyệt chưa lưu kết nối nào; kết nối đã lưu ở màn hình đăng nhập được ưu tiên. Lộ ra trình duyệt. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Như trên | Publishable key (`sb_publishable_...`, hoặc legacy `anon`); quyền truy cập bị giới hạn bởi RLS. Phải đặt cả hai biến mặc định, thiếu một thì không dùng cái nào. Lộ ra trình duyệt. Không dùng secret key. |
| `ADMIN_EMAIL` | Chỉ cho `npm run admin:create` | Email của tài khoản admin cần tạo hoặc gán role. Không có tiền tố `VITE_`; không còn là đầu vào của build và **không cần trên Vercel**. |
| `ADMIN_PASSWORD` | Chỉ cho `npm run admin:create` | Mật khẩu của admin **mới**, tối thiểu 8 ký tự, dùng đúng như viết (không trim). Chỉ ở phía server, không vào bundle. Nếu chứa `#` hoặc khoảng trắng, đặt trong dấu nháy. Admin đã tồn tại giữ nguyên mật khẩu. |
| `SUPABASE_SECRET_KEY` | Chỉ cho `npm run admin:create` | Secret key (`sb_secret_...`, hoặc legacy `service_role`) ở Dashboard → Project Settings → API Keys. Bỏ qua RLS: **không bao giờ** đặt tiền tố `VITE_`, không commit, không dán vào chat. |
| `LIVE_TEST_USER_A_EMAIL`, `LIVE_TEST_USER_A_PASSWORD`, `LIVE_TEST_USER_B_EMAIL`, `LIVE_TEST_USER_B_PASSWORD` | Chỉ cho `npm run test:live` | User Supabase đã tồn tại và đã xác nhận (dùng tài khoản dùng thử, không dùng mật khẩu thật). Chỉ bắt buộc A; B tùy chọn và phải khác A: không có B, hoặc B không đăng nhập được, thì các phần kiểm tra giữa hai tài khoản bị bỏ qua. Dev và `npm test` bỏ qua các biến này. |

Đã chuyển khỏi `.env`: `BRIDGE_TOKEN`, `BRIDGE_PORT`, `BRIDGE_ALLOWED_ORIGIN`, `BRIDGE_CLAUDE_TIMEOUT_MS` và `LIBRARY_EXTRA_PLUGIN_DIRS` nay nằm trong `.data/bridge.json` (mục 3a). Dòng còn sót trong `.env` bị bỏ qua và `npm run dev` cảnh báo kèm tên biến: hãy xoá chúng.

Cảnh báo:

- **Không bao giờ commit `.env`** và không dán giá trị của nó vào chat, ticket hay log. `.gitignore` đã bỏ qua `.env`, `.env.*` (trừ `.env.example`) và `.env*.local`. `.data/` (gồm `bridge.json` chứa token) cũng bị bỏ qua.
- Chỉ biến có tiền tố `VITE_` mới vào bundle trình duyệt. `npm run dev` từ chối khởi động nếu `.env` còn biến `VITE_*` nào ngoài `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY` (ví dụ `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD`): hãy đổi tên thành `ADMIN_EMAIL`, `ADMIN_PASSWORD` hoặc xoá dòng đó.
- Sửa `.env` xong phải khởi động lại `npm run dev`.

### Lần chạy đầu: kết nối Supabase

1. Mở URL Vite in ra (mặc định http://localhost:4717). Chưa có kết nối đã lưu và không có `VITE_SUPABASE_*` mặc định thì app hiện màn hình kết nối Supabase; khi đã có kết nối, màn hình đăng nhập luôn có nút **Settings** dưới thẻ đăng nhập.
2. Settings → Supabase connection: nhập URL project và publishable key, bấm **Connect**. Trang tải lại; kết nối được lưu trong trình duyệt (`localStorage`), không phải trong `.env`.
3. Đăng nhập bằng tài khoản admin. Muốn đổi project: đăng xuất trước (khi đã đăng nhập, mục Supabase chỉ xem), mở Settings trên màn hình đăng nhập, Connect lại.

### Nâng cấp từ bản dùng `ADMIN_EMAIL` trong build: chạy `npm run admin:create` một lần

Cổng admin nay là role của tài khoản (`app_metadata.role = "admin"`). Admin cũ chưa có role nên **đăng nhập bị từ chối** cho đến khi bạn chạy một lần: điền `VITE_SUPABASE_URL`, `ADMIN_EMAIL` (email admin hiện có), `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY` vào `.env`, rồi `npm run admin:create`. Script gán role cho user đã có, **không** đổi mật khẩu. Xong có thể xoá `ADMIN_PASSWORD` và `SUPABASE_SECRET_KEY` khỏi `.env`.

## 3a. Ghép cặp bridge (Settings → Bridge)

Bridge lưu cấu hình trong `.data/bridge.json`. Lần `npm run dev` đầu tiên tự tạo file với mặc định (cổng 8787, origin cho phép `http://localhost:4717`, timeout Claude 120 giây) và một token ngẫu nhiên. Cổng 4717 cố định (`strictPort`), không dùng 5173 mặc định của Vite để dự án Vite khác không đọc được localStorage của app. File cũ còn origin `http://localhost:5173` được tự đổi sang 4717 khi bridge khởi động.

1. Chạy `npm run bridge:token`: in `Address:` và `Token:` (tạo file nếu chưa có). Token là bí mật.
2. Trong app: Settings → Bridge → **Connect**, dán địa chỉ và token. Kết nối được kiểm tra qua `/api/health`, thành công thì lưu ghép cặp trong trình duyệt.
3. **Áp dụng ngay** (sửa trong Settings → Bridge, ghi vào `.data/bridge.json`): *Claude timeout* (giây, 1-3600; áp dụng từ lượt Claude kế tiếp). Chỉ lưu khi bấm **Save**. Không còn mục thư mục plugin phụ: khoá `extraPluginDirs` cũ trong `.data/bridge.json` bị bỏ qua (không lỗi, không ghi lại). Bridge đang chạy từ bản cũ phải khởi động lại (`npm run dev`).
4. **Cần khởi động lại**: `port`, `token`, `allowedOrigin`. Không sửa được qua HTTP: sửa tay `.data/bridge.json` rồi chạy lại `npm run dev` (cổng phải khác cổng trong `allowedOrigin`). Đổi token hoặc cổng xong thì chạy lại `npm run bridge:token` và Connect lại.
5. Bản hosted (Vercel) không có bridge và không có mục Bridge.

## 4. Chạy ứng dụng

```bash
npm install
npm run dev
```

`npm run dev` trước hết chạy `bridge/src/checkEnv.ts`: từ chối biến `VITE_*` không hợp lệ, cảnh báo biến bridge cũ còn sót trong `.env`, tạo `.data/bridge.json` ở lần đầu; file sai thì lệnh dừng và nêu tên trường. Nếu hợp lệ, `concurrently` chạy song song:

- **vite**: dev server tại `http://localhost:4717` (`strictPort`). Vite không còn proxy `/api`: trình duyệt gọi bridge trực tiếp bằng địa chỉ và token đã ghép cặp.
- **bridge**: `tsx watch bridge/src/index.ts`, log `Bridge listening on 127.0.0.1:<port>`.

Mở đúng URL mà Vite in ra terminal (http://localhost:4717), kết nối Supabase nếu là lần đầu, đăng nhập bằng tài khoản admin, rồi ghép cặp bridge (mục 3a). Trạng thái bridge hiển thị ở Settings → Bridge và huy hiệu trong giao diện.

### Icon mở nhanh (macOS, Windows, Ubuntu)

`npm run app:install` (sau `npm install`) tạo icon **Prompt Store** theo hệ điều hành đang chạy. Bấm icon: dev server và bridge chạy ngầm, rồi app mở trong một tab của trình duyệt mặc định; đang chạy rồi thì chỉ mở thêm tab.

| Hệ điều hành | Icon ở đâu | Tắt server |
|---|---|---|
| macOS | `~/Applications/Prompt Store.app` | Quit app |
| Windows | Desktop và Start Menu | **Stop Prompt Store** trong Start Menu |
| Ubuntu | Menu ứng dụng (`~/.local/share/applications`) | Chuột phải icon → **Stop** |

- Tắt chỉ dừng server do icon khởi động; `npm run dev` bạn tự chạy vẫn giữ nguyên.
- Log: `.data/launcher.log`. Khởi động lỗi sẽ có thông báo kèm đường dẫn log.
- Chạy lại `npm run app:install` sau khi đổi thư mục dự án, đổi bản Node hoặc đổi `PATH`.
- macOS: nếu dự án nằm trong Documents, Desktop hoặc Downloads, lần mở đầu (và sau mỗi lần cài lại) hệ thống hỏi quyền truy cập thư mục: chọn **Allow**.

**Bản hosted (Vercel)**: cùng SPA nhưng không có bridge (không có Generator, Inbox, nút Import from Claude, mục Bridge). Library dùng đầy đủ: thêm (Add item, kể cả từ URL GitHub), xoá (từng dòng và chọn nhiều), chỉ thiếu Import. Biến môi trường trên Vercel chỉ gồm `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY` (không cần `ADMIN_EMAIL`); CSP ghim vào đúng một project Supabase. Xem `.team/docs/runbooks/deploy-vercel.md`.

Các trang chính: `/prompts` (thư viện prompt), `/library` (Library), `/inbox`, `/generator`, `/generator/history`. Trang Builder `/prompts/:id/build` đã bị gỡ (giờ ra trang 404).

### Template và biến

Bật **Use as template** trong trình soạn prompt (`/prompts/new`, `/prompts/:id`) để hiện khung **Template config**: bên trái là danh sách biến (theo thứ tự xuất hiện trong nội dung), bên phải là nội dung. Mỗi biến có:

- **Add variable** (thêm nhanh): chèn `{{name}}` tại con trỏ, không cần gõ ngoặc.
- **Default**: ghi thẳng vào nội dung dưới dạng `{{name|default}}`; xoá Default thì về `{{name}}`.
- **Hint** và **Example** (mỗi mục tối đa 200 ký tự): lưu trong cột `prompts.variables`. Khi điền template từ card, Hint hiện dưới nhãn và Example hiện làm placeholder `e.g. ...` khi ô còn trống (không bao giờ vào kết quả copy).

Đổi tên hoặc xoá biến thì sửa trực tiếp trong nội dung. Prompt từng lưu từ Builder vẫn là prompt bình thường.

## 4a. Library: danh sách tự giữ và Import from Claude

Mở `/library`. Library là danh sách của bạn trong bảng Supabase `library_items`; không có Sync, không có trạng thái "Not found", không có gì tự thêm, sửa hay xoá. Không có form nhập tay và không có nút Edit.

- **Add item** (cả bản local và bản hosted): một hộp thoại, chọn loại **Plugin** hoặc **Skill**, rồi kéo thả (hoặc chọn) file hoặc thư mục. Skill: file `.md`, name và description đọc từ frontmatter. Plugin: thư mục plugin (hoặc URL repo GitHub công khai, ví dụ `https://github.com/<owner>/<repo>`): mọi plugin trong repo được liệt kê, repo có từ 2 plugin thì các dòng bắt đầu **không tick**; chỉ các item con (command, skill) được lưu; `.mcp.json` không được đọc, không có dòng plugin. Trước khi lưu có bản xem trước từng dòng: **New** / **Update** / **Unchanged** / **Not added** (kèm lý do). Kéo thả lại một item đã có thì cập nhật description trên cùng dòng (id giữ nguyên nên ref của prompt vẫn đúng). Giới hạn: mỗi file ≤ 100 KB, ≤ 500 entry mỗi lần kéo thả, sâu tối đa 3 cấp thư mục. GitHub: gọi thẳng từ trình duyệt, không token, chỉ repo công khai, 60 request API/giờ, mỗi lần đọc dùng 2 request (file raw không tính), tối đa 50 plugin và 300 file; hết hạn mức thì báo lỗi. Command cần plugin; name theo `LIBRARY_NAME`. Trùng type + plugin + name với item có sẵn được coi là Update/Unchanged, không tạo dòng thứ hai.
- **Xoá** từng dòng hoặc chọn nhiều dòng rồi xoá một lần (có xác nhận). Muốn đổi tên hoặc plugin thì xoá rồi Add lại: prompt đang tham chiếu tên cũ hiện missing.
- Tối đa **500 item**, kiểm ở trình duyệt (bảng không có ràng buộc đếm).
- Prompt tham chiếu item theo type + plugin + name. Không có item khớp thì chip ref hiện **missing** (card hiện "n missing"); nút Copy vẫn copy đủ text và prompt không bị sửa. Thêm lại đúng item thì chip hết missing, không cần sửa prompt.

**Import from Claude** (chỉ bản có bridge; bản hosted không có nút này): bridge đọc thiết lập Claude Code qua `GET /api/library/scan` (chỉ đọc, đường dẫn cố định trong code, không nhận path từ trình duyệt):

- user scope: `~/.claude/skills` (không đọc `skills/synced`);
- plugin cài ở mọi scope (`~/.claude/plugins/installed_plugins.json`: user, local, project): command và skill; plugin bị tắt vẫn hiện, gắn nhãn "disabled" và vẫn nhập được.

Không đọc MCP: không `~/.claude.json`, không `.mcp.json`, không `plugin.json`, không connector claude.ai. Library không có loại MCP (ADR-0019); Claude Code tự thấy các MCP server đã kết nối, nên prompt dán vào Claude vẫn dùng được chúng.

Mỗi dòng hiện nguồn: "User", "Local: <thư mục>", "Project: <thư mục>"; danh sách nguồn dài hiện "+N more", tooltip có đủ. Nguồn chỉ hiện trong hộp thoại, không được lưu. Bridge không biết cái nào đang bật, bạn tự chọn. Tiêu đề từng mục (Commands, Skills) và từng nhóm plugin có chevron để thu gọn/mở ra (không nhớ sau khi tải lại; thu gọn không đổi tick). Hộp thoại không tick sẵn item nào: mỗi plugin là một nhóm với MỘT ô tick chung chọn tất cả command và skill của plugin đó chưa có trong Library (vẫn bỏ tick được từng item); item không thuộc plugin nằm ở mục Skills; tick rồi bấm **Import** thì app sao chép đúng các item đó **một lần** vào Library (một câu lệnh, hoặc cả lô hoặc không gì). Item đã có trong Library hiện "Already in your list", không tick được và không bao giờ bị ghi đè. Sau khi nhập, Library không còn liên kết với máy: xoá plugin hoặc sửa file ở máy không đổi gì trong Library. Tên plugin cài từ hai marketplace chỉ được đưa ra một lần. Bridge không chạy hoặc token sai thì hộp thoại báo "Bridge unreachable" kèm Retry, phần còn lại của Library vẫn dùng được.

Giới hạn và lưu ý:

- Không bao giờ trả về url, command, args, env, headers, `installPath`, nội dung file: chỉ tên và mô tả (cắt ở 500 ký tự). Bridge không có công cụ ghi cho Claude, route quét không spawn Claude.
- Quét có trần (500 item, số file đọc, số nguồn); vượt thì bị cắt và đánh dấu `truncated`. Nhập vượt chỗ còn trống dưới 500 thì bị từ chối cả lô ("Only N more items fit").
- Chưa kiểm trên `~/.claude` thật và thư mục Claude desktop thật (ISSUES I68); migration 0002 chưa chạy up/down/up (I66). `npm run test:live` (hai tài khoản test A/B, nhập qua PostgREST thật) chưa chạy cho story này.

## 4b. Gửi prompt từ một phiên Claude Code (Inbox)

Khi `npm run dev` đang chạy, bất kỳ phiên Claude Code nào (ở mọi thư mục) cũng gửi được draft vào **Inbox** của app; mở `/inbox` để xem, **Save** (lưu vào thư viện, áp RLS) hoặc **Discard**.

| Lệnh | Tác dụng |
|---|---|
| `npm --prefix <thư mục Prompt Store> run prompt:send -- "<mục đích prompt>" [--category Engineer]` | Claude headless của bridge viết 1 prompt theo house style (Goal/Context/Task/Constraints/Output, biến `{{param}}`), đưa vào Inbox. Mất tới ~2 phút. |
| `npm run prompt:send -- --file seeds/prompts.seed.json` | Import draft có sẵn (`{ "drafts": [...] }`); file seed gồm 15 prompt đúc kết từ lịch sử các phiên. |
| `npm run prompt:send -- --list` | Liệt kê draft đang chờ. |

- Draft nằm ở `.data/inbox/` (git-ignored), mỗi draft một file JSON; tối đa 500 draft chờ.
- Bridge vẫn không giữ credential Supabase: chỉ trình duyệt (đã đăng nhập admin) mới ghi vào DB.
- Script đọc token từ `.data/bridge.json` của chính bridge để gọi nó (không in token).

## 5. Kiểm thử và kiểm tra

| Lệnh | Tác dụng |
|---|---|
| `npm test` | Chạy Vitest project `unit` (jsdom, `src/**` và `shared/**`) và `bridge` (node, `bridge/**`). Dùng biến môi trường giả, không đọc `.env`, không gọi Supabase hay Claude thật. |
| `npm run test:live` | Chạy project `live` (`supabase/tests/**/*.live.test.ts`): kiểm tra RLS trên **Supabase thật**. Cần `.env` có `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` và hai biến `LIVE_TEST_USER_A_*` (`LIVE_TEST_USER_B_*` tùy chọn), và đã áp dụng `0001`, `0002` và `0003`. Không nằm trong `npm test`. |
| `npm run admin:create` | Tạo user admin trong Supabase Auth thật hoặc gán `app_metadata.role = "admin"` cho user đã có (Admin API, đọc `.env`: `VITE_SUPABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`). Không bao giờ đổi mật khẩu user đã có. Chỉ in tên biến khi cấu hình sai, không in giá trị. |
| `npm run dictionary:seed` | Nạp Dictionary vào Supabase từ `supabase/seed/dictionary.json` (đọc `.env`: `VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`). Mặc định chỉ chạy thử: kiểm tra file, in host và số lượng, không ghi gì. `npm run dictionary:seed -- --apply` thay **toàn bộ** dictionary, kể cả chỉnh sửa tay trên Supabase dashboard. Cần áp dụng `0008` trước. Xem [`docs/runbook.md`](docs/runbook.md). |
| `npm run app:install` | Tạo (hoặc thay) icon **Prompt Store** để mở app một chạm trên macOS, Windows, Ubuntu (mục 4). |
| `npm run bridge:token` | In địa chỉ và token của bridge (tạo `.data/bridge.json` nếu chưa có) để dán vào Settings → Bridge. |
| `npm run icons:gen` | Sinh lại `src/components/icons/data.ts` và `motion.css` từ `scripts/icons/source.json` (hai file sinh ra, không sửa tay). `npm run icons:gen -- --trim <thư mục>` dựng lại `source.json` từ `data.json`, `fill.json` và `mapping.tsv` của artifact "Lucide icon motion" (giữ nguyên `scenes` và `fx` hiện có; động từ `burst` được hỗ trợ; cột 2 của `mapping.tsv` là danh sách key icon; các file này không nằm trong repo). Xem "Icon" bên dưới. |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit`. |
| `npm run lint` | `eslint .`. |
| `npm run check` | Chạy lần lượt `typecheck`, `lint`, `npm test`. Nên chạy trước mỗi lần push. |

CI (`.github/workflows/ci.yml`, GitHub Actions) chạy đúng ba bước này (Node từ `.nvmrc`, không dùng secret, không chạy `test:live`). Xem thêm [`docs/runbook.md`](docs/runbook.md) (phát hành bản Library, áp dụng 0002) và `.team/docs/runbooks/prompt-store.md` (CI, tag, rollback).

### Icon

Mọi icon dùng `<Icon name="heart" />` (`src/components/Icon.tsx`); không còn `lucide-react`. Mặc định icon được tô đặc (`variant="outline"` để chỉ vẽ nét), tĩnh, và ẩn với trình đọc màn hình trừ khi truyền `label`. Chế độ `play`:

- `hover`: chạy một lần khi rê/focus vào icon, vào button/link/menu item chứa nó, hoặc vào tổ tiên có `data-icon-host` (card, hàng danh sách; hover hoặc focus-within).
- `once`: kiểu "On toggle" của artifact (nảy, tia lửa, vệt sáng, không có animation riêng của icon), chạy khi giá trị đổi.
- `loop`: lặp (chỉ loader).

Tia lửa (màu lấy từ token `--icon-*`, nét icon vẫn `currentColor`), đạo cụ của vài icon (`scenes`), vệt sáng trên icon tô đặc và ánh neon ở dark mode chỉ có khi icon đang chạy; `play="none"` không vẽ gì. Icon **không theo `prefers-reduced-motion`** (quyết định của user, 2026-12-11; phần còn lại của UI vẫn theo quy tắc chung trong `src/index.css`). Icon đang chạy bọc hình trong khung con thừa hưởng màu và cỡ của `<svg>` gốc, nên `className` như `size-4 text-...` áp lên gốc là đủ. Checkbox (`src/components/ui/checkbox.tsx`) vẽ bằng `square` / `square-check` / `square-minus`, `play="once"` chỉ khi đổi trạng thái, không chạy lúc mount.

Thêm icon mới: thêm mục vào `icons` và `anim` trong `scripts/icons/source.json` (`els` là chuỗi thẻ SVG, `fill` là mỗi phần tử một chữ cái vai trò, xem đầu `scripts/genIcons.ts`; chỉ nhận thẻ và thuộc tính trong danh sách cho phép), thêm `fx` (tia lửa) cho icon, và `scenes` nếu có đạo cụ; rồi chạy `npm run icons:gen`. Tên mới tự có trong kiểu `IconName`. Bản quyền Lucide (ISC) và Feather (MIT): `src/components/icons/LICENSE`.

## Cấu trúc thư mục

```
bridge/src/        Bridge Hono: app, guard (Host/Origin/token), config (.data/bridge.json), claude/ (spawn CLI), library/ (scanner), routes/
shared/            Code dùng chung frontend + bridge (allowedOrigin, constants, generator)
src/app/           App shell, router, layout, theme
src/features/      auth, prompts, categories, library, generator
src/components/    Component dùng chung (HealthBadge, CopyButton, ui/ ...)
src/lib/           Supabase client, env, bridge client
supabase/          migrations/0001_init.sql, 0002_library_catalog.sql, 0003_prompt_variables.sql, 0004_library_sync_prune.sql, 0005_library_argument_hint.sql, 0006_prompt_source_session.sql, 0007_prompt_tags.sql, 0009_authenticated_grants.sql, 0010_prompt_variables_size.sql, 0011_category_invariants.sql, rollback/0004_library_sync_prune.down.sql, tests/ (live RLS, SQL)
docs/runbook.md    Runbook phát hành bản Library (tiếng Anh)
vite.config.ts     Dev server (cổng 4717, strictPort; không proxy /api)
vitest.config.ts   Projects: unit, bridge
vitest.live.config.ts  Project live (chỉ `npm run test:live`; `npx vitest run` không chạy)
scripts/           admin:create (user admin + role qua Admin API), bridge:token, prompt:send, genIcons (icons:gen), verify:dist
```

## Xử lý sự cố

Huy hiệu trạng thái bridge trong giao diện có các trạng thái sau:

| Trạng thái | Nguyên nhân và cách xử lý |
|---|---|
| Not connected | Chưa ghép cặp. Chạy `npm run bridge:token`, rồi Settings → Bridge → Connect (mục 3a). |
| Unreachable | Bridge chưa chạy hoặc địa chỉ sai. Chạy `npm run dev`, kiểm tra lại địa chỉ/cổng. |
| Token rejected | Token không khớp `.data/bridge.json`. Chạy lại `npm run bridge:token` và Connect lại. |
| Address not allowed | Bridge trả 403 vì Host/Origin không nằm trong allowlist. Mở app đúng URL Vite in ra (khớp `allowedOrigin` trong `.data/bridge.json`; `localhost` và `127.0.0.1` cùng cổng đều được chấp nhận). |
| Claude CLI missing | Chưa cài hoặc bridge không tìm thấy `claude`. Cài CLI (mục 2) và kiểm tra `claude --version` chạy được trong terminal. |
| 502 "Not logged in" khi chạy Generator | Claude CLI chưa đăng nhập, hoặc bridge cũ chưa giữ `USER`/`LOGNAME` (macOS cần chúng để tìm login trong Keychain). Chạy `claude` trong terminal để đăng nhập, rồi khởi động lại `npm run dev`. |

Khác:

- **Cổng bị chiếm**: Vite dùng `strictPort`, nên sẽ thoát thay vì tự chuyển cổng khác (bridge sẽ từ chối cổng lạ). Giải phóng cổng; nếu cổng bridge bị chiếm, sửa `port` trong `.data/bridge.json` rồi chạy lại.
- **Lỗi cấu hình khi khởi động** (`Bridge configuration error: ...` nêu tên trường): sửa trường đó trong `.data/bridge.json`, hoặc xoá file để tạo lại (token mới, ghép cặp lại).
- **Đăng nhập bị từ chối dù đúng mật khẩu**: tài khoản chưa có role admin. Chạy `npm run admin:create` một lần (mục 3).
- **Không vào được màn hình đăng nhập/Supabase không kết nối**: Settings trên màn hình đăng nhập → nhập lại URL và publishable key.
