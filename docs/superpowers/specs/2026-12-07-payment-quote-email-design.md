# Chốt thông số đơn hàng, đổi nhãn "Đang thanh toán" và gửi email VietQR — thiết kế

Ngày: 2026-12-07 · Chủ web: Nguyễn Đức Trung

Ghi chú: "đề xuất của agent" = Trung chưa chỉ định chi tiết, agent đề xuất hợp lý để Trung duyệt hoặc chỉnh.

---

## 1. Mục đích và lý do

Hiện tại quy trình xử lý đơn có hai bất tiện:

1. Bước thứ hai đang gọi là **"Đã thanh toán"** nhưng thực tế sau khi kiểm tra file và slice trên Bambu Studio, Trung cần chuyển đơn sang giai đoạn chờ khách thanh toán rồi mới in.
2. Sau khi slice có số liệu thực tế (tổng tiền chính xác, số gram nhựa, số giờ in, loại nhựa + màu), Trung phải tự nhắn báo giá + gửi ảnh QR cho khách, trong khi hệ thống vẫn giữ mãi giá web ước tính ở trang chi tiết, trang tra cứu và thống kê doanh thu.

Tính năng này đổi bước thứ hai thành **"Đang thanh toán"**, cho phép admin nhập 4 thông số chốt thực tế ngay khi chuyển trạng thái (hoặc sửa lại sau), lưu vào D1 để thay thế giá ước tính, và tuỳ chọn gửi email HTML yêu cầu thanh toán kèm mã VietQR động cho khách.

---

## 2. Mục tiêu

- Đổi nhãn trạng thái `paid` từ **"Đã thanh toán"** sang **"Đang thanh toán"** trên toàn bộ giao diện khách và admin (giữ nguyên mã `paid` trong DB).
- Lưu 4 thông số chốt thực tế vào D1 (`final_total`, `final_grams`, `final_hours`, `final_material_color`) bằng migration chỉ-thêm.
- Khi đơn đã có giá chốt (`final_total`), ưu tiên dùng giá chốt thay cho giá ước tính ở: chi tiết đơn admin, trang tra cứu `/tra-cuu`, thống kê 30 ngày ở Tổng quan, và ảnh chụp audit khi xoá đơn. Trên phiếu in (`PrintSheet`), ưu tiên hiển thị thông số chốt (`finalGrams`, `finalHours`, `finalMaterialColor`) thay cho thông số ước tính.
- Trong form cập nhật trạng thái admin, khi chọn **"Đang thanh toán"**, hiện sẵn 4 ô nhập thông số chốt (điền sẵn từ giá chốt cũ hoặc ước tính của đơn để sửa nhanh).
- Có nút phụ **"Sửa thông số chốt"** để sửa 4 thông số bất kỳ lúc nào (kể cả khi đơn đã sang `Đang in 3D` hay bước sau) mà không làm rác timeline trạng thái.
- Có ô tick **"Gửi email cho khách"** trên cả form đổi trạng thái lẫn form sửa thông số chốt: chỉ khi tick (và đơn có email) mới gửi mail.
- Khi gửi mail yêu cầu thanh toán, gửi email **HTML** (bố cục bảng gọn tham khảo CXT) kèm **ảnh VietQR động** (Vietcombank `1023240446`, `NGUYEN DUC TRUNG`, tự điền sẵn đúng số tiền chốt và nội dung chuyển khoản là mã đơn) và thông tin chuyển khoản dạng chữ bên cạnh.

---

## 3. Không làm (non-goals)

- Không tự động xác nhận chuyển khoản (webhook ngân hàng / đối soát giao dịch).
- Không tạo hay đính kèm file PDF trong email (gửi HTML trực tiếp để khách xem ngay trên điện thoại).
- Không thay đổi công thức ước tính giá phía trình duyệt (`src/utils/pricing.ts`).
- Không thay đổi màn hình đặt đơn của khách (`OrderForm.tsx`).

---

## 4. Điều tuyệt đối tránh (anti-goals)

- **Gửi nhầm email spam khách** khi admin chỉ muốn sửa lại giá/thông số nội bộ: phải kiểm tra rõ cờ `sendEmail` từ client; khi không tick tuyệt đối không gọi Apps Script.
- **Mất thay đổi DB khi email lỗi**: luôn ghi D1 trước, gửi email sau (giống nguyên tắc hiện có); lỗi gửi mail không làm hỏng thao tác lưu.
- **Lộ thông tin cá nhân trên `/tra-cuu`**: `TrackView` chỉ thêm `finalTotal`, tuyệt đối không lộ tên, SĐT, email, địa chỉ.
- **HTML injection trong email**: mọi dữ liệu chuỗi người dùng (`customerName`, `materialColor`, `note`, `code`) phải được escape HTML trước khi ghép vào `htmlBody`.
- **Phá vỡ đơn cũ**: đơn cũ trong D1 không có cột `final_*` (giá trị `NULL`) vẫn hiển thị bình thường bằng `estimate` như trước; đơn cũ có `status = 'paid'` tự mang nhãn mới.

---

## 5. Cách tiếp cận đã cân nhắc

| Cách | Đánh đổi | Kết quả |
|---|---|---|
| **A. Thêm 4 cột riêng trên `orders` + tạo mẫu HTML ở Worker** (`Code.gs` chỉ thêm hỗ trợ `htmlBody`) | Truy vấn SQL trực tiếp (`COALESCE`), dễ test template bằng Vitest, sau này sửa câu chữ/giao diện mail không phải deploy lại Apps Script. Cần deploy Apps Script đúng 1 lần đầu. | **Trung chọn** |
| B. Thêm 1 cột JSON `final_quote` + tạo HTML trong Apps Script | Ít cột hơn nhưng mỗi lần sửa mẫu mail lại phải copy-paste & deploy tay Apps Script, khó dùng chung `contactConfig.ts` và khó viết test. | Loại |

---

## 6. Thiết kế chi tiết

### 6.1 Trạng thái đơn (`src/shared/orderStatus.ts`)

- Giữ nguyên key `'paid'` trong `STATUSES` và `PROGRESS`:
  `received ('Đã nhận đơn') → paid ('Đang thanh toán') → printing ('Đang in 3D') → shipping ('Đang giao hàng') → done ('Hoàn tất')`, cộng `cancelled ('Đã huỷ')`.
- Đổi `STATUS_LABEL.paid = 'Đang thanh toán'`.
- Trên trang Tổng quan (`src/admin/overview/Datasheet.tsx`, đề xuất của agent): đổi ô thứ 4 từ `Chờ thanh toán` (đếm `received`) thành `Đang thanh toán` (đếm `stats.byStatus.paid`, ghi chú `'Chờ khách chuyển khoản'`), vì đơn ở `received` thực chất là đơn mới nhận/chờ báo giá.
- Mục "Cần chú ý" (`src/admin/overview/Attention.tsx`, đề xuất của agent): giữ nguyên truy vấn `staleList` trong `getStats` (`status = 'received' AND created_at < 24h`) để không bỏ sót đơn mới nhận quá 24 giờ chưa báo giá, chỉ đổi lời mô tả từ `"chưa thanh toán"` sang `"chưa báo giá / xử lý"`.

### 6.2 Cơ sở dữ liệu — migration `migrations/0006_final_quote.sql`

Chỉ thêm cột vào bảng `orders`:

```sql
-- Thông số chốt thực tế sau khi kiểm tra file / slice. Chỉ thêm.
ALTER TABLE orders ADD COLUMN final_total INTEGER;
ALTER TABLE orders ADD COLUMN final_grams REAL;
ALTER TABLE orders ADD COLUMN final_hours REAL;
ALTER TABLE orders ADD COLUMN final_material_color TEXT;
```

- `final_total`: tổng tiền chốt (VNĐ, số nguyên dương).
- `final_grams`: số gram nhựa in thực tế (số dương, cho phép thập phân vd `42.5`).
- `final_hours`: số giờ in thực tế (số dương, cho phép thập phân vd `2.5` = 2 giờ 30 phút).
- `final_material_color`: chuỗi loại nhựa + màu thực tế (vd `PLA - Đen`).
- Cập nhật `OrderRow`, `ORDER_COLS` trong `worker/shared/orderRepo.ts` và `OrderRow` trong `src/admin/adminApi.ts`.

### 6.3 Cấu hình ngân hàng & VietQR động (`src/config/contactConfig.ts`)

Thêm `bankConfig` trong `src/config/contactConfig.ts` để Trung dễ tự sửa khi cần:

```ts
export const bankConfig = {
  bankId: 'VCB',
  bankName: 'Vietcombank',
  accountNo: '1023240446',
  accountName: 'NGUYEN DUC TRUNG',
}
```

URL VietQR động (không cần đăng ký hay API key):
`https://img.vietqr.io/image/${bankId}-${accountNo}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(orderCode)}&accountName=${encodeURIComponent(accountName)}`

### 6.4 Hợp đồng API (`worker/admin/orders.ts` & `src/admin/adminApi.ts`)

#### Validate thông số chốt (`FinalQuoteInput`)
Dùng chung cho cả hai endpoint:
- `total`: số nguyên hữu hạn, `1 <= total <= 1_000_000_000`.
- `grams`: số hữu hạn, `0 < grams <= 100_000`.
- `hours`: số hữu hạn, `0 < hours <= 10_000`.
- `materialColor`: chuỗi sau `trim()`, độ dài `1..120`.
- Nếu sai → trả `400` với thông báo lỗi tiếng Việt rõ ràng.

#### 1) `POST /api/orders/:code/status`
- Body: `{ status: OrderStatus, note?: string, sendEmail?: boolean, quote?: FinalQuoteInput }`.
- `sendEmail`: mặc định `true` nếu không truyền (tương thích ngược). Nếu `false` → không gửi email, `event.emailSent = null`.
- Nếu có `quote`: validate chặt và cập nhật 4 cột `final_*` **trong cùng `db.batch`** với `UPDATE orders SET status = ...` và `INSERT INTO order_events`.
- Gửi email (khi `sendEmail !== false` và đơn có `customerEmail`):
  - Nếu `status === 'paid'` và đơn có đủ 4 thông số chốt (từ `quote` vừa gửi hoặc đã lưu sẵn trên `order`) → gửi **email yêu cầu thanh toán HTML** (kèm `note` nếu có).
  - Các trường hợp khác → gửi email đổi trạng thái plain text như hiện tại.
- Trả `{ ok: true, event, order }` (hoặc trả thêm 4 trường `final_*` đã lưu để UI cập nhật ngay không cần gọi lại GET).
- Audit (`order.status`): ghi `detail: { from, to, note, sendEmail, customerEmailed, ...(quote ? { quote } : {}) }`.

#### 2) `PATCH /api/orders/:code/quote`
- Dùng khi admin bấm "Sửa thông số chốt" (không đổi trạng thái, không thêm dòng vào `order_events`).
- Body: `{ total, grams, hours, materialColor, note?: string, sendEmail?: boolean }`.
- `sendEmail`: mặc định `false` (đề xuất của agent: sửa thông số không tự gửi lại mail trừ khi admin chủ động tick).
- Validate 4 trường → cập nhật 4 cột `final_*` trong D1.
- Nếu `sendEmail === true` và đơn có `customerEmail` → gửi email yêu cầu thanh toán HTML (kèm `note` nếu có).
- Ghi `admin_audit` với action mới `'order.quote'`, `detail: { before, after, sendEmail, customerEmailed }`. Thêm `'order.quote'` vào `AuditAction` và câu mô tả `"cập nhật giá chốt đơn ${e.target}"` trong `src/shared/audit.ts`.
- Trả `{ ok: true, quote: { finalTotal, finalGrams, finalHours, finalMaterialColor }, emailSent }`.

### 6.5 Gửi email HTML (`apps-script/Code.gs` & `worker/admin/paymentEmail.ts`)

- **`apps-script/Code.gs`**: trong `handleEnvelope_` khi `env.action === 'notifyStatus'`:
  - Nếu `typeof data.html === 'string' && data.html`: gọi `MailApp.sendEmail({ to: String(data.to), subject: String(data.subject), body: String(data.text), htmlBody: data.html })`.
  - Ngược lại: giữ nguyên `MailApp.sendEmail(String(data.to), String(data.subject), String(data.text))`.
  - Tương thích ngược 100% với email mã đăng nhập, email thông báo chủ và email đổi trạng thái thường.
- **`worker/admin/paymentEmail.ts`**:
  - Tiêu đề: `[In 3D Trung] Yêu cầu thanh toán đơn ${order.code}`.
  - Nội dung HTML (inline CSS, tối đa 600px, hiển thị tốt trên Gmail web và mobile, bố cục bảng gọn lấy cảm hứng từ CXT):
    - Thanh tiêu đề: **IN 3D TRUNG** — *Yêu cầu thanh toán đơn #{code}*.
    - Lời chào `Chào {customerName},` và câu dẫn ngắn: đơn đã được kiểm tra file và chốt thông số in.
    - Bảng thông số chốt:
      - Loại nhựa & màu (`finalMaterialColor`)
      - Khối lượng nhựa (`finalGrams` g)
      - Thời gian in (`finalHours` giờ, kèm dạng giờ + phút nếu có phần lẻ, vd `2,5 giờ (2 giờ 30 phút)`)
      - **Tổng thanh toán** (`formatVnd(finalTotal)`, chữ đậm nổi bật)
    - Ghi chú của admin (nếu có `note`).
    - Khối thanh toán: ảnh **VietQR động** (rộng ~240px, `alt="Mã QR chuyển khoản Vietcombank"`) đặt cạnh/trên thông tin tài khoản dạng chữ (**Ngân hàng: Vietcombank**, **Số TK: 1023240446**, **Chủ TK: NGUYEN DUC TRUNG**, **Số tiền**, **Nội dung CK: `{code}`**) để khách copy được nếu app mail chặn ảnh.
    - Lời nhắc sau thanh toán ("Sau khi nhận được thanh toán, mình sẽ tiến hành in ngay."), link tra cứu đơn (`/tra-cuu?ma={code}`), và số Zalo hỗ trợ (`contactConfig.phone`).
  - Bản `text` (plain text fallback) chứa đầy đủ 4 thông số + STK + nội dung CK + link tra cứu.

### 6.6 Thay thế giá ước tính bằng giá chốt

- **Chi tiết đơn admin (`src/admin/detail/OrderFacts.tsx`)**:
  - Khi `order.finalTotal !== null`: hiển thị một mục nổi bật **Thông số chốt** (Tổng tiền chốt cỡ lớn, Số gram thực tế, Thời gian in thực tế, Loại nhựa + màu) + nút nhỏ **"Sửa thông số chốt"**.
  - Khi `order.finalTotal === null` (đề xuất của agent): vẫn hiển thị nút nhỏ **"Nhập thông số chốt"** ở đầu mục Thông số in để admin có thể bổ sung số liệu chốt cho đơn cũ (đang ở `paid`/`printing`) hoặc ghi trước mà không tạo thêm dòng thừa trong timeline.
  - Ở mục "Thông số in" (từ lúc khách đặt), đổi nhãn "Tạm tính" thành **"Tạm tính ban đầu"** (cỡ chữ thường) khi đã có giá chốt, để admin vẫn đối chiếu được.
- **Phiếu in (`src/admin/detail/PrintSheet.tsx`, đề xuất của agent)**: phiếu in vốn không hiển thị giá (chỉ hiển thị thông số xưởng in); khi đơn đã có thông số chốt (`finalGrams`, `finalHours`, `finalMaterialColor`), ưu tiên hiển thị các thông số chốt này trên dòng tóm tắt của phiếu in thay cho ước tính ban đầu.
- **Trang tra cứu công khai (`worker/public/track.ts` + `src/pages/TrackPage.tsx`)**:
  - `TrackView` thêm `finalTotal: number | null`.
  - Khi `finalTotal !== null`, hiển thị `thành tiền {formatVnd(finalTotal)}` thay vì `tạm tính {formatVnd(estimateTotal)}`.
- **Thống kê 30 ngày (`worker/shared/orderRepo.ts` `getStats`)**:
  - Tính tổng bằng:
    ```sql
    SELECT COALESCE(SUM(
      COALESCE(
        final_total,
        CASE WHEN json_valid(estimate) AND json_type(estimate, '$.total') IN ('integer', 'real')
          THEN json_extract(estimate, '$.total') ELSE 0 END
      )
    ), 0) AS n
    FROM orders WHERE status != 'cancelled' AND created_at >= ?
    ```
  - Cập nhật nhãn trên `Datasheet.tsx` từ `'Tạm tính 30 ngày'` thành `'Doanh thu 30 ngày'` (ghi chú `'Giá chốt hoặc tạm tính, trừ đơn huỷ'`, đề xuất của agent).
- **Ảnh chụp audit xoá đơn (`worker/admin/orders.ts` `handleDelete`)**: `total: order.finalTotal ?? estimateTotal(order.estimate)`.

### 6.7 Giao diện form trong trang Chi tiết đơn (`StatusForm.tsx` & `OrderDetail.tsx`)

- **Trong `StatusForm`**:
  - Khi chọn trạng thái **`Đang thanh toán` (`paid`)**: hiện khung 4 ô nhập (Tổng tiền VNĐ, Số gram nhựa, Số giờ in, Loại nhựa + màu).
    - Tự điền sẵn giá trị ban đầu: ưu tiên từ `order.final_*` (nếu đã chốt trước đó); nếu chưa có thì lấy từ `order.estimate` (`total`, `grams`, `timeSec / 3600` làm tròn 2 chữ số) và `order.settings.material` + `order.colorName` (vd `PLA - Đen`).
    - Bắt buộc điền đủ 4 ô hợp lệ mới cho bấm Cập nhật khi chọn `paid` (đề xuất của agent: tránh chuyển sang `Đang thanh toán` mà quên chốt giá).
  - **Ô tick "Gửi email cho khách"**:
    - Hiện ngay trên nút Cập nhật (áp dụng cho mọi trạng thái).
    - Nếu đơn có `customerEmail`: hiện checkbox `"Gửi email cho khách ({email})"`. Khi chọn trạng thái mới (`status !== order.status`) mặc định **tick**; khi giữ nguyên trạng thái (`status === order.status`) mặc định **bỏ tick**. Admin có thể bật/tắt tuỳ ý.
    - Nếu đơn **không có** `customerEmail`: không hiện checkbox, chỉ hiện ghi chú `"Đơn này không có email khách — chỉ lưu hệ thống."`.
- **Nút "Sửa thông số chốt"** (khi đơn đã có giá chốt hoặc đang ở bất kỳ trạng thái nào):
  - Mở form gọn (inline ngay trong `OrderFacts` hoặc hộp thoại nhỏ) gồm 4 ô thông số + ô ghi chú tuỳ chọn + checkbox `"Gửi lại email yêu cầu thanh toán cho khách"` (mặc định **bỏ tick**).
  - Gọi `PATCH /api/orders/:code/quote`, cập nhật lại `order` và gọi `refreshStats?.()`.

---

## 7. Ràng buộc

- Migration D1 chỉ thêm cột, không xoá/đổi tên cột cũ.
- Toàn bộ chữ giao diện, email, comment và thông báo lỗi bằng tiếng Việt.
- Giữ nguyên cơ chế bảo mật admin (cookie `__Host-`, kiểm tra `Origin`, ẩn lịch sử với admin phụ).
- Viết/cập nhật test Vitest cho: migration/repo (`fakeD1` + `orderRepo`), API admin (`api.test.ts`, `stats.test.ts`, `audit.test.ts`), `paymentEmail` HTML/text + escape HTML, `apps-script/Code.test.ts`, `TrackPage` + `track.ts`, và UI admin (`OrderDetail.test.tsx`, `Overview.test.tsx`).

---

## 8. Để người làm tự quyết

- Cách tách component cụ thể cho form sửa thông số chốt (inline trong `OrderFacts` hay component `QuoteEditForm.tsx` riêng).
- Định dạng hiển thị số giờ in cụ thể (ví dụ `2,5 giờ` hay `2 giờ 30 phút`).
- Chi tiết CSS inline trong email HTML miễn gọn, dễ đọc trên Gmail desktop & mobile.
- Thứ tự chia commit.

---

## 9. Triển khai

1. **Kiểm tra đơn cũ ở trạng thái `paid` trước khi deploy:** chạy `SELECT code FROM orders WHERE status = 'paid'` trên D1 thật; nếu còn đơn đã thanh toán theo nghĩa cũ, chuyển sang `printing` trước để khách không thấy nhầm nhãn "Đang thanh toán".
2. Cập nhật `apps-script/Code.gs` trên Google Apps Script và **deploy lại bản Web App mới** (để hỗ trợ `htmlBody`).
3. **Đúng thứ tự migrate → deploy công khai → deploy admin** (vì cả hai Worker đều truy vấn cột `final_*`):
   - Chạy `npm run deploy` (tự chạy migration `0006_final_quote.sql` trên D1 thật và deploy Worker công khai cho `/tra-cuu`).
   - Sau đó chạy `npm run deploy:admin` (deploy Worker admin).
   - Với môi trường preview, chạy tay `npx wrangler d1 migrations apply DB --remote --preview` trước khi truy cập bản preview.
