# Chốt thông số đơn hàng, đổi nhãn "Đang thanh toán" & gửi email VietQR — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đổi nhãn trạng thái `paid` thành "Đang thanh toán", lưu 4 thông số chốt thực tế (`final_total`, `final_grams`, `final_hours`, `final_material_color`) vào D1 để thay thế giá ước tính, thêm nút tick gửi email cho khách, và gửi email HTML yêu cầu thanh toán kèm mã VietQR động.

**Architecture:** Migration chỉ-thêm (`0006_final_quote.sql`) bổ sung 4 cột trên bảng `orders`. Worker admin dựng email HTML + link VietQR động (`worker/admin/paymentEmail.ts`) và gửi qua `apps-script/Code.gs` (mở rộng `notifyStatus` hỗ trợ `htmlBody`). Giao diện admin gộp 4 ô thông số chốt vào `StatusForm` khi chọn `Đang thanh toán`, có thêm nút "Nhập/Sửa thông số chốt" gọi `PATCH /api/orders/:code/quote` mà không làm rác timeline, cùng checkbox "Gửi email cho khách".

**Tech Stack:** TypeScript, React 19, Tailwind CSS 4, Cloudflare Workers + D1, Google Apps Script, Vitest 5 + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-payment-quote-email-design.md`

## Global Constraints

- Migration D1 chỉ thêm cột, không xoá hay đổi tên cột cũ (`0006_final_quote.sql`).
- Toàn bộ chữ giao diện, email, comment và thông báo lỗi bằng tiếng Việt.
- Giữ nguyên key `'paid'` trong `STATUSES` / `PROGRESS` và dữ liệu D1; chỉ đổi `STATUS_LABEL.paid = 'Đang thanh toán'`.
- Ghi D1 trước, gửi email sau: lỗi gửi mail không được làm mất thay đổi DB.
- `TrackView` (`/tra-cuu`) chỉ thêm `finalTotal: number | null`, tuyệt đối không lộ tên, SĐT, email, địa chỉ.
- Không gửi mail nếu `sendEmail === false` hoặc `order.customerEmail` rỗng.
- Kiểm tra toàn bộ bằng `npm test`, `npm run typecheck:worker`, `npm run build` sau khi hoàn thành.

## Review Focus

- HTML injection trong `customerName`, `materialColor`, `note`, `code` khi dựng email HTML → phải escape HTML (test ở Task 3).
- `POST /api/orders/:code/status` với `sendEmail: false` → lưu trạng thái + 4 thông số chốt bình thường, không gọi Apps Script, `event.emailSent === null` (test ở Task 4).
- Validate số liệu chốt sai (`total <= 0` hoặc số thập phân, `grams <= 0`, `hours <= 0`, `materialColor` rỗng) trên cả `/status` và `/quote` → trả 400 tiếng Việt, không ghi DB (test ở Task 4).
- Đơn không có `customerEmail` trên giao diện admin → ẩn checkbox gửi mail, hiện dòng thông báo và gửi `sendEmail: false` (test ở Task 6).
- `getStats` doanh thu 30 ngày: đơn có cả `estimate.total` và `final_total` chỉ tính `final_total`; đơn tư vấn (`estimate = NULL`) có `final_total` vẫn được cộng; đơn `cancelled` bị loại (test ở Task 1).

---

### Task 1: Migration `0006_final_quote.sql`, trạng thái "Đang thanh toán", `bankConfig` và tầng D1

**Files:**
- Create: `migrations/0006_final_quote.sql`
- Modify: `src/shared/orderStatus.ts:1-29`
- Modify: `src/shared/audit.ts:1-37`
- Modify: `src/config/contactConfig.ts:1-20`
- Modify: `worker/shared/orderRepo.ts:1-75,315-340,425-468`
- Test: `worker/admin/stats.test.ts`

**Interfaces:**
- Produces:
  - `STATUS_LABEL.paid = 'Đang thanh toán'` và `TrackView.finalTotal: number | null` trong `src/shared/orderStatus.ts`.
  - `AuditAction` thêm `'order.quote'` và `describeAudit` trả `` `cập nhật giá chốt đơn ${e.target}` `` trong `src/shared/audit.ts`.
  - `bankConfig = { bankId: 'VCB', bankName: 'Vietcombank', accountNo: '1023240446', accountName: 'NGUYEN DUC TRUNG' }` trong `src/config/contactConfig.ts`.
  - `FinalQuote = { total: number; grams: number; hours: number; materialColor: string }` trong `worker/shared/orderRepo.ts`.
  - `OrderRow` thêm `finalTotal: number | null`, `finalGrams: number | null`, `finalHours: number | null`, `finalMaterialColor: string | null`.
  - `changeStatus(db, code, status, note, at, quote?: FinalQuote): Promise<OrderEvent>`
  - `updateOrderQuote(db, code, quote: FinalQuote): Promise<void>`

- [ ] **Step 1: Tạo migration `migrations/0006_final_quote.sql`**

```sql
-- Thông số chốt thực tế sau khi kiểm tra file / slice. Chỉ thêm.
ALTER TABLE orders ADD COLUMN final_total INTEGER;
ALTER TABLE orders ADD COLUMN final_grams REAL;
ALTER TABLE orders ADD COLUMN final_hours REAL;
ALTER TABLE orders ADD COLUMN final_material_color TEXT;
```

- [ ] **Step 2: Viết test thất bại trong `worker/admin/stats.test.ts` cho `getStats` dùng `final_total`**

Thêm test case:
- Đơn thường có `estimate.total = 100000` và `final_total = 145000` → tính `145000` (không cộng `100000`).
- Đơn tư vấn (`estimate = null`) có `final_total = 200000` → cộng `200000`.
- Đơn `cancelled` có `final_total = 500000` → bỏ qua.
- Kết quả `estimate30Days === 345000`.

- [ ] **Step 3: Chạy test để xác nhận thất bại**

Run: `npx vitest run worker/admin/stats.test.ts`
Expected: FAIL (vì `getStats` chưa đọc `final_total` và `updateOrderQuote` chưa tồn tại).

- [ ] **Step 4: Cập nhật `orderStatus.ts`, `audit.ts`, `contactConfig.ts`, và `orderRepo.ts`**

- `src/shared/orderStatus.ts`: đổi `paid: 'Đang thanh toán'`, thêm `finalTotal: number | null` vào `TrackView`.
- `src/shared/audit.ts`: thêm `'order.quote'` vào `AuditAction` và case `'order.quote'` trong `describeAudit`.
- `src/config/contactConfig.ts`: thêm `export const bankConfig = { bankId: 'VCB', bankName: 'Vietcombank', accountNo: '1023240446', accountName: 'NGUYEN DUC TRUNG' }`.
- `worker/shared/orderRepo.ts`:
  - Thêm 4 trường `finalTotal`, `finalGrams`, `finalHours`, `finalMaterialColor` vào `OrderRow` và `ORDER_COLS`.
  - Export `FinalQuote`.
  - Mở rộng `changeStatus(..., quote?: FinalQuote)`: nếu có `quote`, cập nhật `status, status_updated_at, final_total, final_grams, final_hours, final_material_color` trong cùng `db.batch` với `INSERT INTO order_events`.
  - Thêm `updateOrderQuote(db, code, quote)`.
  - Sửa truy vấn `sum` trong `getStats`: `SELECT COALESCE(SUM(COALESCE(final_total, CASE WHEN json_valid(estimate) AND json_type(estimate, '$.total') IN ('integer', 'real') THEN json_extract(estimate, '$.total') ELSE 0 END)), 0) AS n FROM orders WHERE status != 'cancelled' AND created_at >= ?`.
  - Đảm bảo `insertOrder` và các helper tạo `OrderRow` trong test giữ tương thích (mặc định `null` nếu không truyền, hoặc gán `null` khi insert).

- [ ] **Step 5: Chạy test xác nhận xanh**

Run: `npx vitest run worker/admin/stats.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add migrations/0006_final_quote.sql src/shared/orderStatus.ts src/shared/audit.ts src/config/contactConfig.ts worker/shared/orderRepo.ts worker/admin/stats.test.ts
git commit -m "feat(db): thêm cột thông số chốt, bankConfig và đổi nhãn Đang thanh toán"
```

---

### Task 2: Hỗ trợ gửi email HTML (`htmlBody`) trong Google Apps Script

**Files:**
- Modify: `apps-script/Code.gs:118-124`
- Test: `apps-script/Code.test.ts:19-38,88-90,258-276`

**Interfaces:**
- Produces: `notifyStatus` trong `apps-script/Code.gs` nhận `{ to, subject, text, html?: string }`. Khi `html` là chuỗi không rỗng → gọi `MailApp.sendEmail({ to, subject, body: text, htmlBody: html })`; khi không có `html` → gọi `MailApp.sendEmail(to, subject, text)` như cũ.

- [ ] **Step 1: Viết test thất bại trong `apps-script/Code.test.ts`**

Cập nhật fake `MailApp.sendEmail` trong `load()` để nhận cả 2 chữ ký của Apps Script: `(to, subject, text)` và `({ to, subject, body, htmlBody })`, lưu vào `f.mails` dạng `{ to, subject, text, html?: string }`.
Thêm test:
- `notifyStatus có html → gửi MailApp.sendEmail dạng object kèm htmlBody` (assert `f.mails[0]` có `html: '<p>Xin chào</p>'` và `text: 'Xin chào'`).
- `notifyStatus không có html → giữ nguyên gửi plain text` (assert `f.mails[0]` không có `html`).

- [ ] **Step 2: Chạy test xác nhận thất bại**

Run: `npx vitest run apps-script/Code.test.ts`
Expected: FAIL (Code.gs chưa truyền `htmlBody`).

- [ ] **Step 3: Cập nhật `handleEnvelope_` trong `apps-script/Code.gs`**

Trong nhánh `env.action === 'notifyStatus'`:
```js
if (typeof data.html === 'string' && data.html) {
  MailApp.sendEmail({ to: String(data.to), subject: String(data.subject), body: String(data.text), htmlBody: data.html });
} else {
  MailApp.sendEmail(String(data.to), String(data.subject), String(data.text));
}
```

- [ ] **Step 4: Chạy test xác nhận xanh**

Run: `npx vitest run apps-script/Code.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps-script/Code.gs apps-script/Code.test.ts
git commit -m "feat(apps-script): hỗ trợ gửi email HTML qua htmlBody trong notifyStatus"
```

---

### Task 3: Dựng mẫu email yêu cầu thanh toán HTML + VietQR động

**Files:**
- Create: `worker/admin/paymentEmail.ts`
- Create: `worker/admin/paymentEmail.test.ts`

**Interfaces:**
- Consumes: `bankConfig`, `contactConfig` (`src/config/contactConfig.ts`), `OrderRow`, `FinalQuote` (`worker/shared/orderRepo.ts`), `formatVnd` (`src/utils/format.ts`).
- Produces:
  - `vietQrUrl(amount: number, orderCode: string): string`
  - `formatHoursVi(hours: number): string` (vd `2.5` → `'2,5 giờ (2 giờ 30 phút)'`, `2` → `'2 giờ'`)
  - `paymentEmail(order: Pick<OrderRow, 'code' | 'customerName' | 'customerEmail'>, quote: FinalQuote, note: string | null, siteUrl: string): { to: string | null; subject: string; text: string; html: string }`

- [ ] **Step 1: Viết test thất bại trong `worker/admin/paymentEmail.test.ts`**

Các test case cần có:
1. `vietQrUrl(145000, 'P3D-261207-AB12')` trả đúng URL `https://img.vietqr.io/image/VCB-1023240446-compact2.png?amount=145000&addInfo=P3D-261207-AB12&accountName=NGUYEN%20DUC%20TRUNG`.
2. `paymentEmail(...)` trả `subject` chứa mã đơn và `"Yêu cầu thanh toán"`; `html` và `text` đều chứa tên khách, 4 thông số chốt (`145.000đ`, `42,5 g`, `2,5 giờ`, `PLA - Đen`), thông tin STK (`Vietcombank`, `1023240446`, `NGUYEN DUC TRUNG`, nội dung `P3D-...`), link tra cứu, số Zalo; `html` chứa `<img` với URL VietQR động.
3. Khi có `note`, cả `html` và `text` hiển thị ghi chú.
4. **Security / Review Focus**: `customerName: '<script>alert(1)</script>'`, `materialColor: 'PLA & "Đen"'`, `note: '<img src=x onerror=1>'` → trong `html` mọi `<`, `>`, `&`, `"` đều được escape thành `&lt;`, `&gt;`, `&amp;`, `&quot;`, không có thẻ `<script>` hay `onerror=` thô.

- [ ] **Step 2: Chạy test xác nhận thất bại**

Run: `npx vitest run worker/admin/paymentEmail.test.ts`
Expected: FAIL (file chưa tồn tại).

- [ ] **Step 3: Viết `worker/admin/paymentEmail.ts`**

Dựng helper `escHtml`, `vietQrUrl`, `formatHoursVi`, `paymentEmail`. Layout HTML dùng table + inline CSS (max-width 600px, tương thích Gmail desktop & mobile), phong cách sạch gọn giống CXT (header xanh đậm thương hiệu, bảng 4 thông số chốt, khối VietQR + STK text bên cạnh/dưới, link tra cứu + Zalo).

- [ ] **Step 4: Chạy test xác nhận xanh**

Run: `npx vitest run worker/admin/paymentEmail.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add worker/admin/paymentEmail.ts worker/admin/paymentEmail.test.ts
git commit -m "feat(admin): tạo mẫu email HTML yêu cầu thanh toán kèm VietQR động"
```

---

### Task 4: API Admin — `POST /api/orders/:code/status` và `PATCH /api/orders/:code/quote`

**Files:**
- Modify: `worker/admin/orders.ts:1-144`
- Modify: `worker/admin/api.test.ts`
- Modify: `worker/admin/audit.test.ts`

**Interfaces:**
- Consumes: `FinalQuote`, `changeStatus`, `updateOrderQuote` (Task 1); `paymentEmail` (Task 3).
- Produces:
  - `POST /api/orders/:code/status` nhận `{ status, note?, sendEmail?, quote? }` → trả `{ ok: true, event, quote?: { finalTotal, finalGrams, finalHours, finalMaterialColor } }`.
  - `PATCH /api/orders/:code/quote` nhận `{ total, grams, hours, materialColor, note?, sendEmail? }` → trả `{ ok: true, quote: { finalTotal, finalGrams, finalHours, finalMaterialColor }, emailSent: boolean }`.
  - `handleDelete` dùng `order.finalTotal ?? estimateTotal(order.estimate)`.

- [ ] **Step 1: Viết test thất bại trong `worker/admin/api.test.ts` và `worker/admin/audit.test.ts`**

Trong `worker/admin/api.test.ts`:
1. `POST /api/orders/:code/status` với `status: 'paid'`, `quote: { total: 145000, grams: 42.5, hours: 2.5, materialColor: 'PLA - Đen' }`, `sendEmail: true` → lưu 4 cột `final_*` trong D1, gọi Apps Script `notifyStatus` kèm `html` chứa VietQR, `event.emailSent === 1`.
2. **Review Focus**: `POST /api/orders/:code/status` với `status: 'paid'`, `quote`, `sendEmail: false` → lưu trạng thái + 4 cột `final_*`, **không** gọi Apps Script, `event.emailSent === null`.
3. `POST /api/orders/:code/status` với `status: 'printing'`, `sendEmail: false` → không gọi Apps Script.
4. `PATCH /api/orders/:code/quote` với `sendEmail: false` (hoặc không truyền) → cập nhật 4 cột `final_*`, không tạo thêm `order_events`, không gửi mail.
5. `PATCH /api/orders/:code/quote` với `sendEmail: true` → cập nhật 4 cột `final_*` và gửi email HTML thanh toán.
6. **Review Focus**: Validate lỗi 400 cho `quote` sai (`total: 0`, `total: 100.5`, `grams: -1`, `hours: 0`, `materialColor: '   '`) trên cả `/status` và `/quote`, DB không đổi.

Trong `worker/admin/audit.test.ts`:
- Test `PATCH /api/orders/:code/quote` ghi `admin_audit` với `action: 'order.quote'`, `detail: { before, after, sendEmail, customerEmailed }`, và gửi mail báo chủ khi admin phụ thực hiện.

- [ ] **Step 2: Chạy test xác nhận thất bại**

Run: `npx vitest run worker/admin/api.test.ts worker/admin/audit.test.ts`
Expected: FAIL

- [ ] **Step 3: Cập nhật `worker/admin/orders.ts`**

- Thêm `validateQuote(raw: unknown): { ok: true; quote: FinalQuote } | { ok: false; error: string }` kiểm tra đúng giới hạn từ spec §6.4 (`total` nguyên `1..1_000_000_000`, `grams` `>0..100_000`, `hours` `>0..10_000`, `materialColor` trim `1..120`).
- Mở rộng regex route trong `handleOrders`: `/^\/api\/orders\/([^/]+)(\/status|\/quote)?$/`.
- Cập nhật `handleStatus`:
  - Đọc `sendEmail = body.sendEmail !== false`.
  - Nếu `body.quote !== undefined`, validate bằng `validateQuote`.
  - Gọi `changeStatus(env.DB, code, status, note, at, quote)`.
  - Khi `sendEmail && order.customerEmail`: xác định `effectiveQuote` (từ `quote` vừa gửi hoặc từ `order.final*` nếu đủ 4 trường); nếu `status === 'paid' && effectiveQuote` gửi `paymentEmail(...)`, ngược lại gửi `statusEmail(...)`.
  - Ghi audit kèm `sendEmail` và `quote` (nếu có).
- Thêm `handleQuote` cho `PATCH /api/orders/:code/quote`: validate, cập nhật `updateOrderQuote`, nếu `body.sendEmail === true && order.customerEmail` gửi `paymentEmail(...)`, ghi audit `'order.quote'`.
- Cập nhật `handleDelete`: `total: order.finalTotal ?? estimateTotal(order.estimate)`.

- [ ] **Step 4: Chạy test xác nhận xanh**

Run: `npx vitest run worker/admin/api.test.ts worker/admin/audit.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add worker/admin/orders.ts worker/admin/api.test.ts worker/admin/audit.test.ts
git commit -m "feat(admin-api): chốt thông số đơn, checkbox gửi email và PATCH /quote"
```

---

### Task 5: Trang tra cứu công khai (`/tra-cuu`) hiển thị giá chốt và nhãn mới

**Files:**
- Modify: `worker/public/track.ts:35-52`
- Modify: `src/pages/TrackPage.tsx:55-65`
- Test: `worker/public/track.test.ts` (hoặc file test track hiện có — kiểm tra tên file trước khi sửa), `src/pages/TrackPage.test.tsx`

**Interfaces:**
- Consumes: `OrderRow.finalTotal` (Task 1), `TrackView.finalTotal` (Task 1), `STATUS_LABEL.paid = 'Đang thanh toán'` (Task 1).
- Produces: `/api/track` trả `order.finalTotal`; `TrackPage` hiển thị `thành tiền {formatVnd(order.finalTotal)}` khi `finalTotal !== null`, ngược lại giữ `tạm tính {formatVnd(order.estimateTotal)}`.

- [ ] **Step 1: Viết/cập nhật test thất bại cho `TrackPage.test.tsx` và test worker track**

- Trong `src/pages/TrackPage.test.tsx`:
  - Cập nhật `'Đã thanh toán'` → `'Đang thanh toán'`.
  - Thêm test: khi `finalTotal: 145000` (dù `estimateTotal: 120000`), hiển thị `thành tiền 145.000đ` và không hiển thị `tạm tính 120.000đ`.
  - Khi `finalTotal: null`, vẫn hiển thị `tạm tính 120.000đ`.
- Trong test worker track (`worker/public/*.test.ts`): kiểm tra `finalTotal` được trả về (và vẫn không có `customerName`/`customerPhone`/`customerEmail`).

- [ ] **Step 2: Chạy test xác nhận thất bại**

Run: `npx vitest run src/pages/TrackPage.test.tsx worker/public`
Expected: FAIL

- [ ] **Step 3: Cập nhật `worker/public/track.ts` và `src/pages/TrackPage.tsx`**

- `worker/public/track.ts`: thêm `finalTotal: order.finalTotal` vào `TrackView`.
- `src/pages/TrackPage.tsx`: nếu `order.finalTotal !== null` hiển thị ` · thành tiền ` + `formatVnd(order.finalTotal)`; else if `order.estimateTotal !== null` hiển thị ` · tạm tính ` + `formatVnd(order.estimateTotal)`.

- [ ] **Step 4: Chạy test xác nhận xanh**

Run: `npx vitest run src/pages/TrackPage.test.tsx worker/public`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add worker/public/track.ts src/pages/TrackPage.tsx src/pages/TrackPage.test.tsx worker/public
git commit -m "feat(track): hiển thị giá chốt chính xác và nhãn Đang thanh toán trên /tra-cuu"
```

---

### Task 6: Giao diện Admin — `StatusForm`, `OrderFacts`, `PrintSheet`, `OrderDetail`, `Datasheet`, `Attention`

**Files:**
- Modify: `src/admin/adminApi.ts:50-72,130-140`
- Modify: `src/admin/detail/StatusForm.tsx:1-57`
- Modify: `src/admin/detail/OrderFacts.tsx:1-113`
- Modify: `src/admin/detail/PrintSheet.tsx:77-96`
- Modify: `src/admin/OrderDetail.tsx:1-143`
- Modify: `src/admin/overview/Datasheet.tsx:1-34`
- Modify: `src/admin/overview/Attention.tsx:1-39`
- Test: `src/admin/OrderDetail.test.tsx`, `src/admin/detail/PrintSheet.test.tsx`, `src/admin/Overview.test.tsx`

**Interfaces:**
- Consumes: `POST /api/orders/:code/status` và `PATCH /api/orders/:code/quote` (Task 4).
- Produces:
  - `FinalQuoteInput = { total: number; grams: number; hours: number; materialColor: string }` trong `src/admin/adminApi.ts`.
  - `OrderRow` thêm `finalTotal`, `finalGrams`, `finalHours`, `finalMaterialColor`.
  - `setStatus(code, status, opts?: { note?: string; sendEmail?: boolean; quote?: FinalQuoteInput })`
  - `updateQuote(code, body: FinalQuoteInput & { note?: string; sendEmail?: boolean })`

- [ ] **Step 1: Viết/cập nhật test thất bại trong `OrderDetail.test.tsx`, `PrintSheet.test.tsx`, `Overview.test.tsx`**

- `src/admin/Overview.test.tsx`:
  - Cập nhật `'Đã thanh toán: 0 đơn'` → `'Đang thanh toán: 0 đơn'`.
  - Cập nhật `'Tạm tính 30 ngày'` → `'Doanh thu 30 ngày'`.
  - Cập nhật `'Chờ thanh toán'` → `'Đang thanh toán'` (đếm `stats.byStatus.paid`).
- `src/admin/detail/PrintSheet.test.tsx`:
  - Thêm test: khi `order` có `finalGrams: 42.5`, `finalHours: 2.5`, `finalMaterialColor: 'PLA - Đen'`, dòng tóm tắt `BÀN IN · ...` hiển thị thông số chốt thay cho ước tính.
- `src/admin/OrderDetail.test.tsx`:
  - Chọn trạng thái `Đang thanh toán` → hiện 4 ô (Tổng tiền, Số gram nhựa, Số giờ in, Nhựa + màu) đã điền sẵn từ ước tính của đơn + checkbox `"Gửi email cho khách (...)"` đang tick sẵn.
  - Bỏ tick checkbox và bấm Cập nhật → gọi `setStatus` với `sendEmail: false` và `quote` đầy đủ.
  - **Review Focus**: Đơn không có `customerEmail` → không hiện checkbox gửi mail, hiện dòng `"Đơn này không có email khách — chỉ lưu hệ thống."`, bấm Cập nhật gửi `sendEmail: false`.
  - Bấm nút `"Nhập thông số chốt"` / `"Sửa thông số chốt"` → mở form sửa 4 trường + checkbox gửi email (mặc định bỏ tick) → bấm Lưu gọi `PATCH /api/orders/:code/quote` và cập nhật khối `Thông số chốt`.

- [ ] **Step 2: Chạy test xác nhận thất bại**

Run: `npx vitest run src/admin/OrderDetail.test.tsx src/admin/detail/PrintSheet.test.tsx src/admin/Overview.test.tsx`
Expected: FAIL

- [ ] **Step 3: Cập nhật `adminApi.ts` và các component giao diện admin**

- `src/admin/adminApi.ts`: thêm `FinalQuoteInput`, 4 trường `final*` vào `OrderRow`, cập nhật `setStatus`, thêm `updateQuote`.
- `src/admin/detail/StatusForm.tsx`:
  - Nhận `order: OrderRow` (để biết trạng thái hiện tại, `customerEmail`, và giá trị prefill từ `final*` hoặc `estimate`/`settings`/`colorName`).
  - Khi `status === 'paid'`: hiện 4 input (Tổng tiền VNĐ `type="number" step="1" min="1"`, Số gram nhựa `type="number" step="0.1" min="0.1"`, Số giờ in `type="number" step="0.1" min="0.1"`, Nhựa + màu `type="text" maxLength={120}`), bắt buộc điền hợp lệ.
  - Checkbox `"Gửi email cho khách (${order.customerEmail})"`: tự động đặt `true` khi đổi sang `status !== order.status`, `false` khi `status === order.status`; ẩn khi không có `customerEmail` và hiện dòng chú thích.
- `src/admin/detail/OrderFacts.tsx`:
  - Hiển thị khối **Thông số chốt** khi `order.finalTotal !== null` (giá chốt nổi bật, gram, giờ in, nhựa + màu) + nút `"Sửa thông số chốt"`.
  - Khi `order.finalTotal === null`: hiển thị nút nhỏ `"Nhập thông số chốt"` ngay mục Thông số in.
  - Form sửa inline (khi bấm nút): 4 ô thông số + ghi chú tuỳ chọn + checkbox `"Gửi lại email yêu cầu thanh toán cho khách"` (mặc định bỏ tick, ẩn nếu không có email) + nút Lưu / Huỷ, gọi `onUpdateQuote`.
  - Khi đã có `finalTotal`, đổi nhãn `"Tạm tính"` ở mục Thông số in thành `"Tạm tính ban đầu"` (chữ thường).
- `src/admin/detail/PrintSheet.tsx`: khi có `finalMaterialColor`/`finalHours`/`finalGrams`, ưu tiên hiển thị chúng trong mảng `bits` của dòng `BÀN IN`.
- `src/admin/OrderDetail.tsx`: nối `save` (`setStatus`) và `saveQuote` (`updateQuote`), cập nhật `order` state với 4 trường `final*` mới và gọi `refreshStats?.()`.
- `src/admin/overview/Datasheet.tsx`: đổi `'Tạm tính 30 ngày'` → `'Doanh thu 30 ngày'` (note `'Giá chốt hoặc tạm tính, trừ đơn huỷ'`), đổi `'Chờ thanh toán'` → `'Đang thanh toán'` (`stats.byStatus.paid`, note `'Chờ khách chuyển khoản'`).
- `src/admin/overview/Attention.tsx`: đổi mô tả từ `"chưa thanh toán"` → `"chưa báo giá / xử lý"` và `"Đã nhận từ ..."`.

- [ ] **Step 4: Chạy toàn bộ test suite, typecheck worker và build**

Run: `npm test; npm run typecheck:worker; npm run build`
Expected: Toàn bộ test PASS, không lỗi TypeScript, build `dist/` và `dist-admin/` thành công.

- [ ] **Step 5: Commit**

```bash
git add src/admin
git commit -m "feat(admin-ui): form chốt thông số, checkbox gửi mail và hiển thị giá chốt"
```
