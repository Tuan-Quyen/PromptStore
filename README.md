# Prompt Store

Ứng dụng web cá nhân, chạy local, để một admin duy nhất lưu, phân loại, tái sử dụng và sinh prompt. PromptStore **không** sinh skill, plugin hay MCP config: nó kết hợp những thứ đang có trong **Library** (quét từ `~/.claude`) để viết prompt.

- **Thư viện prompt**: tạo/sửa/xoá/copy prompt, danh mục, tìm kiếm, sao yêu thích, template với biến `{{param}}` và preview trực tiếp. Bấm vào card mở hộp thoại chi tiết (không ghi gì vào clipboard) với nút **Copy**; template có biến có thêm **Fill and copy** để điền giá trị biến (có preview) rồi mới copy. Chọn nhiều card rồi **Delete selected** để xoá hàng loạt (một lần xác nhận). Giao diện kiểu liquid-glass (nền nhuốm màu, bề mặt kính mờ), font Inter. Mỗi prompt là một đoạn text, kèm danh sách tham chiếu (ref) tới command/skill/MCP trong Library.
- **Library** (`/library`): bấm **Sync** để bridge quét plugin, command, skill và MCP server của Claude Code trên máy (chỉ metadata, không có url/command/args/env/headers), lưu vào Supabase. Trong trình soạn prompt, **Insert from Library** chèn câu tham chiếu tại vị trí con trỏ và thêm một chip ref; item không còn trên đĩa hiện nhãn missing. Mỗi dòng có nút xoá và có thể chọn nhiều dòng để xoá một lần (cả trên bản hosted).
- **Generator**: nhập ý tưởng, chọn tối đa 10 item từ Library, trả lời các câu hỏi làm rõ, xem/sửa/refine kết quả (chỉ ra prompt, một đoạn text), lưu vào store (kèm các ref thực sự được dùng). Generator gọi Claude Code headless thông qua một **bridge** local (Hono), không gọi trực tiếp từ trình duyệt.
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

   Migration tạo các bảng `categories`, `prompts`, `generator_sessions`, các trigger/index liên quan và bật RLS với policy theo `user_id` (mỗi user chỉ thấy dữ liệu của mình). Danh mục mặc định được app tạo (RPC `ensure_default_categories`) mỗi phiên sau khi qua admin gate, chỉ khi user chưa có danh mục nào, nên chạy lặp lại vẫn an toàn.

   > **Cảnh báo xoá dữ liệu**: bản có Library cần thêm `supabase/migrations/0002_library_catalog.sql`. Migration này `TRUNCATE` bảng `prompts` và `generator_sessions` (xoá **toàn bộ prompt và phiên Generator của mọi user**, không backup, không khôi phục được); `categories` được giữ. Không có bước tự động nào áp dụng nó: bạn tự chạy, chỉ sau khi đã quyết định bỏ dữ liệu cũ. Thứ tự và cách làm: [`docs/runbook.md`](docs/runbook.md). Project mới tạo xong chạy `0001` rồi `0002` là được (bảng còn trống).

   Thêm `supabase/migrations/0003_prompt_variables.sql` (chạy sau `0002`, cùng cách áp dụng): thêm cột `prompts.variables` (jsonb, mặc định `{}`) cho Hint/Example của biến template. Chỉ thêm cột, không xoá hay sửa dữ liệu. Áp dụng **trước** khi chạy bản mới: thiếu cột này thì mọi thao tác đọc prompt đều lỗi. Rollback thủ công nằm trong comment của file (mất mọi Hint/Example đã lưu).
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
| `LIVE_TEST_USER_A_EMAIL`, `LIVE_TEST_USER_A_PASSWORD`, `LIVE_TEST_USER_B_EMAIL`, `LIVE_TEST_USER_B_PASSWORD` | Chỉ cho `npm run test:live` | Hai user Supabase đã tồn tại và đã xác nhận, khác nhau (dùng tài khoản dùng thử, không dùng mật khẩu thật). Dev và `npm test` bỏ qua các biến này. |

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

Bridge lưu cấu hình trong `.data/bridge.json`. Lần `npm run dev` đầu tiên tự tạo file với mặc định (cổng 8787, origin cho phép `http://localhost:4717`, timeout Claude 120 giây, không có thư mục phụ) và một token ngẫu nhiên. Cổng 4717 cố định (`strictPort`), không dùng 5173 mặc định của Vite để dự án Vite khác không đọc được localStorage của app. File cũ còn origin `http://localhost:5173` được tự đổi sang 4717 khi bridge khởi động.

1. Chạy `npm run bridge:token`: in `Address:` và `Token:` (tạo file nếu chưa có). Token là bí mật.
2. Trong app: Settings → Bridge → **Connect**, dán địa chỉ và token. Kết nối được kiểm tra qua `/api/health`, thành công thì lưu ghép cặp trong trình duyệt.
3. **Áp dụng ngay** (sửa trong Settings → Bridge, ghi vào `.data/bridge.json`): *Claude timeout* (giây, 1-3600; áp dụng từ lượt Claude kế tiếp) và *Extra plugin folders* (đường dẫn tuyệt đối, mỗi dòng một thư mục, tối đa 20; áp dụng từ lần Sync kế tiếp).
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

**Bản hosted (Vercel)**: cùng SPA nhưng không có bridge (không có Generator, Inbox, Library Sync, mục Bridge). Library có thể xoá item (từng dòng và chọn nhiều). Item đã xoá trên bản hosted chỉ xuất hiện lại sau khi bấm **Sync** ở app local. Biến môi trường trên Vercel chỉ gồm `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY` (không cần `ADMIN_EMAIL`); CSP ghim vào đúng một project Supabase. Xem `.team/docs/runbooks/deploy-vercel.md`.

Các trang chính: `/prompts` (thư viện prompt), `/library` (Library), `/inbox`, `/generator`, `/generator/history`. Trang Builder `/prompts/:id/build` đã bị gỡ (giờ ra trang 404).

### Template và biến

Bật **Use as template** trong trình soạn prompt (`/prompts/new`, `/prompts/:id`) để hiện khung **Template config**: bên trái là danh sách biến (theo thứ tự xuất hiện trong nội dung), bên phải là nội dung. Mỗi biến có:

- **Add variable** (thêm nhanh): chèn `{{name}}` tại con trỏ, không cần gõ ngoặc.
- **Default**: ghi thẳng vào nội dung dưới dạng `{{name|default}}`; xoá Default thì về `{{name}}`.
- **Hint** và **Example** (mỗi mục tối đa 200 ký tự): lưu trong cột `prompts.variables`. Khi điền template từ card, Hint hiện dưới nhãn và Example hiện làm placeholder `e.g. ...` khi ô còn trống (không bao giờ vào kết quả copy).

Đổi tên hoặc xoá biến thì sửa trực tiếp trong nội dung. Prompt từng lưu từ Builder vẫn là prompt bình thường.

## 4a. Library: quét `~/.claude`

Mở `/library` và bấm **Sync**. Bridge (`GET /api/library/scan`, chỉ đọc, đường dẫn cố định trong code, không nhận path từ trình duyệt) đọc:

- `~/.claude/plugins/installed_plugins.json` và các plugin đã cài (command, skill, `.mcp.json`);
- các thư mục trong *Extra plugin folders* (Settings → Bridge, lưu ở `.data/bridge.json`; nếu đặt);
- plugin đồng bộ từ tài khoản claude.ai (loại Claude desktop dùng) trong `~/.claude/plugins/synced/*/manifest.json`, tự đọc, không cần đặt biến môi trường (xem bên dưới);
- `~/.claude/skills` (kể cả `skills/synced`);
- `~/.claude.json`: `mcpServers` cấp user và cấp project (chỉ tên server và transport).

Sync chỉ liệt kê những gì Claude đang dùng. Để biết điều đó, bridge đọc thêm (chỉ đọc) `enabledPlugins` và `skillOverrides` trong `~/.claude/settings.json` và `settings.local.json`, `~/.claude/plugins/blocklist.json`, và `disabledMcpServers` trong `~/.claude.json`:

- Plugin đã cài chỉ được liệt kê khi bật ở cấp user (`enabledPlugins`) hoặc trong `.claude/settings.json` (`settings.local.json` ghi đè) của chính project mà nó được cài cho. Không có khoá `enabledPlugins` nghĩa là tắt. Plugin nằm trong blocklist bị loại. Command, skill và MCP của plugin đi theo plugin.
- Skill có `skillOverrides` là `off` bị loại (áp dụng cả skill đồng bộ và skill từ thư mục phụ).
- MCP server chỉ bị loại khi bị tắt (`disabledMcpServers`) ở mọi project chạy nó; tắt ở một project thì vẫn được liệt kê.
- Plugin từ thư mục phụ (*Extra plugin folders*) không có cờ bật/tắt nên luôn được giữ.
- Plugin đồng bộ từ claude.ai: mỗi mục trong `manifest.json` chỉ đọc đúng thư mục của generation đang dùng (`<name>` hoặc `<name>~g<generation>`); các generation cũ, thư mục `.bucket-*` và thư mục không có trong manifest bị bỏ qua. Marketplace lấy từ manifest, khoảng trắng đổi thành `-` (ví dụ "My Uploads" thành `My-Uploads`). Chi tiết hiện nguồn **Synced from claude.ai**. Có trong manifest nghĩa là đang dùng, trừ khi `enabledPlugins` đặt rõ `false` cho plugin đó (khi đó bị ẩn); không có khoá thì vẫn được liệt kê. Blocklist và `skillOverrides` là `off` vẫn áp dụng. Mỗi manifest tối đa 500 mục, phần vượt bị cắt và kết quả quét được đánh dấu `truncated`. Manifest hỏng hoặc không đọc được thì Sync nêu lý do và không đánh dấu missing item đã lưu nào của nguồn đó. Không có thư mục `synced` thì không có gì xảy ra.
- Item bị tắt hiện **Not found on last sync** như item không còn trên đĩa, và quay lại ở lần Sync sau khi bật lại (không nhân đôi).
- File settings không đọc được hoặc sai định dạng thì không ẩn và không đánh dấu missing item nào dựa trên file đó.

Trình duyệt lưu kết quả vào bảng `library_items` qua RPC `sync_library` (một transaction). Item đã có trong DB mà lần quét này không thấy thì bị đánh dấu **missing**, trừ khi nguồn của nó bị bỏ qua vì lỗi đọc (khi đó Sync nêu lý do và không đánh dấu). Trùng giữa `~/.claude` và thư mục phụ: chỉ giữ bản mới nhất (semver, rồi `lastUpdated`, rồi thứ tự nguồn, rồi mtime).

Giới hạn và lưu ý:

- Không bao giờ trả về url, command, args, env, headers, `installPath`, nội dung file. Bridge không có công cụ ghi cho Claude, route quét không spawn Claude.
- Tối đa 500 item mỗi lần quét; vượt thì báo `truncated` và Sync không đánh dấu missing.
- Chưa kiểm trên `~/.claude` thật và thư mục Claude desktop thật (ISSUES I68); migration 0002 chưa chạy up/down/up (I66).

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
| `npm run test:live` | Chạy project `live` (`supabase/tests/**/*.live.test.ts`): kiểm tra RLS trên **Supabase thật**. Cần `.env` có `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` và bốn biến `LIVE_TEST_USER_A/B_*`, và đã áp dụng `0001`, `0002` và `0003`. Không nằm trong `npm test`. |
| `npm run admin:create` | Tạo user admin trong Supabase Auth thật hoặc gán `app_metadata.role = "admin"` cho user đã có (Admin API, đọc `.env`: `VITE_SUPABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`). Không bao giờ đổi mật khẩu user đã có. Chỉ in tên biến khi cấu hình sai, không in giá trị. |
| `npm run bridge:token` | In địa chỉ và token của bridge (tạo `.data/bridge.json` nếu chưa có) để dán vào Settings → Bridge. |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit`. |
| `npm run lint` | `eslint .`. |
| `npm run check` | Chạy lần lượt `typecheck`, `lint`, `npm test`. Nên chạy trước mỗi lần push. |

CI (`.github/workflows/ci.yml`, GitHub Actions) chạy đúng ba bước này (Node từ `.nvmrc`, không dùng secret, không chạy `test:live`). Xem thêm [`docs/runbook.md`](docs/runbook.md) (phát hành bản Library, áp dụng 0002) và `.team/docs/runbooks/prompt-store.md` (CI, tag, rollback).

## Cấu trúc thư mục

```
bridge/src/        Bridge Hono: app, guard (Host/Origin/token), config (.data/bridge.json), claude/ (spawn CLI), library/ (scanner), routes/
shared/            Code dùng chung frontend + bridge (allowedOrigin, constants, generator)
src/app/           App shell, router, layout, theme
src/features/      auth, prompts, categories, library, generator
src/components/    Component dùng chung (HealthBadge, CopyButton, ui/ ...)
src/lib/           Supabase client, env, bridge client
supabase/          migrations/0001_init.sql, 0002_library_catalog.sql, 0003_prompt_variables.sql, tests/ (live RLS)
docs/runbook.md    Runbook phát hành bản Library (tiếng Anh)
vite.config.ts     Dev server (cổng 4717, strictPort; không proxy /api)
vitest.config.ts   Projects: unit, bridge, live
scripts/           admin:create (user admin + role qua Admin API), bridge:token, prompt:send, verify:dist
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

Khác:

- **Cổng bị chiếm**: Vite dùng `strictPort`, nên sẽ thoát thay vì tự chuyển cổng khác (bridge sẽ từ chối cổng lạ). Giải phóng cổng; nếu cổng bridge bị chiếm, sửa `port` trong `.data/bridge.json` rồi chạy lại.
- **Lỗi cấu hình khi khởi động** (`Bridge configuration error: ...` nêu tên trường): sửa trường đó trong `.data/bridge.json`, hoặc xoá file để tạo lại (token mới, ghép cặp lại).
- **Đăng nhập bị từ chối dù đúng mật khẩu**: tài khoản chưa có role admin. Chạy `npm run admin:create` một lần (mục 3).
- **Không vào được màn hình đăng nhập/Supabase không kết nối**: Settings trên màn hình đăng nhập → nhập lại URL và publishable key.
