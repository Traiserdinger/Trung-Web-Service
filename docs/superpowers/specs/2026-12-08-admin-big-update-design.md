# Thiết kế Big Update Trang Quản Trị In 3D (Admin Dashboard)

- **Ngày lập:** 2026-12-08 (bản sửa sau buổi review cùng ngày)
- **Phạm vi:** Trang quản trị (`src/admin/*`, `worker/admin/*`), dữ liệu chung (`src/shared/orderStatus.ts`, `worker/shared/orderRepo.ts`), trang tra cứu khách hàng (`src/pages/TrackPage.tsx`) và migration D1 (`migrations/0007_big_update.sql`).
- **Trạng thái:** Chờ chủ duyệt trước khi lập kế hoạch triển khai.

---

## 1. Mục tiêu & Vấn đề cần giải quyết

### Mục tiêu (Goals)
1. **Nhìn rõ luồng đơn (Flow):** Thay danh sách phẳng hiện tại bằng bảng Kanban theo từng bước trạng thái đang chạy, tách màu rõ ràng từng bước và tách riêng đơn đã xong/huỷ.
2. **Mở rộng quy trình 7 bước:** Tách rõ `Đang thanh toán` và `Đã thanh toán`, thêm `Đã in 3D` để phản ánh đúng vận hành xưởng (đồng bộ cả trang tra cứu của khách).
3. **Trực quan hoá hiệu quả & chi phí theo tuần:** Theo dõi **tiền đã thu thật**, **tiền nhập cuộn nhựa**, **số gram nhựa tiêu thụ**, và **số giờ in** theo từng tuần trên trang Tổng quan, kèm sổ nhập cuộn nhựa đơn giản.
4. **Lịch in & Deadline (1 máy in):** Ghi ngày khách cần nhận đơn (`due_date`) và tự cộng số giờ in lên ngày bắt đầu in khi chuyển đơn sang `Đang in 3D`, có cảnh báo quá tải cho 1 máy in.

### Không nằm trong phạm vi đợt này (Non-goals)
- Quản lý tồn kho trừ gram tự động theo từng cuộn nhựa vật lý (sổ nhập cuộn chỉ để theo dõi chi phí nhựa theo tuần; gram tiêu thụ tính từ `final_grams` của đơn).
- Nhiều máy in hoặc tự chia giờ in sang nhiều ngày (xưởng chạy **1 máy in**, giờ in ghi vào ngày đơn vào `Đang in 3D`).
- Thay đổi trang báo giá công khai (`Quote3DCalculator`) hay cơ chế gửi email Apps Script hiện có.
- Theo dõi hoàn tiền: đơn đã thu tiền mà sau đó huỷ được coi là đã hoàn tiền, không tính vào tiền thu.

### Tiêu chí thất bại cần tránh (Anti-goals)
- Mất dữ liệu đơn cũ, mất cột, hoặc sai lệch trạng thái khi migrate D1.
- Trong khoảng hở giữa lúc chạy migration và lúc deploy xong cả 2 worker, code cũ ghi dữ liệu bị hiểu sai nghĩa (ví dụ gửi nhầm mail hoặc tính nhầm tiền).
- Giao diện rối mắt trên điện thoại hoặc tải chậm vì thêm thư viện biểu đồ nặng.

---

## 2. Phương án đã cân nhắc (Approaches)

### 2.1. Mã trạng thái cho "Đã thanh toán"
- **Phương án A — Giữ nguyên `paid` = "Đang thanh toán", thêm mã mới `confirmed` = "Đã thanh toán" (Đã chọn):** Không đổi dữ liệu cũ. Code admin cũ (chưa deploy lại) vẫn ghi `paid` đúng nghĩa và vẫn gửi mail QR đúng lúc. `StatusForm`, `paymentEmail`, `Datasheet` gần như giữ nguyên.
  - *Đánh đổi:* Tên mã `paid` hơi ngược nghĩa với nhãn. Chấp nhận, ghi chú rõ trong `orderStatus.ts`.
- **Phương án B — Đổi `paid` cũ → `paying`, dùng `paid` cho "Đã thanh toán" (bản đầu của spec):** Tên mã đẹp hơn nhưng migration phải đổi dữ liệu, và worker admin deploy riêng (`deploy:admin`, có lúc không tự deploy khi merge) nên trong khoảng hở code cũ ghi `paid` sẽ bị hiểu thành "Đã thanh toán".
  - *Lý do không chọn:* Rủi ro sai dữ liệu khi deploy, đúng anti-goal.

### 2.2. Ngày thu tiền cho biểu đồ tiền thu
- **Phương án A — Thêm cột `paid_at` vào `orders` (Đã chọn):** `paid_at` khác `NULL` nghĩa là đã thu tiền, giá trị là lúc thu. Cách ghi xem §2.3.
  - *Ưu điểm:* Truy vấn thống kê đơn giản; đơn đi tắt `Đang thanh toán → Đang in` vẫn được tính.
- **Phương án B — Tính từ `order_events` lúc truy vấn:** Không cần cột mới nhưng truy vấn tuần phải join, logic "thu tiền ngày nào" rải trong SQL thống kê, khó test.

### 2.3. Ghi nhận "đã thu tiền" cho đơn thu sau (SPX, in xong mới thu)
Xưởng có đơn thu tiền sau khi in / giao, nên không suy ra "đã thu" từ trạng thái được.
- **Phương án A — Đánh dấu "Đã thu tiền" riêng, tách khỏi trạng thái (Đã chọn):** Chọn `Đã thanh toán` tự đánh dấu; đơn thu sau đi tiếp các bước bình thường, khi tiền về admin bấm **"Đánh dấu đã thu tiền"**. Kanban và Tổng quan nhắc đơn chưa thu.
  - *Ưu điểm:* Ghi đúng tuần tiền về thật (kể cả SPX trả hộ trễ); nhắc được đơn chưa đòi tiền.
  - *Đánh đổi:* Với đơn thu sau, admin phải nhớ bấm một lần (được nhắc bằng nhãn và mục Tổng quan).
- **Phương án B — Ô "Hình thức thanh toán" (trả trước / thu sau), đơn thu sau tự tính đã thu khi `Hoàn tất`:** Ngày ghi là ngày bấm Hoàn tất, không phải ngày tiền về; bấm Hoàn tất khi SPX chưa trả thì biểu đồ sai.
- **Phương án C — Đơn bỏ qua `Đã thanh toán` tự tính đã thu lúc `Hoàn tất`:** Đơn giản nhất nhưng kém chính xác nhất, không nhắc được đơn chưa đòi.

### 2.4. Giao diện trang Đơn hàng
- **Phương án A — Bảng Kanban 6 cột đang chạy + nút chuyển sang Danh sách (Đã chọn):** 6 cột theo đúng thứ tự flow; `Hoàn tất` & `Đã huỷ` ở chế độ Danh sách. Trên mobile mặc định danh sách gom nhóm theo trạng thái.
- **Phương án B — Danh sách gom nhóm thuần túy:** Không trực quan bằng Kanban trên máy tính khi theo dõi nhiều bước liên tiếp.

### 2.5. Ghi nhận giờ in lên Lịch
- **Phương án A — Cộng vào ngày bắt đầu in, tách riêng ngày Deadline (Đã chọn):** Phản ánh tải máy thực tế theo ngày. Đơn in qua đêm vẫn tính tổng giờ ở ngày bắt đầu (chấp nhận với 1 máy).
- **Phương án B — Cộng vào ngày Deadline:** Khó theo dõi tải máy hôm nay.
- **Phương án C — Bắt chọn ngày dự kiến in riêng:** Thêm thao tác không cần thiết.

### 2.6. Thư viện Biểu đồ
- **Phương án A — Tự vẽ bằng SVG + Tailwind theo phong cách Datasheet hiện tại (Đã chọn):** Không thêm dependency, ăn khớp dark/light theme và bảng màu `solder` / `enig` / `alert`.
- **Phương án B — Recharts / Chart.js:** Nặng bundle (~150–300KB), khó đồng bộ với CSS variables.

---

## 3. Chia giai đoạn triển khai

Đây thực chất là 4 phần, làm lần lượt, **mỗi phần một PR**, deploy xong phần trước mới làm phần sau:

| Giai đoạn | Nội dung | Mục spec |
|---|---|---|
| 1 | 7 trạng thái + migration 0007 + quy tắc `print_started_at` + đánh dấu đã thu tiền (`paid_at`) + đồng bộ TrackPage, Pipeline, Datasheet, Badges, Attention | §4.1, §6, §7 (một phần) |
| 2 | Trang Đơn hàng Kanban + Danh sách | §4.2 |
| 3 | Deadline + Lịch in | §4.4 |
| 4 | Sổ nhập cuộn nhựa + biểu đồ tuần | §4.3 |

Migration 0007 chứa **toàn bộ** thay đổi lược đồ (kể cả bảng `filament_spools` và cột `due_date`) để chỉ phải dựng lại bảng `orders` một lần; các giai đoạn sau chỉ thêm code.

---

## 4. Chi tiết thiết kế từng hạng mục

### 4.1. Quy trình 7 trạng thái & Bảng màu

Cập nhật `src/shared/orderStatus.ts` (thêm ghi chú: *mã `paid` mang nghĩa "Đang thanh toán" vì lý do lịch sử*):

| Thứ tự | Mã (`status`) | Nhãn hiển thị | Vai trò & Hành vi | Tông màu đề xuất |
|---|---|---|---|---|
| 1 | `received` | **Đã nhận đơn** | Đơn mới, chờ kiểm tra file & slice | Xám trung tính (`bg-fog text-ink`) |
| 2 | `paid` *(giữ nguyên)* | **Đang thanh toán** | Bắt buộc nhập 4 thông số chốt (hiện chỉ kiểm tra ở UI, giữ nguyên); gửi `paymentEmail` (QR/CK) — **như hiện tại** | Vàng hổ phách (`caution`) |
| 3 | `confirmed` *(mới)* | **Đã thanh toán** | Đã nhận tiền, sẵn sàng lên máy. Tự đánh dấu đã thu tiền | Xanh dương (`sky`) |
| 4 | `printing` | **Đang in 3D** | Ghi `print_started_at`, bắt buộc có `final_hours > 0` | Tím (`violet`) |
| 5 | `printed` *(mới)* | **Đã in 3D** | In xong, chờ đóng gói / giao | Xanh ngọc (`teal`) |
| 6 | `shipping` | **Đang giao hàng** | Đang giao / chờ khách lấy | Xanh lá (`solder`) |
| 7 | `done` | **Hoàn tất** | Xong hoàn toàn | Xám nhạt viền mảnh (như cũ) |
| — | `cancelled` | **Đã huỷ** | Không tính vào tiền thu / giờ in / gram | Đỏ (`alert`) |

`PROGRESS` = 7 bước trên (không có `cancelled`). `Badges.tsx` thêm màu cho `confirmed`, `printed` và đổi màu các bước theo bảng.

**Email khách:** `paymentEmail` vẫn gửi khi chuyển sang `paid` (không đổi). Các bước mới `confirmed`, `printed` dùng `statusEmail` chung như các bước khác.

**Quy tắc mốc thời gian** — xử lý tập trung trong `changeStatus` (`worker/shared/orderRepo.ts`), cùng một câu `UPDATE` với đổi trạng thái. Gọi `from` = trạng thái hiện tại, `to` = trạng thái mới, `now` = ISO UTC:

| Mốc | Gán `= now` khi | Giữ nguyên khi | Đặt `NULL` khi |
|---|---|---|---|
| `print_started_at` | `to = printing` **và** `from ≠ printing` (lưu lại `printing → printing` chỉ để thêm ghi chú thì không đổi ngày) | `to ∈ {printed, shipping, done}`, hoặc `printing → printing` | `to ∈ {received, paid, confirmed, cancelled}` |
| `paid_at` | `to = confirmed` **và** `paid_at IS NULL`; hoặc admin đánh dấu đã thu (xem dưới) | mọi chuyển trạng thái khác (`printing`, `printed`, `shipping`, `done` **không** tự đánh dấu đã thu) | `to ∈ {received, paid, cancelled}`; hoặc admin bỏ đánh dấu |

Hệ quả cần biết: in lại (`printed → printing`) sẽ dời giờ in sang ngày in lại — đúng với tải máy thực tế.

**Đánh dấu đã thu tiền (đơn thu sau):**
- Trang Chi tiết đơn có khối **"Thanh toán"**: hiện `Đã thu tiền lúc dd/MM HH:mm` hoặc `Chưa thu tiền`, kèm nút **"Đánh dấu đã thu tiền"** / **"Bỏ đánh dấu"** (bỏ đánh dấu cần xác nhận). Đánh dấu ghi `paid_at = now`. Không đổi trạng thái, không tạo `order_events`, không gửi mail khách. Nút **"Đánh dấu đã thu tiền"** và `PATCH /payment { paid: true }` chỉ mở cho đơn ở `printing`, `printed`, `shipping`, `done` (đơn trả trước ở `received`/`paid` chuyển sang `confirmed` như bình thường để tránh bị xoá dấu khi sang `paid`); đơn `cancelled` không thao tác được *(chốt sau review QA)*.
- `StatusForm`: khi chuyển sang `shipping` hoặc `done` mà đơn chưa thu tiền, hiện ô tick **"Đã thu tiền"** (mặc định không tick). Tick thì cùng request ghi `paid_at = now`.
- Kanban / Danh sách: đơn ở `printing`, `printed`, `shipping` mà `paid_at IS NULL` có nhãn cam **"Chưa thu"** trên thẻ.
- Tổng quan > Attention: thêm nhóm **"Hoàn tất nhưng chưa thu tiền"** (đơn `done` có `paid_at IS NULL`).
- Ghi audit `order.payment` (`{ paid: true|false, before, after }`).

**Bắt buộc giờ in khi vào `printing`:**
- `POST /api/orders/:code/status` nhận thêm trường tuỳ chọn `hours` (số, `0 < hours ≤ 10.000`, cùng giới hạn `QUOTE_HOURS_MAX`).
- Server: nếu `to = printing` mà đơn không có `final_hours > 0` và request không gửi `hours` (hoặc không gửi `quote` đầy đủ) → trả `400` "Cần nhập số giờ in". Có `hours` thì ghi `final_hours = hours` trong cùng câu `UPDATE` (không đụng 3 thông số chốt còn lại).
- UI `StatusForm`: khi chọn `Đang in 3D` và đơn chưa có giờ in, hiện ô **"Số giờ in (giờ)"** bắt buộc; nếu đã có thì hiện ô đó điền sẵn để sửa (tuỳ chọn).

**Đồng bộ nơi khác:**
- `TrackPage.tsx`: tự hiển thị đủ 7 bước theo `PROGRESS` mới. `TrackView` thêm `paid: boolean` (`paid_at IS NOT NULL`, không lộ thời điểm). Đơn đã qua hai bước thanh toán (`paid`, `confirmed`) mà `paid === false` (đơn thu sau) thì hai bước đó hiện ○ thay vì ✓, để khách không thấy "Đã thanh toán" khi chưa trả tiền *(chủ chọn sau review QA)*. Thiếu khoá `paid` (Worker cũ) thì hiển thị như trước.
- `Overview > Pipeline`: 7 khối isometric, cuộn ngang khi hẹp.
- `Datasheet`: giữ ô "Đang thanh toán" đếm `byStatus.paid` như hiện tại.

---

### 4.2. Trang Đơn hàng (`#/orders`) — Kanban + Danh sách

**Thanh điều khiển:**
- Tiêu đề + ô tìm kiếm (`SearchBox`).
- Bộ chuyển chế độ xem:
  - **`Đang chạy (Kanban)`** *(mặc định trên máy tính)*: 6 cột `received → paid → confirmed → printing → printed → shipping`.
  - **`Danh sách`** *(mặc định khi `< md`)*: tab lọc `Đang chạy`, `Tất cả`, 7 trạng thái, `Đã huỷ`; phân trang như hiện tại.
- Chip lọc nhanh: `Sắp / Quá hạn`, `Chưa có file`.

**Thẻ đơn:**
```text
┌──────────────────────────────┐
│ P3D-261207-RMA9     [⏱ 4.5h] │
│ Đặng Vũ Thuỷ Tiên            │
│ ● Đen · 150.000đ             │
│ 🎯 Cần 12/12  [Chưa có file] │
└──────────────────────────────┘
```
- Bấm thẻ mở `#/orders/:code` để đổi trạng thái. **Không kéo-thả** (tránh bấm nhầm gửi mail khách hoặc bỏ sót giá chốt / giờ in).
- Số tiền trên thẻ: `final_total` nếu có, không thì `estimate.total`.
- **Nhãn deadline** (so theo ngày giờ VN): còn > 1 ngày xám (`Cần 12/12`); hôm nay / ngày mai cam (`Cần hôm nay` / `Cần mai`); quá hạn và chưa `done`/`cancelled` đỏ (`Trễ 2 ngày`).
- **API:** `GET /api/orders?active=1` trả toàn bộ đơn không thuộc `done`/`cancelled`, tối đa 200 đơn, sắp xếp `created_at DESC`, kèm `finalTotal`, `estimateTotal`, `finalHours`, `dueDate`, `printStartedAt`, `paidAt`. Nếu chạm trần 200, trả thêm `truncated: true` để UI hiện dòng cảnh báo.

---

### 4.3. Sổ nhập cuộn nhựa & Thống kê theo tuần

#### A. Sổ nhập cuộn nhựa (trong trang `Màu nhựa` — `#/colors`)
Dưới danh sách màu, thêm mục **"Sổ nhập cuộn nhựa"**:
- **Form nhập nhanh:** màu (chọn từ `colors`, lưu `color_id`, `color_name`, `color_hex`; hoặc gõ tên khác, khi đó `color_id`/`color_hex` để trống); loại nhựa (mặc định `PLA`, gợi ý `PLA` / `PETG` / `ABS` / `TPU`); khối lượng (mặc định `1000` g); giá mua (VNĐ, bắt buộc, số nguyên > 0); ngày nhập (mặc định hôm nay giờ VN `YYYY-MM-DD`); ghi chú ngắn (tuỳ chọn, ≤ 200 ký tự).
- **Bảng lịch sử:** mới nhất trước, có tổng tiền nhập tháng này (giờ VN) và nút **Xoá** (xác nhận nhanh). Tạo/xoá đều ghi `admin_audit` (`spool.create`, `spool.delete`).

#### B. Biểu đồ theo tuần (trang `Tổng quan` — `#/`)
Đặt dưới `Pipeline` + `Datasheet`, nút chọn **`8 tuần`** (mặc định) / **`12 tuần`**. Tuần tính **Thứ 2 → Chủ nhật** theo giờ VN, tuần cuối là tuần hiện tại (chưa trọn).

1. **Biểu đồ 1 (toàn chiều rộng): Tiền đã thu vs. Tiền mua cuộn nhựa (cột đôi)**
   - **Tiền đã thu** (xanh `solder`): tổng `COALESCE(final_total, estimate.total)` của đơn có `paid_at IS NOT NULL` và `status != 'cancelled'`, gom theo **tuần thu tiền** (`paid_at` quy về ngày VN).
   - **Tiền nhập nhựa** (cam `enig`): tổng `price_vnd` của `filament_spools`, gom theo `purchased_at`.
   - Dải số phía trên: **Tổng tiền thu** · **Tổng tiền nhựa** · **Chênh lệch (thu − nhựa)**.

2. **Biểu đồ 2 & 3 (cạnh nhau trên desktop, xếp dọc trên mobile):**
   - **Gram nhựa đã dùng / tuần:** tổng `final_grams` của đơn `status IN ('printing','printed','shipping','done')` và `final_grams > 0`, gom theo tuần của `COALESCE(print_started_at, created_at)`.
   - **Giờ in / tuần:** tổng `final_hours`, cùng điều kiện và cách gom, kèm trung bình giờ/ngày (chia 7; tuần hiện tại chia cho số ngày đã qua).

- **Tương tác:** hover (máy tính) / chạm (điện thoại) vào cột để xem khoảng ngày (vd `02/12 – 08/12`) và số chính xác.
- Ô "Tạm tính 30 ngày" hiện có trong `getStats` giữ nguyên, không đổi định nghĩa.

---

### 4.4. Lịch in & Deadline (`#/calendar`)

Thêm mục **Lịch in** vào menu trái (`Shell.tsx`), giữa `Đơn hàng` và `Màu nhựa`.

**Bố cục:** trái là lưới tháng (Thứ 2 → Chủ nhật) với `‹ Tháng trước`, `Hôm nay`, `Tháng sau ›`; phải là panel chi tiết ngày đang chọn (xuống dưới trên mobile).

**Ô ngày:**
```text
┌───────────────────┐
│ 08      [14.5h ▓] │  ← Tổng giờ in của các đơn bắt đầu in ngày 08/12
│ ── 60% tải máy ── │
│ 🎯 P3D-..RMA9     │  ← Đơn có deadline 08/12
│ 🎯 +1 đơn khác    │
└───────────────────┘
```
- Ngày của `print_started_at` = ngày theo giờ VN (`date(print_started_at, '+7 hours')`; VN không có giờ mùa hè nên cộng cố định 7 giờ là đúng).
- Chỉ tính đơn đang có `print_started_at` (tức `printing`, `printed`, `shipping`, `done`); đơn huỷ đã bị xoá mốc nên tự loại.
- **Ngưỡng màu tải (24h/ngày):** `> 0h – 12h` xanh lá; `> 12h – 18h` vàng/cam; `> 18h` đỏ. Phần trăm có thể vượt 100% (đơn dài hơn 24h) — hiển thị đúng số, thanh tô đầy.

**Panel ngày đang chọn:**
1. **Tải máy trong ngày:** thanh `X.Xh / 24h` + đơn có `print_started_at` rơi vào ngày đó (mã, tên khách, màu, giờ in, trạng thái).
2. **Đơn cần giao (Deadline):** đơn có `due_date` là ngày đó (mã, tên khách, trạng thái; bấm mở chi tiết).
3. **`+ Gắn deadline cho đơn`:** chọn một đơn đang chạy (không thuộc `done`/`cancelled`) rồi lưu `due_date` = ngày đang chọn (ghi đè nếu đơn đã có deadline khác).

**Trang Chi tiết đơn (`OrderFacts`):** thêm ô **"Ngày khách cần (Deadline)"** (date picker + Lưu / Xoá), sửa bất cứ lúc nào không cần đổi trạng thái.

---

## 5. Thứ tự deploy (bắt buộc)

Theo `docs/setup-cloudflare.md` (mục 5–6), merge vào `main` sẽ tự deploy **cả hai** Worker qua Workers Builds. `npm run deploy:admin` **không** chạy migration. Vì vậy làm theo đúng mẫu các đợt 0003/0005:

**Trước khi merge PR giai đoạn 1:**
1. Export backup D1 `trung-3d` (remote).
2. Chạy migration 0007 lên DB preview (`npx wrangler d1 migrations apply DB --remote --preview`), so số dòng `orders` / `order_events` trước và sau.
3. Chạy migration 0007 lên DB thật **bằng tay**: `npx wrangler d1 migrations apply DB --remote`.

**Merge** → hai Worker tự deploy (nếu admin không tự deploy, chạy `npm run deploy:admin`, xem ghi chú trong bộ nhớ dự án).

**Sau khi cả hai Worker đã lên bản mới:**
4. Chạy lại script backfill `scripts/backfill-0007.sql` (bằng `wrangler d1 execute DB --remote --file ...`). Script chỉ điền `print_started_at` còn `NULL` nên chạy lại bao nhiêu lần cũng an toàn. Lý do: trong khoảng hở giữa bước 3 và lúc admin mới lên, code cũ chuyển đơn sang `printing` mà không ghi `print_started_at`. (`paid_at` không cần bù: theo §2.3 chuyển trạng thái không tự đánh dấu đã thu, còn code cũ ghi `paid` vẫn đúng nghĩa "Đang thanh toán".)
5. Kiểm tra nhanh: mở 1 đơn cũ trên admin và `/tra-cuu`, đổi thử trạng thái một đơn test.

Nhờ phương án 2.1.A, trong khoảng hở code admin cũ vẫn ghi đúng nghĩa trạng thái; nó chỉ chưa biết hai trạng thái mới (hiện tạm như `received` nhờ fallback trong `StatusPill`) và chưa ghi `print_started_at` (được bước 4 bù lại).

---

## 6. Cơ sở dữ liệu (D1 Migration `0007_big_update.sql`)

SQLite/D1 không sửa được `CHECK` trên cột có sẵn, nên phải dựng lại `orders` và `order_events`. Đây là **ngoại lệ có chủ đích** với quy ước "migration chỉ thêm" ghi ở `0001_init.sql`: không xoá, không đổi tên cột nào, không đổi giá trị trạng thái nào. Ghi rõ điều này ở đầu file migration.

1. **Bảng `orders`:**
   - Tạo `orders_new` với **đủ mọi cột hiện có** theo đúng thứ tự, kiểu, mặc định và ràng buộc của 0001 + 0005 + 0006:
     - 0001: `code` … `status_updated_at` (giữ nguyên định nghĩa).
     - 0005: `delivery_method TEXT NOT NULL DEFAULT 'staff' CHECK (delivery_method IN ('pickup','staff','spx'))`, `pickup_store TEXT`, `delivery_address TEXT`.
     - 0006: `final_total INTEGER`, `final_grams REAL`, `final_hours REAL`, `final_material_color TEXT`.
     - Đổi duy nhất: `status ... CHECK (status IN ('received','paid','confirmed','printing','printed','shipping','done','cancelled'))`.
     - Thêm: `due_date TEXT` (`YYYY-MM-DD`), `print_started_at TEXT` (ISO UTC), `paid_at TEXT` (ISO UTC).
   - `INSERT INTO orders_new (<liệt kê cột>) SELECT <liệt kê cột> FROM orders` — liệt kê tên cột tường minh, không dùng `SELECT *`.
   - **Backfill** (đơn cũ chưa từng có `confirmed`/`printed`):
     - `print_started_at` cho đơn `printing` / `shipping` / `done` = `MAX(order_events.created_at)` có `status = 'printing'`; không có event thì để `NULL`.
     - **Đơn đang `paid` → chuyển hết sang `confirmed`** *(chủ quyết)*: trước 07/12/2026 nhãn của `paid` là "Đã thanh toán", nên coi các đơn cũ này là đã nhận tiền. `order_events` cũ giữ nguyên, không chèn event mới.
     - `paid_at` cho đơn `paid` (nay là `confirmed`), `printing`, `shipping`, `done` = `MIN(order_events.created_at)` có `status = 'paid'`; không có thì `MIN` của event `printing` / `shipping` / `done`; vẫn không có thì `status_updated_at`. Tức là mọi đơn cũ đã qua bước thanh toán đều coi là đã thu tiền *(Claude chọn cho đơn `printing`/`shipping`/`done`)*.
     - Đơn `received`, `cancelled`: cả hai mốc để `NULL`.
     - Sau deploy, đơn nào chuyển sang `paid` từ 07/12 mà khách thực ra **chưa** trả thì admin tự lùi về `Đang thanh toán` (sẽ xoá `paid_at`).
   - Phần backfill viết sao cho chạy lại được (chỉ cập nhật dòng còn `NULL`) và tách thêm một bản ở `scripts/backfill-0007.sql` để chạy lại sau deploy (§5 bước 4).
   - `DROP TABLE orders; ALTER TABLE orders_new RENAME TO orders;` rồi tạo lại `idx_orders_created_at`, `idx_orders_customer_phone`, thêm `idx_orders_due_date`, `idx_orders_print_started_at`, `idx_orders_paid_at`.
2. **Bảng `order_events`:** dựng lại tương tự, chỉ mở rộng `CHECK`, copy tường minh `id`, `order_code`, `status`, `note`, `created_at`, `email_sent` (giữ nguyên `id` nên `AUTOINCREMENT` tiếp tục từ số lớn nhất), tạo lại `idx_order_events_order_code`.
3. **Bảng mới `filament_spools`:**
   ```sql
   CREATE TABLE filament_spools (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     purchased_at TEXT NOT NULL,      -- YYYY-MM-DD giờ VN
     color_id INTEGER,
     color_name TEXT NOT NULL,
     color_hex TEXT,
     material TEXT NOT NULL DEFAULT 'PLA',
     weight_grams REAL NOT NULL DEFAULT 1000,
     price_vnd INTEGER NOT NULL,
     note TEXT,
     created_at TEXT NOT NULL         -- ISO UTC
   );
   CREATE INDEX idx_filament_spools_purchased_at ON filament_spools (purchased_at);
   ```
4. **Test migration (vitest, dùng fake D1 sẵn có ở `worker/test/fakeD1.ts`: `createFakeD1({ upTo: '0006' })` rồi `applyMigration(db, '0007')`):** áp 0001–0006, chèn dữ liệu mẫu đủ các trạng thái và cột 0005/0006, áp 0007, rồi kiểm tra số dòng, mọi cột giữ nguyên giá trị, backfill đúng, và `CHECK` mới nhận `confirmed`/`printed`.

---

## 7. API mới & Mở rộng (`worker/admin/*`)

| Endpoint | Phương thức | Mô tả |
|---|---|---|
| `/api/orders?active=1` | `GET` | Đơn đang chạy cho Kanban (xem §4.2). |
| `/api/orders/:code/status` | `POST` | Nhận 8 trạng thái; trường tuỳ chọn `hours` và `markPaid` (chỉ dùng khi `to ∈ {shipping, done}`); áp quy tắc `print_started_at` / `paid_at` và bắt buộc giờ in (§4.1). |
| `/api/orders/:code/payment` | `PATCH` | Body `{ paid: boolean }`: `true` ghi `paid_at = now` nếu đang `NULL`, `false` đặt `NULL`; từ chối đơn `cancelled`; audit `order.payment`. |
| `/api/orders/:code/schedule` | `PATCH` | Body `{ dueDate: 'YYYY-MM-DD' \| null }`, kiểm tra đúng định dạng ngày có thật; ghi audit `order.schedule` (trước/sau). |
| `/api/stats/weekly?weeks=8` | `GET` | `weeks ∈ {8, 12}`, mặc định 8. Trả mảng tuần cũ → mới: `weekStart`, `weekEnd` (`YYYY-MM-DD` giờ VN), `revenueVnd`, `spoolCostVnd`, `gramsUsed`, `printHours`, `paidOrderCount`. |
| `/api/calendar?month=YYYY-MM` | `GET` | Đơn có `due_date` hoặc ngày VN của `print_started_at` trong tháng, kèm tổng giờ in theo từng ngày. |
| `/api/spools` | `GET` / `POST` | Danh sách cuộn đã nhập (mới nhất trước) / thêm cuộn (audit `spool.create`). |
| `/api/spools/:id` | `DELETE` | Xoá cuộn (audit `spool.delete`, lưu ảnh chụp bản ghi trong `detail`). |

Thêm các action mới (`order.schedule`, `order.payment`, `spool.create`, `spool.delete`) vào kiểu action trong `src/shared/audit.ts` và cách hiển thị ở trang `Lịch sử`.

---

## 8. Quyết định mặc định đã chốt (để chủ kiểm tra)

1. **Mã trạng thái:** giữ `paid` = Đang thanh toán; thêm `confirmed` (Đã thanh toán) và `printed` (Đã in 3D). *(Đã thống nhất trong buổi review.)*
2. **Tiền trong biểu đồ = tiền đã thu thật**, theo tuần thu tiền (`paid_at`). *(Chủ chọn.)*
3. **Ngày thu tiền lưu ở cột `paid_at`** (phương án 2.2.A). *(Chủ chọn.)* Tên cột là lựa chọn của Claude.
4. **Đánh dấu "Đã thu tiền" tách khỏi trạng thái** cho đơn thu sau (phương án 2.3.A). *(Chủ chọn.)* Chi tiết UI (nút ở Chi tiết đơn, ô tick khi sang `shipping`/`done`, nhãn "Chưa thu", nhóm Attention) là đề xuất của Claude.
5. **Đơn cũ đang `paid` chuyển hết sang `confirmed`** khi migrate. *(Chủ quyết.)* Đơn cũ ở `printing`/`shipping`/`done` cũng coi là đã thu tiền. *(Claude chọn.)*
6. **Đơn huỷ sau khi đã thu tiền** coi như đã hoàn tiền, không tính vào tiền thu; huỷ sẽ xoá `paid_at`. *(Claude chọn.)*
7. **Đơn cũ chưa có giá chốt** tính tiền thu bằng `estimate.total`. *(Claude chọn.)*
8. **Kanban không kéo-thả**, bấm thẻ mở chi tiết đơn.
9. **Gram & giờ in** chỉ tính đơn từ `Đang in 3D` trở đi.
10. **Vào `Đang in 3D` bắt buộc có giờ in**, kiểm tra cả ở server; chỉ cần nhập giờ in, không bắt nhập lại 4 thông số. *(Claude chọn kiểm tra ở server.)*
11. **Lưu lại `printing → printing` không đổi ngày in**; in lại từ `printed` thì dời sang ngày in lại. *(Claude chọn.)*
12. **Ngưỡng tải 1 máy:** `≤ 12h` xanh, `12–18h` vàng/cam, `> 18h` đỏ.
13. **Tuần thống kê:** Thứ 2 → Chủ nhật giờ VN, mặc định 8 tuần (nút 12 tuần).
14. **Audit:** thêm/xoá cuộn nhựa và sửa deadline đều ghi `Lịch sử`.
15. **Chia 4 giai đoạn / 4 PR**, migration gom hết vào giai đoạn 1. *(Claude đề xuất.)*

---

## 9. Phần để kỹ sư triển khai tự quyết (Left to builder)
- Cấu trúc component con trong `src/admin/calendar/*`, `src/admin/orders/*`, `src/admin/overview/*`, `src/admin/spools/*`.
- Chi tiết CSS/SVG cho tooltip biểu đồ và breakpoint responsive.
- Cách tổ chức unit test (`vitest`) cho `orderRepo`, `stats`, `calendar`, `spools` và UI components (test migration bắt buộc theo §6.4).
- Cách tính tuần/ngày VN (SQL `'+7 hours'` hay xử lý trong TypeScript), miễn ranh giới ngày đúng giờ VN.
