# Cài đặt Cloudflare (cơ sở dữ liệu, trang admin, triển khai)

Từ bản này, đơn hàng được lưu trong cơ sở dữ liệu **Cloudflare D1** và Trung quản lý đơn ở một **trang admin riêng**, được bảo vệ bằng **đăng nhập bằng mã gửi qua email** (không có mật khẩu). Có hai Worker:

| Worker | Tên | Việc | Cấu hình |
|---|---|---|---|
| Công khai | `trung-pcb-3d` | Trang báo giá, nhận đơn, tra cứu đơn của khách | `wrangler.jsonc` |
| Admin | `trung-3d-admin` | Trang quản lý đơn, đổi trạng thái, sửa màu (chỉ Trung vào được) | `wrangler.admin.jsonc` |

Làm theo các bước dưới đây **một lần**, mất khoảng 45 phút. **Thứ tự rất quan trọng**: tạo D1 và dán id, đặt secret, deploy Worker công khai, deploy Worker admin, điền vars, cập nhật Script Properties của Apps Script rồi deploy lại Apps Script, và **cuối cùng mới đăng nhập admin** (mã đăng nhập đi qua Apps Script mới). Cài Apps Script trước theo [`setup-apps-script.md`](setup-apps-script.md) (bước 1 đến 3) để có URL Web app. Apps Script phải là **phiên bản trong repo này** (`Code.gs` mới có action `notifyStatus`), được deploy kèm Script Properties; bắt buộc phải làm vậy vì script đang deploy hiện tại là bản cũ, không có `notifyStatus` nên sẽ không gửi được mã đăng nhập.

> **Apps Script phải được cập nhật và deploy lại (bước 8) trước khi đăng nhập admin (bước 9)**, vì email chứa mã đăng nhập được gửi đi qua Apps Script (bước 8). Chưa làm bước 8 thì sẽ không nhận được mã.

> **Bí mật không bao giờ được dán vào repo hay vào code website.** Secret chỉ nhập bằng lệnh `wrangler secret put` (hoặc vào Script Properties của Apps Script). Các file `wrangler.jsonc` và `wrangler.admin.jsonc` chỉ chứa giá trị công khai (id cơ sở dữ liệu, địa chỉ website).

> **Khi `APPS_SCRIPT_URL` còn trống**, website chạy như **bản preview**: đơn vẫn được lưu vào D1 và xem được ở trang admin, nhưng **không có upload file STL, không gửi email, không nhắn Telegram**. Hãy điền biến này ở bước 7 để chạy thật.

Các lệnh dưới đây chạy trong thư mục dự án (PowerShell hoặc Terminal).

## 1. Đăng nhập Cloudflare

```powershell
npx wrangler login
```

Trình duyệt mở ra, chọn **Allow**. Chỉ làm một lần trên mỗi máy.

## 2. Tạo cơ sở dữ liệu D1

Tạo hai database: `trung-3d` (chạy thật) và `trung-3d-preview` (cho bản xem thử của nhánh khác).

```powershell
npx wrangler d1 create trung-3d
```
```powershell
npx wrangler d1 create trung-3d-preview
```

Mỗi lệnh in ra một `database_id` (dạng `xxxxxxxx-xxxx-…`). Dán vào các file sau, thay cho dãy `00000000-0000-0000-0000-000000000000`:

| File | Vị trí | id cần dán |
|---|---|---|
| `wrangler.jsonc` | `d1_databases` (khối chính) | id của `trung-3d` |
| `wrangler.jsonc` | `previews` → `d1_databases` → `database_id` | id của `trung-3d-preview` |
| `wrangler.jsonc` | `d1_databases` (khối chính) → `preview_database_id` | id của `trung-3d-preview` (**cùng id**, dán ở cả hai chỗ) |
| `wrangler.admin.jsonc` | `d1_databases` | id của `trung-3d` (cùng DB với Worker công khai) |

`database_id` không phải bí mật, được phép commit. Giữ nguyên `binding` là `DB`.

## 3. Tạo bảng trong cơ sở dữ liệu

```powershell
npx wrangler d1 migrations apply DB --remote
```

Hỏi xác nhận thì gõ `y`. Lệnh tạo bảng đơn hàng, 4 màu mặc định (Đen, Trắng, Đỏ, Nâu) và bảng phục vụ đăng nhập admin (migration `0002`, **bắt buộc có**). Các lần deploy sau, `npm run deploy` tự chạy lại bước này cho database thật nên không cần làm tay nữa.

**Database preview cũng cần tạo bảng**, vì `npm run deploy` chỉ migrate database thật:

```powershell
npx wrangler d1 migrations apply DB --remote --preview
```

**Mỗi khi thêm một file mới trong thư mục `migrations/`, chạy lại lệnh này** cho database preview (database thật thì `npm run deploy` lo).

## 4. Đặt secret

Lệnh sẽ hỏi bạn nhập giá trị (không hiện trên màn hình). Tạo `SHARED_SECRET` bằng:

```bash
openssl rand -hex 32
```

(Máy Windows không có `openssl`: chạy lệnh này trong Git Bash, hoặc dùng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.)

**Worker công khai:**

| Secret | Giá trị lấy ở đâu |
|---|---|
| `SHARED_SECRET` | chuỗi vừa sinh ở trên. **Lưu lại**, còn dùng cho Worker admin ngay bên dưới và ở bước 8 |
| `TELEGRAM_BOT_TOKEN` | token của bot Telegram (từ @BotFather) |
| `TELEGRAM_CHAT_ID` | id cuộc trò chuyện nhận tin báo đơn |
| `TURNSTILE_SECRET` | secret key Cloudflare Turnstile. **Tuỳ chọn**, bỏ qua nếu không dùng |

```powershell
npx wrangler secret put SHARED_SECRET
```
```powershell
npx wrangler secret put TELEGRAM_BOT_TOKEN
```
```powershell
npx wrangler secret put TELEGRAM_CHAT_ID
```
```powershell
npx wrangler secret put TURNSTILE_SECRET
```

**Worker admin** (thêm `-c wrangler.admin.jsonc`). Cần ba secret:

| Secret | Giá trị lấy ở đâu |
|---|---|
| `SHARED_SECRET` | **cùng giá trị** với Worker công khai |
| `ADMIN_SESSION_SECRET` | một chuỗi ngẫu nhiên **mới**, sinh bằng `openssl rand -hex 32`. Dùng để ký mã đăng nhập và phiên đăng nhập |
| `ADMIN_EMAILS` | danh sách email được vào trang admin, cách nhau bằng dấu phẩy, ví dụ `chu@example.com,phu@example.com`. **Email chủ đứng đầu**: chỉ chủ xem được lịch sử thay đổi; các email sau là admin phụ. Không phân biệt hoa/thường |

```powershell
npx wrangler secret put SHARED_SECRET -c wrangler.admin.jsonc
```
```powershell
npx wrangler secret put ADMIN_SESSION_SECRET -c wrangler.admin.jsonc
```
```powershell
npx wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc
```

> **`ADMIN_EMAILS` là secret, không nằm trong `wrangler.admin.jsonc`**, để danh sách admin và việc ai là chủ không nằm trong repo. Muốn thêm/bớt admin thì chạy lại `wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc` với **cả danh sách mới** (email chủ vẫn đứng đầu). Email bị bỏ khỏi danh sách mất quyền ngay ở thao tác kế tiếp, kể cả khi đang đăng nhập. Bản cũ để `ADMIN_EMAILS` trong `vars`: nếu `secret put` báo tên biến đã được dùng, hãy deploy Worker admin bản mới trước (bản mới không còn biến này trong `vars`; trong lúc chưa đặt secret, trang admin từ chối mọi đăng nhập) rồi chạy lại lệnh.

> **Đổi `ADMIN_SESSION_SECRET` là đăng xuất mọi nơi.** Nút Đăng xuất chỉ xoá đăng nhập trên trình duyệt đang dùng. Nếu mất điện thoại hoặc nghi có người khác vào được, hãy đặt lại secret này bằng một chuỗi mới (`openssl rand -hex 32`) rồi `wrangler secret put` lại: mọi phiên cũ mất hiệu lực ngay.

> **Lưu ý thứ tự:** lệnh `secret put` chỉ chạy được khi Worker đã tồn tại. Nếu báo Worker chưa tồn tại, hãy làm bước 5 (Worker công khai) và bước 6 (Worker admin) trước để có lần deploy đầu, rồi quay lại đặt secret và deploy lại.

## 5. Deploy Worker công khai

Trên dashboard Cloudflare, vào **Workers & Pages** → Worker `trung-pcb-3d` → **Settings** → **Build** (Workers Builds), đặt:

| Ô | Giá trị |
|---|---|
| Build command | `npm ci && npm run build` (giữ nguyên nếu đã có) |
| Deploy command | `npm run deploy` |

`npm run deploy` chạy migration D1 rồi deploy Worker. Push lên nhánh `main` là Cloudflare tự làm.

## 6. Deploy Worker admin

Tạo project Workers Builds thứ hai từ **cùng repo** này: **Workers & Pages** → **Create** → **Import a repository** → chọn repo.

| Ô | Giá trị |
|---|---|
| Tên Worker | `trung-3d-admin` |
| Build command | `npm ci` |
| Deploy command | `npm run deploy:admin` |

(Lệnh deploy tự build giao diện admin ra thư mục `dist-admin`.) Sau khi deploy xong, địa chỉ admin là `https://trung-3d-admin.<subdomain>.workers.dev`.

## 7. Điền các biến (vars)

Điền vào hai file rồi commit và push (đây là giá trị công khai, không phải bí mật).

**`wrangler.jsonc` (Worker công khai), mục `vars`:**

| Biến | Giá trị |
|---|---|
| `PUBLIC_SITE_URL` | địa chỉ website khách, ví dụ `https://trung-pcb-3d.<subdomain>.workers.dev` |
| `ADMIN_SITE_URL` | địa chỉ admin ở bước 6 |
| `APPS_SCRIPT_URL` | Web app URL của Apps Script (`https://script.google.com/macros/s/…/exec`) |

**`wrangler.admin.jsonc` (Worker admin), mục `vars`:**

| Biến | Giá trị |
|---|---|
| `APPS_SCRIPT_URL` | cùng URL Apps Script như trên |
| `PUBLIC_SITE_URL` | cùng địa chỉ website khách như trên |

(`ADMIN_EMAILS` không còn ở đây: đó là secret, xem bước 4.)

Bản preview (`previews`) cố ý để `APPS_SCRIPT_URL` trống để xem thử không gửi email hay Telegram thật.

**Kiểm tra bản preview có tách khỏi bản thật không (làm một lần, sau lần build preview đầu tiên).** Cấu hình `previews` chưa được thử trên Cloudflare thật, nên hãy tự xác nhận:

1. Mở địa chỉ preview (link do Cloudflare tạo cho nhánh khác `main`) và gửi thử một đơn. Màn hình xong phải có dòng "Đây là bản thử, không lưu file."
2. Xem các đơn mới nhất trong database **preview**:

   ```powershell
   npx wrangler d1 execute DB --remote --preview --command "SELECT code FROM orders ORDER BY created_at DESC LIMIT 3"
   ```

   Mã đơn vừa gửi phải có ở đây.
3. Chạy lại cùng lệnh nhưng **bỏ `--preview`** để xem database thật `trung-3d`:

   ```powershell
   npx wrangler d1 execute DB --remote --command "SELECT code FROM orders ORDER BY created_at DESC LIMIT 3"
   ```

   Mã đơn thử **không được** xuất hiện ở đây.
4. Kiểm tra Telegram và email: không được có tin nhắn hay email nào về đơn thử.

Nếu đơn thử lại nằm trong database thật, hoặc có Telegram/email gửi đi: **tạm thời đừng dùng preview**. Tắt preview trong Cloudflare (Settings của Worker, phần Previews), hoặc xoá dòng `d1_databases` trong khối `previews` của `wrangler.jsonc` rồi deploy lại, và xoá đơn thử trong trang admin. Sau đó nhờ người rành kỹ thuật xem lại khối `previews`.

Trong `src/config/contactConfig.ts`, `appsScriptUrl` cũng dán **cùng URL Apps Script**. Từ nay trình duyệt chỉ dùng nó để **tải file STL lên** (cần vé do Worker cấp). Đơn hàng thì gửi thẳng cho Worker và lưu trong D1.

Push lên `main` để cả hai Worker deploy lại với các biến mới.

## 8. Cập nhật Apps Script và deploy lại

Mở dự án Apps Script, vào **Project Settings** → **Script properties** và thêm hai dòng (xem thêm [`setup-apps-script.md`](setup-apps-script.md)):

| Property | Giá trị |
|---|---|
| `SHARED_SECRET` | **đúng** chuỗi đã đặt ở bước 4 |
| `WORKER_URL` | địa chỉ Worker công khai, **không** có dấu `/` ở cuối |

Sau đó **deploy lại**: **Deploy** → **Manage deployments** → biểu tượng bút chì → **Version: New version** → **Deploy**. Không tạo version mới thì Apps Script vẫn chạy cấu hình cũ.

## 9. Đăng nhập trang admin

Trang admin không có mật khẩu. Mỗi lần đăng nhập, hệ thống gửi một **mã 6 số** tới email bạn nhập, nếu email đó nằm trong `ADMIN_EMAILS`:

1. Mở địa chỉ admin: https://trung-3d-admin.minhlaductrung.workers.dev
2. Nhập email quản trị (trình duyệt nhớ cho lần sau) rồi bấm **Gửi mã tới email**. Email không có trong danh sách vẫn thấy cùng thông báo "Đã gửi mã nếu email hợp lệ" nhưng không nhận được thư.
3. Mở Gmail, tìm thư có tiêu đề `[In 3D Trung] Mã đăng nhập quản trị: ...`, lấy mã 6 số.
4. Nhập mã vào ô **Mã 6 số** rồi đăng nhập.

Cần biết:

- Mỗi email có mã riêng: admin phụ xin mã không làm hỏng mã chủ đang chờ, và ngược lại. Xin mã mới cho cùng email thì mã cũ của email đó bị huỷ.
- Mã chỉ có hiệu lực **10 phút** và dùng được **một lần**. Nhập sai 5 lần thì mã bị huỷ, phải bấm gửi mã mới. Ngoài ra mỗi mạng (IP) chỉ được thử nhập mã tối đa 10 lần trong 10 phút.
- Có giới hạn chống lạm dụng: mỗi địa chỉ IP chỉ xin mã tối đa 3 lần trong 10 phút, và toàn hệ thống tối đa 20 mã mỗi ngày. Ngoài ra toàn hệ thống chỉ cho phép tối đa 30 lần nhập sai mỗi ngày. Bị chặn thì đợi rồi thử lại.
- Đăng nhập xong, trình duyệt nhớ **7 ngày** rồi hỏi lại mã.
- Không thấy thư: kiểm tra mục Spam, và chắc chắn Apps Script đã cập nhật và deploy lại (bước 8).

## 10. Kiểm tra cuối

1. **Admin có khoá chưa**: mở địa chỉ admin ở **cửa sổ ẩn danh**. Phải thấy màn hình đăng nhập (nút **Gửi mã tới email**), không thấy danh sách đơn. Ngoài ra, gọi `https://trung-3d-admin.minhlaductrung.workers.dev/api/orders` khi chưa đăng nhập phải nhận `401`. Nếu không đúng, kiểm tra `ADMIN_EMAILS` và `ADMIN_SESSION_SECRET` đã đặt chưa.
2. **Đăng nhập admin** theo bước 9: thấy danh sách đơn, có mục **Màu**.
3. **Gửi thử một đơn** ở website (nhập email của bạn, thả file STL nhỏ). Có mã đơn dạng `P3D-…`. Telegram phải nhận tin, Drive có thư mục `P3D-…` chứa file STL.
4. **Tra cứu đơn** đó bằng mã đơn và SĐT ở trang tra cứu: phải thấy trạng thái "Đã nhận đơn".
5. **Đổi trạng thái** đơn trong admin (ví dụ sang "Đang in 3D") và **gõ ghi chú tiếng Việt có dấu** (ví dụ `Đã in xong, đang kiểm tra bề mặt`). Email gửi tới khách phải có **tiêu đề và nội dung hiện đúng dấu tiếng Việt**. Việc này cũng xác nhận chữ ký HMAC giữa Worker và Apps Script hoạt động đúng với UTF-8 trên môi trường thật. Nếu không có email, kiểm tra `SHARED_SECRET` hai nơi giống hệt nhau và Apps Script đã deploy version mới.
6. Tra cứu lại đơn: trạng thái mới và ghi chú hiện ra.

## Triển khai đợt "Admin Dashboard Big Update" (migration 0007)

Đợt này mở rộng `CHECK` trạng thái (thêm `confirmed` = Đã thanh toán, `printed` = Đã in 3D), thêm các cột `due_date`, `print_started_at`, `paid_at` cho `orders` và tạo bảng `filament_spools`. Vì `npm run deploy:admin` **không** chạy migration, làm **đúng thứ tự** dưới đây:

> **Nếu đã bật tự deploy khi merge (Workers Builds, mục 5 và 6), việc merge vào `main` tự deploy cả hai Worker.** Các bước 1–3 phải làm **TRƯỚC khi merge** từ bản checkout có `migrations/0007_big_update.sql`.

1. **Export backup D1 `trung-3d` (remote):**

   ```powershell
   npx wrangler d1 export DB --remote --output backup-before-0007.sql
   ```

2. **Chạy migration `0007` lên DB preview** và so số dòng `orders` / `order_events` trước và sau:

   ```powershell
   npx wrangler d1 migrations apply DB --remote --preview
   ```

3. **Chạy migration `0007` lên DB thật bằng tay, TRƯỚC khi merge vào `main`:**

   ```powershell
   npx wrangler d1 migrations apply DB --remote
   ```

   > **Lưu ý khoảng hở vài phút giữa bước 3 và bước 4:** trong lúc Worker công khai và admin vẫn đang chạy bản cũ, các đơn vừa được chuyển sang `confirmed` ("Đã thanh toán") có thể hiển thị chưa đúng bước hiện tại trên `/tra-cuu` hoặc hiện tạm nhãn "Đã nhận đơn" trên admin cũ. Hãy **merge ngay sau khi bước 3 xong** và tránh đổi trạng thái đơn trong vài phút chờ deploy.

4. **Merge vào `main`** để hai Worker tự deploy. Kiểm tra Worker admin đã deploy bản mới chưa; nếu chưa tự deploy, chạy tay:

   ```powershell
   npm run deploy:admin
   ```

5. **Sau khi cả hai Worker đã lên bản mới, chạy script backfill** để bù `print_started_at` cho các đơn bị chuyển sang `printing` trong khoảng hở giữa bước 3 và lúc admin mới lên (chỉ cập nhật dòng còn `NULL`, chạy lại bao nhiêu lần cũng an toàn):

   ```powershell
   npx wrangler d1 execute DB --remote --file scripts/backfill-0007.sql
   ```

6. **Kiểm tra nhanh:** mở 1 đơn cũ trên trang admin và `/tra-cuu`, đổi thử trạng thái một đơn test. Sau đó rà lại các đơn đã chuyển sang `paid` từ ngày 07/12 mà khách thực tế **chưa** trả tiền để lùi về **"Đang thanh toán"** (thao tác này tự xoá `paid_at`).

## Triển khai đợt "cách nhận hàng, phí thời gian in, admin thứ hai"

Đợt này đổi cả form đặt đơn, Worker công khai và Worker admin, và chúng phụ thuộc nhau, nên **deploy cả hai Worker cùng lúc**.

> **Nếu đã bật tự deploy khi merge (Workers Builds, mục 5 và 6), việc merge vào `main` tự deploy cả hai Worker.** Khi đó bước 1 và bước 2 dưới đây phải làm **TRƯỚC khi merge**; bước 3 tự chạy lúc merge. Lệnh `npm run deploy:admin` **không** chạy migration, nên không thể trông vào nó để tạo bảng mới.

1. **Chạy migration `0005` trên D1 thật, TRƯỚC khi merge vào `main` (và trước khi deploy bất kỳ Worker nào).** Chạy từ một bản checkout của nhánh này (để có file `migrations/0005`). Worker admin đọc cột `admin_codes.email` và bảng `admin_audit`, Worker công khai ghi các cột `delivery_*`; thiếu migration thì cả hai lỗi.

   ```powershell
   npx wrangler d1 migrations apply DB --remote
   ```

   `npm run deploy` (Worker công khai) cũng tự chạy `wrangler d1 migrations apply DB --remote` trước khi deploy, nhưng `npm run deploy:admin` **không** chạy migration. Vì vậy hãy chạy lệnh trên bằng tay trước, để migration xong dù Worker nào deploy trước.

2. **Đặt secret `ADMIN_EMAILS`, cũng TRƯỚC khi merge**: email chủ đứng đầu, rồi tới email admin thứ hai (`<email chủ>` là địa chỉ của chủ shop, không ghi vào repo):

   ```powershell
   npx wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc
   ```

   Khi được hỏi giá trị, nhập `<email chủ>,khang369357@gmail.com`. Chỉ email đứng đầu xem được trang lịch sử thay đổi. Nếu Cloudflare từ chối vì Worker admin đang chạy bản cũ còn khai báo `ADMIN_EMAILS` trong `vars`, hãy merge (để Worker admin mới được deploy, bản mới không còn biến này trong `vars`) rồi đặt secret **ngay sau đó**. Từ lúc deploy tới lúc đặt xong, trang admin trả `401`.

3. **Deploy site và admin cùng lúc.** Nếu đã bật tự deploy khi merge, bước này **tự chạy khi merge vào `main`**, không cần làm gì thêm. Nếu không dùng tự deploy, chạy tay:

   ```powershell
   npm run deploy
   npm run deploy:admin
   ```

4. **Chủ đăng nhập lại admin.** Cookie đăng nhập cũ không còn hợp lệ vì phiên giờ mang theo email. Đăng nhập bằng mã 6 số gửi tới email chủ (bước 9), rồi kiểm tra trang lịch sử thay đổi mở được. Admin thứ hai đăng nhập cùng cách nhưng không thấy trang lịch sử.

## Phát hành bản nhiều file trên một bàn in

Bản này đổi cả Apps Script, cơ sở dữ liệu (migration `0003`, `0004`) và hai Worker. Làm **đúng thứ tự** để đơn đang gửi dở không bị lỗi:

1. **Deploy phiên bản Apps Script mới trước** (xem [`setup-apps-script.md`](setup-apps-script.md)). Bản mới nhận cả vé cũ lẫn vé mới nên làm trước thì không ảnh hưởng gì.
2. **Chạy migration D1 rồi deploy Worker công khai**: `npm run deploy` (migration `0003` tạo bảng file/món và chuyển đơn cũ, `0004` chạy lại phép chuyển đó). Đơn nào Worker cũ còn ghi sau migration thì Worker mới tự bổ sung dòng file/món còn thiếu ngay lần đầu đơn đó được dùng đến (khi file lưu xong hoặc khi mở trong admin). Giao diện khách (front-end) được phát hành cùng Worker công khai ở bước này.
3. **Deploy Worker admin sau cùng**: `npm run deploy:admin`, chỉ khi migration `0003` đã chạy xong. Trang admin mới đọc bảng file/món nên deploy trước migration sẽ lỗi.
4. Khách đang mở tab cũ sẽ thấy "Trang web vừa cập nhật, vui lòng tải lại trang rồi gửi lại": bảo họ tải lại trang là được.

Với các bản phát hành thông thường, không cần chạy `wrangler` lên database thật bằng tay; `npm run deploy` đã lo phần migration. **Ngoại lệ là các đợt có migration mà Worker admin phụ thuộc ngay (như `0005`, `0007` ở trên):** phải chạy migration bằng tay trước khi merge, vì `npm run deploy:admin` không chạy migration.

## Sửa màu in

Vào trang admin → **Màu** để thêm, sửa, tắt màu (tên và mã màu). Không cần sửa code hay deploy lại. Chỉ **màu mẫu của từng loại nhựa** vẫn nằm ở `src/config/pricingConfig.ts`.

## Khi có sự cố

| Triệu chứng | Cách xử lý |
|---|---|
| Admin không cho vào, mọi thao tác báo 401 | Chưa đặt secret `ADMIN_EMAILS` hoặc `ADMIN_SESSION_SECRET` (bước 4) |
| Vừa cập nhật bản nhiều admin, bị đưa về màn hình đăng nhập | Bình thường: định dạng phiên đăng nhập đã đổi, chỉ cần đăng nhập lại một lần |
| Bấm gửi mã mà không có email | Apps Script chưa cập nhật hoặc chưa deploy lại (bước 8), hoặc thư nằm trong Spam |
| Báo "Bạn đã yêu cầu quá nhiều mã, thử lại sau 10 phút" | Đã xin mã quá 3 lần trong 10 phút từ cùng một mạng, đợi 10 phút rồi thử lại |
| Báo "quá nhiều mã hôm nay" hoặc "nhập sai quá nhiều lần hôm nay" | Chạm trần cả ngày toàn hệ thống (20 mã, 30 lần nhập sai). Đợi đến hôm sau, hoặc xoá bộ đếm: `npx wrangler d1 execute DB --remote --command "DELETE FROM rate_hits WHERE key LIKE 'admin-%'"` |
| Chưa áp dụng migration 0002 (lỗi khi gửi mã) | Chạy `npx wrangler d1 migrations apply DB --remote` và thêm `--preview` cho database preview (bước 3) |
| Gửi đơn được nhưng không có email/Telegram/file | `APPS_SCRIPT_URL` còn trống (chế độ preview), hoặc thiếu secret ở bước 4 |
| Email không gửi sau khi đổi trạng thái | `SHARED_SECRET` hai nơi khác nhau, hoặc chưa deploy lại Apps Script (bước 8) |
| `wrangler` báo sai `database_id` | Kiểm tra lại bước 2, id đúng trong cả ba chỗ |
