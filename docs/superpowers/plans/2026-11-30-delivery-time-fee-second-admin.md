# Cách nhận hàng, phí 8k/giờ, admin thứ hai có lịch sử — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khách chọn cách nhận hàng (kèm địa chỉ khi giao), phí thời gian in 8.000đ/giờ, lời nhắn chờ báo giá sau khi gửi đơn, và một admin phụ đăng nhập bằng email riêng mà mọi thay đổi được ghi lịch sử và báo email cho chủ.

**Architecture:** Thêm cột vào `orders` và bảng `admin_audit` bằng một migration chỉ-thêm. Kiểu và nhãn cách nhận hàng dùng chung ở `src/shared/delivery.ts` cho site, worker công khai và trang admin. Đăng nhập admin chuyển sang nhiều email (`ADMIN_EMAILS`, email đầu là chủ), phiên mang email; mọi thao tác ghi của admin đi qua `worker/admin/audit.ts`.

**Tech Stack:** React 19 + Vite + Tailwind 4, Cloudflare Workers + D1, Vitest (jsdom cho UI, `worker/test/fakeD1.ts` cho D1), Google Apps Script (`notifyStatus` gửi mail).

**Spec:** `docs/superpowers/specs/2026-11-30-delivery-time-fee-second-admin-design.md`

## Global Constraints

- Migration chỉ thêm, không xoá/đổi tên cột.
- Mọi chữ hiện ra và chú thích mã nguồn bằng tiếng Việt.
- Giữ nguyên: kiểm tra `Origin`, rate limit, cookie `__Host-admin_session` HttpOnly/Secure/SameSite=Strict, so sánh `safeEqual`.
- `delivery_method` ∈ `pickup | staff | spx`; `pickup_store` ∈ `ba-to | dinh-hoa`; địa chỉ 1–300 ký tự sau trim.
- Cửa hàng: `ba-to` = "267B Ba Tơ, Phường Bình Đông, TP.HCM"; `dinh-hoa` = "26 Đinh Hòa, Phường Phú Định, TP.HCM".
- `ADMIN_EMAILS`: email đầu = chủ; so sánh email chữ thường đã trim.
- Admin phụ không bao giờ thấy dấu vết lịch sử: `/api/auth/me` trả đúng `{ ok: true }`, `/api/audit` trả 404, lỗi gửi mail không đổi phản hồi.
- Mã đơn thật dạng `P3D-######-XXXX` trong test và ví dụ.
- Chạy `npm test`, `npm run typecheck:worker`, `npm run lint` xanh sau mỗi task.

## Review Focus

1. Admin phụ xin mã khi admin chủ đang có mã chờ → mã của chủ vẫn dùng được (mã theo từng email). Test ở Task 6.
2. Email nhập có hoa/thường, khoảng trắng (`"  Khang369357@Gmail.com "`) → vẫn nhận mã; email không trong danh sách → cùng thông báo chung, không gửi mail. Test ở Task 6.
3. Email bị bỏ khỏi `ADMIN_EMAILS` sau khi đăng nhập → phiên hết hiệu lực ở request kế tiếp. Test ở Task 6.
4. Apps Script lỗi/timeout khi admin phụ đổi trạng thái → thao tác vẫn thành công, phản hồi giống hệt khi không có lịch sử, dòng lịch sử có `notified = 0`. Test ở Task 7.
5. Khách gõ địa chỉ rồi đổi sang "Nhận tại cửa hàng" → địa chỉ không được gửi/lưu; địa chỉ chỉ có khoảng trắng với `staff`/`spx` → lỗi. Test ở Task 3 và Task 4.

---

### Task 1: Phí thời gian 8.000đ/giờ

**Files:**
- Modify: `src/config/pricingConfig.ts` (`pricingRules.timeRatePerHour`)
- Test: `src/config/pricingConfig.test.ts`, `src/utils/pricing.test.ts`

- [ ] **Step 1: Sửa test trước**
  - `pricingConfig.test.ts`: `timeRatePerHour: 8000`.
  - `pricing.test.ts` test phí thời gian: tên "…then 8.000đ per hour…", `fees[2]` ≈ `(31 * 8000) / 60`, `fees.slice(3)` = `[8000, 12000, 16000]`.
  - `pricing.test.ts` dòng 66–68: chú thích `(18.000 + 100 phút × 8.000/60) × 1,05 + 7.000 = 39.900 → 40.000`, `expect(q.total).toBe(40000)`.
  - Tìm mọi test khác phụ thuộc phí thời gian: `npx vitest run src/utils src/components/quote` và sửa số theo kết quả mới (tính lại bằng tay, ghi chú công thức như các test hiện có).
- [ ] **Step 2: Chạy, thấy fail** — `npx vitest run src/config src/utils/pricing.test.ts` → FAIL ở các giá trị 5000.
- [ ] **Step 3: Đổi `timeRatePerHour: 8000`** (giữ chú thích).
- [ ] **Step 4: Chạy lại** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(pricing): phí thời gian in 8.000đ/giờ`

---

### Task 2: Migration 0005 và cột mới trong orderRepo

**Files:**
- Create: `migrations/0005_delivery_and_admin_audit.sql`
- Modify: `worker/shared/orderRepo.ts` (`OrderRow`, `ORDER_COLS`, `insertOrder`, `deleteOrder`)
- Modify: test fixtures dựng `OrderRow` (`worker/admin/api.test.ts`, `worker/admin/stats.test.ts`, `worker/public/internal.test.ts`, `worker/public/track.test.ts`, `worker/shared/orderRepo.test.ts`, `worker/shared/ownerMessage.test.ts`) — thêm 3 trường mới
- Test: `worker/shared/orderRepo.test.ts`

**Interfaces:**
- Produces: `OrderRow` có thêm `deliveryMethod: 'pickup' | 'staff' | 'spx'`, `pickupStore: string | null`, `deliveryAddress: string | null`.
- Produces: `deleteOrder(db, code, extra: D1PreparedStatement[] = []): Promise<D1Result[]>` — chạy `extra` trong cùng `db.batch` (sau các lệnh xoá), trả kết quả batch.
- Produces: bảng `admin_audit` (đúng schema trong spec §9.3, thêm `'color.reorder'` vào chú thích action) và cột `admin_codes.email TEXT`.

- [ ] **Step 1: Test** trong `orderRepo.test.ts`:
  - `'đơn có sẵn trước 0005 thành staff, không địa chỉ'`: `createFakeD1({ upTo: '0004' })`, INSERT đơn kiểu cũ, `applyMigration(db, '0005')`, `getOrder` → `deliveryMethod === 'staff'`, `pickupStore === null`, `deliveryAddress === null`.
  - `'insertOrder lưu và đọc lại cách nhận hàng'`: insert với `deliveryMethod: 'pickup', pickupStore: 'ba-to', deliveryAddress: null` → đọc lại khớp; lặp với `spx` + địa chỉ.
  - `'CHECK chặn delivery_method lạ'`: insert `deliveryMethod: 'grab'` → throw.
  - `'deleteOrder chạy extra trong cùng batch'`: truyền một INSERT vào `admin_audit` → sau khi xoá, đơn mất và dòng audit có.
- [ ] **Step 2: Chạy** `npx vitest run worker/shared/orderRepo.test.ts` → FAIL.
- [ ] **Step 3: Viết migration**

```sql
-- Cách nhận hàng (spec §6.4) và lịch sử thao tác admin (spec §9.3). Chỉ thêm.
ALTER TABLE orders ADD COLUMN delivery_method TEXT NOT NULL DEFAULT 'staff'
  CHECK (delivery_method IN ('pickup','staff','spx'));
ALTER TABLE orders ADD COLUMN pickup_store TEXT;
ALTER TABLE orders ADD COLUMN delivery_address TEXT;

ALTER TABLE admin_codes ADD COLUMN email TEXT;

CREATE TABLE admin_audit ( … như spec §9.3 … );
CREATE INDEX idx_admin_audit_at ON admin_audit (at);
```

- [ ] **Step 4: Cập nhật `orderRepo.ts`**: 3 trường trong `OrderRow`, `ORDER_COLS` (`delivery_method AS deliveryMethod, pickup_store AS pickupStore, delivery_address AS deliveryAddress`), `insertOrder` ghi 3 cột, `deleteOrder` nhận `extra`. Sửa các fixture test cho đủ kiểu (`deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null`).
- [ ] **Step 5: Chạy** `npm test && npm run typecheck:worker` → PASS.
- [ ] **Step 6: Commit** `feat(db): migration 0005 — cách nhận hàng, mã admin theo email, bảng lịch sử`

---

### Task 3: Kiểu dùng chung + form khách + lời nhắn sau khi gửi

**Files:**
- Create: `src/shared/delivery.ts`, `src/shared/delivery.test.ts`
- Modify: `src/config/contactConfig.ts` (thêm `stores`)
- Modify: `src/utils/orderPayload.ts` (`CustomerInfo`, `CustomerErrors`, `validateCustomer`, `OrderMeta.customer`, `buildOrderMeta`)
- Modify: `src/components/quote/OrderForm.tsx`
- Test: `src/utils/orderPayload.test.ts`, `src/components/quote/OrderForm.test.tsx`

**Interfaces:**
- Produces (`src/config/contactConfig.ts`): `stores: { id: 'ba-to' | 'dinh-hoa'; address: string }[]` (đúng hai địa chỉ ở Global Constraints).
- Produces (`src/shared/delivery.ts`):
  - `type DeliveryMethod = 'pickup' | 'staff' | 'spx'`, `type StoreId = 'ba-to' | 'dinh-hoa'`
  - `DELIVERY_METHODS: readonly DeliveryMethod[]`
  - `DELIVERY_LABEL: Record<DeliveryMethod, string>` = `{ pickup: 'Nhận tại cửa hàng', staff: 'Nhân viên giao hàng', spx: 'Đặt đơn SPX' }`
  - `ADDRESS_MAX = 300`
  - `isStoreId(v: unknown): v is StoreId`
  - `describeDelivery(o: { deliveryMethod: string; pickupStore: string | null; deliveryAddress: string | null }): string` → `pickup`: `"Nhận tại cửa hàng · {địa chỉ cửa hàng}"`; `staff`/`spx`: `"{nhãn} · {địa chỉ}"`, địa chỉ rỗng → `"{nhãn} · Chưa có địa chỉ"`. Địa chỉ gộp về một dòng (thay `\s+` bằng một khoảng trắng).
- Produces (`orderPayload.ts`): `CustomerInfo` thêm `delivery: '' | DeliveryMethod`, `pickupStore: '' | StoreId`, `address: string`; `CustomerErrors` thêm khoá `delivery | pickupStore | address`; `OrderMeta.customer` thêm `delivery: DeliveryMethod; pickupStore: StoreId | null; address: string | null`.

- [ ] **Step 1: Test `delivery.test.ts`** — `describeDelivery` cho 3 cách, địa chỉ nhiều dòng thành một dòng, `staff` không địa chỉ → `'Nhân viên giao hàng · Chưa có địa chỉ'`.
- [ ] **Step 2: Test `orderPayload.test.ts`**
  - `validateCustomer`: `delivery: ''` → `delivery: 'Vui lòng chọn cách nhận hàng'`; `pickup` + `pickupStore: ''` → `pickupStore: 'Vui lòng chọn cửa hàng'`; `staff`/`spx` + `address: '   '` → `address: 'Vui lòng nhập địa chỉ giao hàng'`; `pickup` + địa chỉ rỗng → không lỗi.
  - `buildOrderMeta`: `pickup` + `address: 'abc'` → `customer.address === null`, `pickupStore === 'ba-to'`; `spx` + `pickupStore: 'ba-to'`, `address: '  12 Lê Lợi  '` → `pickupStore === null`, `address === '12 Lê Lợi'`.
- [ ] **Step 3: Test `OrderForm.test.tsx`** (theo kiểu test hiện có trong file):
  - Gửi mà chưa chọn cách → thấy "Vui lòng chọn cách nhận hàng", `submit` không được gọi.
  - Ô "Địa chỉ mới" chỉ có khi chọn "Nhân viên giao hàng" hoặc "Đặt đơn SPX"; hai radio cửa hàng chỉ có khi chọn "Nhận tại cửa hàng".
  - Gõ địa chỉ, chọn SPX, đổi sang cửa hàng rồi lại SPX → ô vẫn giữ chữ; gửi với cửa hàng → meta gửi đi có `address: null`.
  - Màn hình "Đã gửi": có email → chứa "Hãy chú ý email" và email đó và "(kèm phí ship nếu có)"; không email → chứa "qua Zalo, bạn để ý tin nhắn nhé"; chọn cửa hàng → không có "phí ship".
- [ ] **Step 4: Chạy** `npx vitest run src/shared src/utils/orderPayload.test.ts src/components/quote/OrderForm.test.tsx` → FAIL.
- [ ] **Step 5: Cài đặt**
  - `delivery.ts`, `contactConfig.stores`, các thay đổi ở `orderPayload.ts` theo Interfaces.
  - `OrderForm`: `fieldset` + `legend` "Cách nhận hàng" đặt sau ô Email, trước Ghi chú; radio lồng cửa hàng; `textarea` `id="of-address"` nhãn "Địa chỉ mới", 2 dòng, `maxLength={300}`, `autoComplete="street-address"`; dòng nhỏ "Phí ship mình báo riêng qua Zalo." dưới nhóm (ẩn khi chọn cửa hàng). Nhãn staff: "Nhân viên giao hàng" + gợi ý "dưới 10 km tính từ 1 trong 2 cửa hàng". Lỗi dùng `errorProps` sẵn có. Không chọn sẵn gì.
  - Lời nhắn "Đã gửi" ngay dưới dòng "Chụp màn hình hoặc lưu mã này…", văn bản đúng spec §8.
- [ ] **Step 6: Chạy** `npm test` → PASS.
- [ ] **Step 7: Commit** `feat(order-form): chọn cách nhận hàng, địa chỉ giao, nhắc chờ báo giá`

---

### Task 4: Worker nhận đơn lưu cách nhận hàng + tin nhắn cho chủ

**Files:**
- Modify: `worker/public/orders.ts` (`validate`, đoạn dựng `customer`, `fingerprint`, `row`)
- Modify: `worker/shared/ownerMessage.ts`
- Test: `worker/public/orders.test.ts`, `worker/shared/ownerMessage.test.ts`

**Interfaces:**
- Consumes: `DELIVERY_METHODS`, `isStoreId`, `ADDRESS_MAX`, `describeDelivery` từ `src/shared/delivery.ts`; `OrderRow` mới từ Task 2.

- [ ] **Step 1: Test `orders.test.ts`**
  - Meta thiếu `customer.delivery` → 400 với đúng chuỗi `STALE_TAB`.
  - `delivery: 'grab'` → 400 `'Dữ liệu đơn không hợp lệ'`.
  - `pickup` + `pickupStore: 'x'` → 400 `'Vui lòng chọn cửa hàng'`.
  - `staff` + `address: '  '` hoặc dài 301 → 400 `'Vui lòng nhập địa chỉ giao hàng'` (dài quá: `'Địa chỉ tối đa 300 ký tự'`).
  - `pickup` + `address: 'abc'` → lưu `deliveryAddress: null`, `pickupStore: 'ba-to'`.
  - `spx` + `pickupStore: 'ba-to'` → lưu `pickupStore: null`.
  - Gửi lại cùng mã, chỉ khác `delivery` → lỗi "đã được gửi với nội dung khác".
- [ ] **Step 2: Test `ownerMessage.test.ts`** — có dòng `'Nhận hàng: ' + describeDelivery(o)`; địa chỉ có `\n` không tách dòng (không giả được dòng hệ thống).
- [ ] **Step 3: Chạy** → FAIL.
- [ ] **Step 4: Cài đặt**: kiểm tra trong `validate` (thiếu trường → `STALE_TAB`); chuẩn hoá trong đoạn dựng `customer`; thêm `delivery, pickupStore, address` vào `fingerprint` (qua object `customer`); điền 3 trường của `row`. `ownerMessage`: dòng "Nhận hàng" ngay sau dòng "Khách:".
- [ ] **Step 5: Chạy** `npm test && npm run typecheck:worker` → PASS.
- [ ] **Step 6: Commit** `feat(worker): lưu cách nhận hàng và địa chỉ, báo trong tin nhắn đơn mới`

---

### Task 5: Admin hiển thị cách nhận hàng

**Files:**
- Modify: `src/admin/adminApi.ts` (`OrderRow` thêm 3 trường như Task 2)
- Modify: `src/admin/detail/OrderFacts.tsx`, `src/admin/detail/PrintSheet.tsx`
- Test: `src/admin/OrderDetail.test.tsx`, `src/admin/detail/PrintSheet.test.tsx`

**Interfaces:**
- Consumes: `describeDelivery` từ `src/shared/delivery.ts`.

- [ ] **Step 1: Test** — OrderDetail của đơn `staff` không địa chỉ hiện "Nhận hàng" và "Nhân viên giao hàng · Chưa có địa chỉ"; đơn `pickup`/`dinh-hoa` hiện địa chỉ Đinh Hòa; PrintSheet hiện cùng chuỗi.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** — trong khối "Khách hàng" của `OrderFacts`, thêm `r('Nhận hàng', describeDelivery(o))` sau dòng Email/SĐT; `PrintSheet` thêm dòng tương ứng.
- [ ] **Step 4: Chạy** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(admin): hiện cách nhận hàng trong chi tiết đơn và phiếu in`

---

### Task 6: Đăng nhập nhiều admin

**Files:**
- Modify: `worker/admin/auth.ts`, `worker/admin/index.ts`
- Modify: `src/admin/adminApi.ts` (`requestCode`, `verifyCode`, `checkSession`), `src/admin/LoginPage.tsx`, `src/admin/AdminApp.tsx`
- Modify: `wrangler.admin.jsonc` (bỏ `ADMIN_EMAILS` khỏi `vars`, ghi chú là secret), `docs/setup-cloudflare.md`
- Test: `worker/admin/auth.test.ts`, `worker/admin/api.test.ts`, `src/admin/LoginPage.test.tsx`, `src/admin/AdminApp.test.tsx`

**Interfaces:**
- Produces (`auth.ts`):
  - `adminEmails(env: Env): string[]` — tách `,`, trim, chữ thường, bỏ rỗng, giữ thứ tự.
  - `ownerEmail(env: Env): string` — phần tử đầu hoặc `''` (thay `firstAdmin`).
  - `makeSessionCookie(secret, email, now?)` — giá trị cookie `{base64url(email)}.{exp}.{sig}`, `sig = hmacHex(secret, \`session|${email}|${exp}\`)`.
  - `verifySession(secret: string, allowed: string[], cookieHeader: string | null, now?): Promise<string | null>` — trả email nếu chữ ký đúng, chưa hết hạn, và email ∈ `allowed`; cookie định dạng cũ → `null`.
- Produces (`index.ts`): `handleOrders(req, env, url, actor)`, `handleColors(req, env, url, actor)` nhận thêm `actor: string` (Task 7 dùng). `/api/auth/me` → `{ ok: true }` hoặc `{ ok: true, owner: true }`.
- Produces (`adminApi.ts`): `requestCode(email: string): Promise<string>`, `verifyCode(email: string, code: string): Promise<void>`, `checkSession(): Promise<{ owner: boolean } | null>`.
- Produces (`AdminApp`): biến `owner: boolean` truyền cho `Shell` (Task 8 dùng).

- [ ] **Step 1: Test `auth.test.ts`** (sửa các test cũ theo chữ ký mới, thêm):
  - `request-code` với `email: '  B@Y.com '` → mail gửi tới `'b@y.com'`; với email lạ → `{ ok: true, message: 'Đã gửi mã nếu email hợp lệ' }`, không gọi fetch, vẫn tốn lượt rate limit IP.
  - Hai email xin mã lần lượt → mã của email thứ nhất vẫn verify được (Review Focus 1).
  - `verify` với email A nhưng mã của B → 401.
  - Verify thành công → cookie mà `verifySession(secret, ['a@x.com','b@y.com'], …)` trả `'b@y.com'`.
  - `verifySession` trả `null` khi email không còn trong `allowed` (Review Focus 3), khi sửa phần email trong cookie, khi cookie định dạng cũ `{exp}.{sig}`.
- [ ] **Step 2: Test `api.test.ts`** — `/api/auth/me` với cookie chủ → `{ ok: true, owner: true }`; với cookie admin phụ → body đúng bằng `{ ok: true }` (so sánh `toEqual`, không có khoá `owner`).
- [ ] **Step 3: Test UI** — `LoginPage`: có ô email (giá trị khởi tạo từ `localStorage['admin-email']`), gửi gọi `requestCode('a@x.com')`, rồi `verifyCode('a@x.com', '123456')`; email sai định dạng → không gọi API. `AdminApp.test.tsx`: cập nhật mock `checkSession` sang kiểu mới.
- [ ] **Step 4: Chạy** → FAIL.
- [ ] **Step 5: Cài đặt** — `admin_codes` ghi/đọc/xoá theo `email` (mã mới chỉ `DELETE … WHERE email = ?`); kiểm tra email thuộc danh sách **sau** các bước rate limit; `index.ts` dùng `adminEmails`/`ownerEmail`, cổng 401 khi danh sách rỗng, lấy `actor` từ `verifySession`. `wrangler.admin.jsonc`: xoá `ADMIN_EMAILS` khỏi `vars`, thêm chú thích "secret: `wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc`, email chủ đứng đầu". Cập nhật `docs/setup-cloudflare.md` cùng nội dung.
- [ ] **Step 6: Chạy** `npm test && npm run typecheck:worker && npm run lint` → PASS.
- [ ] **Step 7: Commit** `feat(admin-auth): đăng nhập theo email trong ADMIN_EMAILS, phiên mang email`

---

### Task 7: Ghi lịch sử + email cho chủ

**Files:**
- Create: `worker/admin/audit.ts`, `worker/admin/audit.test.ts`, `src/shared/audit.ts` (dùng chung với UI, như `src/shared/orderStatus.ts`)
- Modify: `worker/admin/orders.ts` (`handleStatus`, xoá đơn), `worker/admin/colors.ts` (tạo, sửa, route mới `POST /api/colors/swap`), `worker/shared/orderRepo.ts` (`swapColorSort`)
- Modify: `src/admin/adminApi.ts` (`swapColors`), `src/admin/ColorsPage.tsx` (`move` dùng `swapColors`)
- Test: `worker/admin/api.test.ts`, `src/admin/ColorsPage.test.tsx`

**Interfaces:**
- Consumes: `actor` (Task 6), `ownerEmail`, `deleteOrder(db, code, extra)` (Task 2).
- Produces (`src/shared/audit.ts`): `AuditAction`, `AuditEntry`, `describeAudit` (dưới đây). Produces (`worker/admin/audit.ts`): các hàm còn lại.
  - `type AuditAction = 'order.status' | 'order.delete' | 'color.create' | 'color.update' | 'color.reorder'`
  - `interface AuditEntry { actor: string; action: AuditAction; target: string; detail: Record<string, unknown> }`
  - `auditInsert(db: D1Database, e: AuditEntry, at: string): D1PreparedStatement` — `INSERT … RETURNING id`, `notified` = NULL.
  - `recordAudit(env: Env, e: AuditEntry, origin: string, now?: Date): Promise<void>` — chạy `auditInsert`, rồi gọi `notifyOwner`.
  - `notifyOwner(env: Env, id: number, e: AuditEntry, at: string, origin: string): Promise<void>` — nếu `e.actor === ownerEmail(env)` thì thôi; ngược lại `callAppsScript('notifyStatus', { to: ownerEmail(env), subject, text })` trong `try/catch`, rồi `UPDATE admin_audit SET notified = ?` (1/0). Không bao giờ throw.
  - `describeAudit(e: AuditEntry): string` — câu tiếng Việt ngắn, ví dụ `'đổi đơn P3D-301126-AB12 sang Đang in'` (dùng `STATUS_LABEL`), `'xoá đơn …'`, `'thêm màu Xanh'`, `'sửa màu Đỏ'`, `'đổi thứ tự màu Đỏ và Nâu'`. Trang lịch sử (Task 8) dùng lại hàm này.
  - Email: tiêu đề `[In 3D Trung] {actor} đã {describeAudit}`; thân gồm thời điểm giờ VN, người làm, thao tác, chi tiết trước/sau (mỗi khoá một dòng), link `{origin}/#/orders/{code}` với thao tác đơn chưa xoá.
- Produces (`orderRepo.ts`): `swapColorSort(db, a: number, b: number): Promise<{ a: AdminColor; b: AdminColor } | null>` — một `db.batch`, null nếu thiếu màu.
- Produces (`adminApi.ts`): `swapColors(a: number, b: number): Promise<{ a: AdminColor; b: AdminColor }>`.

Detail theo spec §9.3. `order.status` ghi **sau** khi gửi mail cho khách (để biết `customerEmailed`), trước mail cho chủ. `order.delete` dùng `deleteOrder(db, code, [auditInsert(...)])`, rồi `notifyOwner` với id từ kết quả batch. Thao tác lỗi (400/404) không ghi.

- [ ] **Step 1: Test `audit.test.ts`** — `recordAudit` với actor chủ: có dòng, `notified` NULL, không fetch; actor phụ: fetch tới Apps Script với `to` = email chủ và tiêu đề chứa actor, `notified = 1`; fetch throw → không throw, `notified = 0`; `describeAudit` cho cả 5 action.
- [ ] **Step 2: Test `api.test.ts`** (cookie admin phụ):
  - Đổi trạng thái → 1 dòng `order.status` với `from/to/note/customerEmailed`; body phản hồi giống hệt khi gọi bằng cookie chủ (trừ dữ liệu event).
  - Apps Script lỗi cho mail chủ → vẫn 200 (Review Focus 4).
  - Xoá đơn → đơn mất, có dòng `order.delete` với ảnh chụp `{ code, customerName, customerPhone, status, total, createdAt }`.
  - Tạo/sửa màu → `color.create`/`color.update` (sửa có `before`/`after`).
  - `POST /api/colors/swap { a, b }` → hai màu đổi `sort`, đúng 1 dòng `color.reorder`, đúng 1 email.
  - Trạng thái sai / đơn không tồn tại → không có dòng lịch sử.
- [ ] **Step 3: Test `ColorsPage.test.tsx`** — bấm lên/xuống gọi `swapColors` một lần, không gọi `patchColor`.
- [ ] **Step 4: Chạy** → FAIL.
- [ ] **Step 5: Cài đặt** theo Interfaces; `origin` lấy từ `url.origin`.
- [ ] **Step 6: Chạy** `npm test && npm run typecheck:worker && npm run lint` → PASS.
- [ ] **Step 7: Commit** `feat(admin): ghi lịch sử mọi thay đổi, email cho chủ khi admin phụ sửa`

---

### Task 8: Trang lịch sử chỉ cho chủ

**Files:**
- Modify: `worker/admin/audit.ts` (`handleAudit`), `worker/admin/index.ts`
- Create: `src/admin/HistoryPage.tsx`, `src/admin/HistoryPage.test.tsx`
- Modify: `src/admin/adminApi.ts` (`listAudit`), `src/admin/AdminApp.tsx`, `src/admin/Shell.tsx`, `src/admin/ui/icons.tsx` (một icon mới)
- Test: `worker/admin/api.test.ts`, `src/admin/AdminApp.test.tsx`

**Interfaces:**
- Consumes: `describeAudit`, `AuditAction` từ `src/shared/audit.ts` (Task 7).
- Produces: `handleAudit(req, env, url, actor): Promise<Response | null>` — `GET /api/audit?page=N`; actor không phải chủ → `json({ ok: false }, 404)` (giống hệt 404 cuối `index.ts`); chủ → `{ ok: true, entries, page, pageSize: 50, total }`, mới nhất trước. `entries[i]`: `{ id, at, actor, action, target, detail, notified }` (`detail` đã parse JSON).
- Produces (`adminApi.ts`): `listAudit(page: number): Promise<{ entries: AuditRow[]; page: number; pageSize: number; total: number }>`.
- Produces (`Shell`): prop `owner: boolean`; mục `{ id: 'history', href: '#/history', label: 'Lịch sử' }` chỉ khi `owner`. `Section` thêm `'history'`.

- [ ] **Step 1: Test worker** — `/api/audit` với cookie phụ → 404 và body bằng body của `/api/khong-co`; với cookie chủ → danh sách đúng thứ tự, phân trang 50.
- [ ] **Step 2: Test UI**
  - `AdminApp`: `checkSession` → `{ owner: false }` thì không có link "Lịch sử", hash `#/history` hiện Tổng quan; `{ owner: true }` thì có link và hiện `HistoryPage`.
  - `HistoryPage`: hiện thời gian (giờ VN), người, câu `describeAudit`; mã đơn là link `#/orders/{code}` trừ `order.delete`; dòng `notified === 0` có chữ "chưa gửi mail"; nút trang sau/trước.
- [ ] **Step 3: Chạy** → FAIL.
- [ ] **Step 4: Cài đặt** — `HistoryPage` dùng `PageHeader` và kiểu bảng như `OrdersList`; route `/history` chỉ khi `owner`.
- [ ] **Step 5: Chạy** `npm test && npm run typecheck:worker && npm run lint && npm run build` → PASS.
- [ ] **Step 6: Commit** `feat(admin): trang lịch sử thay đổi chỉ chủ xem được`

---

### Task 9: Kiểm tra toàn bộ và hướng dẫn triển khai

**Files:**
- Modify: `README.md` hoặc `docs/setup-cloudflare.md` (mục "Triển khai đợt này" theo spec §12)

- [ ] **Step 1:** `npm test && npm run typecheck:worker && npm run lint && npm run build` → tất cả PASS.
- [ ] **Step 2:** Chạy dev server (`.claude/launch.json`), mở form đặt đơn, chọn từng cách nhận hàng, kiểm tra lỗi và ô địa chỉ hiện/ẩn; chụp màn hình màn "Đã gửi" (bản preview không có Apps Script).
- [ ] **Step 3:** Ghi các bước triển khai: chạy migration remote, `wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc` (email chủ trước), deploy site + admin cùng lúc, chủ đăng nhập lại.
- [ ] **Step 4: Commit** `docs: hướng dẫn triển khai cách nhận hàng và admin thứ hai`
