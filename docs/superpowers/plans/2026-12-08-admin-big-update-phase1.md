# Big Update Admin — Giai đoạn 1: 7 trạng thái, mốc in, đánh dấu đã thu tiền

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở rộng quy trình đơn lên 7 bước (thêm `confirmed`, `printed`), ghi `print_started_at` khi vào `printing`, tách "đã thu tiền" (`paid_at`) khỏi trạng thái, và gom toàn bộ thay đổi lược đồ của cả big update vào migration `0007`.

**Architecture:** Migration 0007 dựng lại `orders` và `order_events` (chỉ để mở rộng `CHECK`) và thêm `filament_spools`. Quy tắc mốc thời gian nằm trọn trong một câu `UPDATE ... SET ... = CASE` trong `changeStatus` (`worker/shared/orderRepo.ts`), nên không có race giữa đọc và ghi. Worker admin thêm kiểm tra giờ in, `markPaid` và route `PATCH /payment`. UI admin thêm ô giờ in và ô tick "Đã thu tiền" vào `StatusForm`, thêm khối "Thanh toán" ở chi tiết đơn, và thêm nhóm "Hoàn tất nhưng chưa thu tiền" ở Tổng quan.

**Tech Stack:** TypeScript, React 19 + Tailwind (admin SPA), Cloudflare Workers + D1 (SQLite), Vitest (fake D1 trên `node:sqlite` ở `worker/test/fakeD1.ts`, Testing Library cho UI).

**Spec:** `docs/superpowers/specs/2026-12-08-admin-big-update-design.md` (§3 giai đoạn 1, §4.1, §5, §6, §7 các dòng `/status` và `/payment`).

## Global Constraints

- Mã `paid` giữ nguyên nghĩa **"Đang thanh toán"**. `confirmed` = "Đã thanh toán", `printed` = "Đã in 3D". Thêm ghi chú lý do lịch sử trong `orderStatus.ts`.
- Thứ tự `STATUSES`: `received, paid, confirmed, printing, printed, shipping, done, cancelled`. `PROGRESS` gồm 7 mã đầu.
- Mốc thời gian lưu ISO UTC (`new Date().toISOString()`).
- Giới hạn giờ in: `0 < hours ≤ 10_000` (dùng lại `QUOTE_HOURS_MAX`), thông báo lỗi `Thời gian in phải lớn hơn 0 và không quá 10.000 giờ`.
- Không đổi `paymentEmail`: vẫn gửi khi `to = 'paid'`.
- Migration không xoá, không đổi tên cột nào, liệt kê tên cột tường minh (không dùng `SELECT *`).
- Mọi thao tác mới của admin ghi `admin_audit` (`order.payment`).
- Chuỗi hiển thị dùng tiếng Việt có dấu, theo giọng văn sẵn có của admin.
- Lệnh kiểm tra: `npm test`, `npm run typecheck:worker`, `npm run lint`, `npm run build`.

## Review Focus

1. **Lưu lại `printing → printing` để thêm ghi chú:** `print_started_at` phải giữ nguyên, và không bắt nhập lại giờ in nếu đơn đã có `final_hours > 0`. Test ở Task 3.
2. **Lùi `confirmed → paid` (khách chưa trả, bấm nhầm):** `paid_at` về `NULL`; đơn huỷ cũng xoá `paid_at` và `print_started_at`. Test ở Task 3.
3. **Đánh dấu đã thu tiền hai lần liên tiếp:** lần hai không đổi `paid_at` (dùng `COALESCE`). Bỏ đánh dấu một đơn chưa thu vẫn `200` và giữ `NULL`. Test ở Task 4.
4. **Chạy lại `scripts/backfill-0007.sql` sau deploy:** không ghi đè `print_started_at` đã có, chỉ điền dòng `NULL`. Test ở Task 1.
5. **Đơn cũ trạng thái `paid` không có event `paid` nào** (dữ liệu tạo tay hoặc lỗi): `paid_at` lấy `status_updated_at`, không để `NULL`, vì đơn đã chuyển sang `confirmed`. Test ở Task 1.

---

## File Structure

| File | Trách nhiệm | Task |
|---|---|---|
| `migrations/0007_big_update.sql` (mới) | Dựng lại `orders` / `order_events`, thêm cột, backfill, bảng `filament_spools` | 1 |
| `scripts/backfill-0007.sql` (mới) | Backfill `print_started_at` chạy lại được sau deploy | 1 |
| `worker/shared/migration0007.test.ts` (mới) | Test migration + script backfill | 1 |
| `docs/setup-cloudflare.md` | Thêm mục phát hành 0007 (thứ tự §5 của spec) | 1 |
| `src/shared/orderStatus.ts` | 8 mã, nhãn, `PROGRESS` | 2 |
| `src/shared/audit.ts` | Action `order.payment` + câu mô tả | 2 |
| `src/admin/ui/Badges.tsx` | Màu cho 8 trạng thái | 2 |
| `src/admin/overview/Pipeline.tsx` | 7 khối, cuộn ngang | 2 |
| `worker/shared/orderRepo.ts` | `OrderRow` thêm cột; `changeStatus` áp quy tắc mốc; `setOrderPaid`; `getStats` thêm `unpaidDone` | 3, 5 |
| `worker/admin/orders.ts` | Kiểm tra `hours` / `markPaid`, bắt buộc giờ in, route `PATCH /payment` | 4 |
| `src/admin/adminApi.ts` | Kiểu mới, `setStatus` thêm `hours` / `markPaid`, `setPayment`, `Stats.unpaidDone` | 6 |
| `src/admin/detail/StatusForm.tsx` | Ô giờ in khi chọn `printing`, ô tick "Đã thu tiền" khi chọn `shipping` / `done` | 6 |
| `src/admin/detail/PaymentBlock.tsx` (mới) | Khối "Thanh toán" ở chi tiết đơn | 6 |
| `src/admin/OrderDetail.tsx` | Gắn `PaymentBlock`, gộp phản hồi `order` từ server | 6 |
| `src/admin/overview/Attention.tsx`, `src/admin/Overview.tsx` | Nhóm "Hoàn tất nhưng chưa thu tiền" | 5 |

Ngoài phạm vi giai đoạn 1: nhãn "Chưa thu" trên thẻ Kanban (giai đoạn 2), cột `due_date` chỉ được tạo trong migration chứ chưa có UI (giai đoạn 3), bảng `filament_spools` chỉ được tạo chứ chưa có API (giai đoạn 4).

---

### Task 1: Migration 0007, script backfill, tài liệu phát hành

**Files:**
- Create: `migrations/0007_big_update.sql`
- Create: `scripts/backfill-0007.sql`
- Create: `worker/shared/migration0007.test.ts`
- Modify: `docs/setup-cloudflare.md` (thêm mục phát hành 0007 cạnh mục 0005, khoảng dòng 230–270)

**Interfaces:**
- Produces: các cột `orders.due_date`, `orders.print_started_at`, `orders.paid_at` (TEXT, NULL được); `CHECK` của `orders.status` và `order_events.status` nhận đủ 8 mã; các index `idx_orders_due_date`, `idx_orders_print_started_at`, `idx_orders_paid_at`; bảng `filament_spools` đúng DDL ở spec §6.3.

- [ ] **Step 1: Viết test thất bại** trong `worker/shared/migration0007.test.ts`, dùng `createFakeD1({ upTo: '0006' })`, chèn dữ liệu bằng SQL thô (`INSERT INTO orders (...)` gồm cả `delivery_method='spx'`, `pickup_store`, `delivery_address`, `final_total=150000`, `final_grams=42.5`, `final_hours=4.5`, `final_material_color='PLA Đen'`), rồi `applyMigration(db, '0007')`. Các test:

```ts
it('giữ nguyên số dòng và mọi cột cũ của orders / order_events', ...)
// đếm trước/sau bằng nhau; đọc lại 1 đơn: mọi cột 0001/0005/0006 bằng giá trị đã chèn; order_events giữ nguyên id, note, email_sent

it('đơn paid → confirmed, paid_at = event paid sớm nhất', ...)
// events paid lúc '2026-12-01T03:00:00.000Z' và '2026-12-02T03:00:00.000Z' → status 'confirmed', paid_at '2026-12-01T03:00:00.000Z', print_started_at null

it('đơn paid không có event paid → paid_at = status_updated_at', ...)

it('đơn printing/shipping/done: print_started_at = event printing muộn nhất; paid_at = event paid sớm nhất, không có thì event printing/shipping/done sớm nhất', ...)
// done có printing lúc T1 và T3 (in lại) → print_started_at = T3; không có event paid → paid_at = T1

it('đơn done không có event printing → print_started_at null, paid_at = status_updated_at', ...)

it('đơn received / cancelled: cả hai mốc null, status giữ nguyên', ...)

it('CHECK mới nhận confirmed / printed, vẫn chặn mã lạ', ...)
// UPDATE status='printed' ok; UPDATE status='xyz' ném lỗi; INSERT order_events status 'confirmed' ok

it('order_events mới tiếp tục id sau id lớn nhất cũ', ...)

it('có filament_spools và các index mới', ...)
// SELECT name FROM sqlite_master WHERE type='index' chứa đủ 3 index orders mới + idx_orders_created_at, idx_orders_customer_phone, idx_order_events_order_code, idx_filament_spools_purchased_at

it('scripts/backfill-0007.sql chạy lại được: chỉ điền print_started_at còn NULL', ...)
// sau migrate: đặt 1 đơn printing có print_started_at = NULL (giả lập code cũ), 1 đơn có sẵn giá trị X;
// chạy file script 2 lần (đọc file, db.prepare(sql).run() từng câu, hoặc qua một helper exec) → đơn NULL được điền event printing muộn nhất, đơn X giữ X
```

Ghi chú: `applyMigration` chỉ chạy được file trong `migrations/`. Để chạy script, thêm export `execSql(d1: D1Database, sql: string): void` vào `worker/test/fakeD1.ts`, dùng chung `migrators` WeakMap (lưu thêm hàm `db.exec`).

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run worker/shared/migration0007.test.ts`
Expected: FAIL (không tìm thấy migration `0007`).

- [ ] **Step 3: Viết `migrations/0007_big_update.sql`**

Đầu file ghi chú: đây là ngoại lệ có chủ đích với quy ước "chỉ thêm" ở 0001; không xoá hay đổi tên cột nào, chỉ dựng lại bảng để mở rộng `CHECK`; đơn `paid` cũ chuyển sang `confirmed` theo quyết định của chủ (trước 07/12/2026 nhãn của `paid` là "Đã thanh toán").

Thứ tự: `CREATE TABLE orders_new` (đủ cột theo đúng định nghĩa 0001 + 0005 + 0006, `CHECK` 8 mã, thêm 3 cột mới) → `INSERT INTO orders_new (...) SELECT ... FROM orders` (status: `CASE status WHEN 'paid' THEN 'confirmed' ELSE status END`) → các `UPDATE orders_new` backfill → `DROP TABLE orders` → `ALTER TABLE orders_new RENAME TO orders` → tạo index. Làm tương tự với `order_events` (giữ nguyên `status` của event, không đổi `paid` trong lịch sử). Cuối cùng là `filament_spools`.

Các câu backfill (chạy trên `orders_new`, khi `order_events` cũ vẫn còn):

```sql
UPDATE orders_new SET print_started_at = (
  SELECT MAX(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status = 'printing')
WHERE status IN ('printing','shipping','done') AND print_started_at IS NULL;

UPDATE orders_new SET paid_at = COALESCE(
  (SELECT MIN(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status = 'paid'),
  (SELECT MIN(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status IN ('printing','shipping','done')),
  status_updated_at)
WHERE status IN ('confirmed','printing','shipping','done') AND paid_at IS NULL;
```

- [ ] **Step 4: Viết `scripts/backfill-0007.sql`**

Chỉ gồm câu backfill `print_started_at` ở trên, áp lên bảng `orders` (đổi tên bảng) và chỉ cho `status IN ('printing','printed','shipping','done')`. Đầu file ghi cách chạy: `npx wrangler d1 execute DB --remote --file scripts/backfill-0007.sql`.

- [ ] **Step 5: Chạy test, xác nhận đạt; chạy toàn bộ test để chắc các test migration cũ không vỡ**

Run: `npx vitest run worker/shared/migration0007.test.ts` rồi `npm test`
Expected: PASS. Một số test cũ có thể vỡ vì chúng dùng `'paid'` theo nghĩa cũ (ví dụ `stats.test.ts:108`). Các test này vẫn đúng với mã `paid` = "Đang thanh toán", nên nếu vỡ là do migration làm sai. Không sửa test cũ để cho qua.

- [ ] **Step 6: Thêm mục phát hành 0007 vào `docs/setup-cloudflare.md`**

Chép đúng các bước ở spec §5: backup → chạy preview → chạy migration remote bằng tay *trước khi merge* → merge → kiểm tra admin đã deploy (nếu chưa thì `npm run deploy:admin`) → chạy `scripts/backfill-0007.sql` → kiểm tra nhanh, rồi lùi về "Đang thanh toán" các đơn chuyển từ 07/12 mà khách chưa trả.

- [ ] **Step 7: Commit**

```bash
git add migrations/0007_big_update.sql scripts/backfill-0007.sql worker/shared/migration0007.test.ts worker/test/fakeD1.ts docs/setup-cloudflare.md
git commit -m "feat(db): migration 0007 mở rộng trạng thái, thêm print_started_at, paid_at, due_date, filament_spools"
```

---

### Task 2: Trạng thái dùng chung, audit, màu badge, Pipeline 7 khối

**Files:**
- Modify: `src/shared/orderStatus.ts`
- Modify: `src/shared/audit.ts`
- Modify: `src/admin/ui/Badges.tsx`
- Modify: `src/admin/overview/Pipeline.tsx`
- Test: `src/pages/TrackPage.test.tsx`, `src/admin/Overview.test.tsx`, test sẵn có của `audit.ts` (`worker/admin/audit.test.ts`)

**Interfaces:**
- Produces: `STATUSES` (8 mã như Global Constraints), `OrderStatus`, `STATUS_LABEL` (`confirmed: 'Đã thanh toán'`, `printed: 'Đã in 3D'`), `PROGRESS` (7 mã); `AuditAction` thêm `'order.payment'`, detail `{ paid: boolean; before: string | null; after: string | null }`.

- [ ] **Step 1: Viết test thất bại**

```ts
// TrackPage.test.tsx
it('hiển thị đủ 7 bước theo thứ tự, đơn printed: 4 bước đầu xong, bước 5 hiện tại', ...)
// nhãn theo thứ tự: Đã nhận đơn, Đang thanh toán, Đã thanh toán, Đang in 3D, Đã in 3D, Đang giao hàng, Hoàn tất

// audit.test.ts
it("describeAudit order.payment", () => {
  expect(describeAudit({ actor: 'a', action: 'order.payment', target: 'P3D-1', detail: { paid: true } })).toBe('đánh dấu đã thu tiền đơn P3D-1')
  expect(describeAudit({ actor: 'a', action: 'order.payment', target: 'P3D-1', detail: { paid: false } })).toBe('bỏ đánh dấu đã thu tiền đơn P3D-1')
})

// Overview.test.tsx
it('Pipeline có 7 bước, link lọc theo status, có confirmed và printed', ...)
// getAllByRole('link', { name: /: \d+ đơn$/ }) có 7 phần tử; có 'Đã thanh toán: 0 đơn' và 'Đã in 3D: 0 đơn'
```

Cập nhật fixture `byStatus` trong `Overview.test.tsx` cho đủ 8 khoá.

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run src/pages/TrackPage.test.tsx src/admin/Overview.test.tsx worker/admin/audit.test.ts`
Expected: FAIL.

- [ ] **Step 3: Sửa `orderStatus.ts`, `audit.ts`, `Badges.tsx`, `Pipeline.tsx`**

- `Badges.tsx` `PILL` / `DOT` theo tông màu ở spec §4.1: `received` fog/slate; `paid` caution (`bg-caution-tint text-caution` / `bg-caution`); `confirmed` sky (`bg-sky-100 text-sky-700` / `bg-sky-500`); `printing` violet; `printed` teal; `shipping` solder; `done` và `cancelled` giữ nguyên. Nếu admin dùng token màu riêng thay cho palette Tailwind, thêm token vào `admin.css` theo cách đặt tên `*-tint` sẵn có.
- `Pipeline.tsx`: danh sách `<ol>` cuộn ngang được (`overflow-x-auto snap-x`) để vừa 7 khối `min-w-[168px]`.

- [ ] **Step 4: Chạy test, xác nhận đạt; chạy typecheck**

Run: `npx vitest run src/pages/TrackPage.test.tsx src/admin/Overview.test.tsx worker/admin/audit.test.ts` rồi `npm run typecheck:worker && npx tsc -b`
Expected: PASS, không lỗi kiểu. Các `Record<OrderStatus, …>` thiếu khoá sẽ báo lỗi kiểu, nên sửa đủ.

- [ ] **Step 5: Commit**

```bash
git add src/shared src/admin/ui/Badges.tsx src/admin/overview/Pipeline.tsx src/pages/TrackPage.test.tsx src/admin/Overview.test.tsx worker/admin/audit.test.ts
git commit -m "feat(status): quy trình 7 bước (Đã thanh toán, Đã in 3D) cho admin và trang tra cứu"
```

---

### Task 3: `changeStatus` áp quy tắc mốc thời gian; `setOrderPaid`

**Files:**
- Modify: `worker/shared/orderRepo.ts` (`OrderRow`, `ORDER_COLS`, `changeStatus` khoảng dòng 330–354, thêm `setOrderPaid`)
- Test: `worker/shared/orderRepo.test.ts`

**Interfaces:**
- Consumes: các cột từ Task 1.
- Produces:
  - `OrderRow` thêm `dueDate?: string | null`, `printStartedAt?: string | null`, `paidAt?: string | null` (`ORDER_COLS` thêm `due_date AS dueDate, print_started_at AS printStartedAt, paid_at AS paidAt`).
  - `changeStatus(db, code, status, note, at, quote?: FinalQuote, extra?: { hours?: number; markPaid?: boolean }): Promise<{ event: OrderEvent; order: StatusSnapshot }>` với `interface StatusSnapshot { status: string; printStartedAt: string | null; paidAt: string | null; finalHours: number | null }`. **Đổi kiểu trả về** (trước là `OrderEvent`), nên sửa các nơi gọi: `worker/admin/orders.ts:119`, `worker/admin/stats.test.ts:108`.
  - `setOrderPaid(db, code, paid: boolean, at: string): Promise<{ before: string | null; after: string | null } | null>` (`null` nếu không có đơn).

- [ ] **Step 1: Viết test thất bại** trong `orderRepo.test.ts` (dùng `insertOrder` + `changeStatus`, đọc lại bằng `getOrder`):

```ts
it('vào printing: print_started_at = at; printing → printing giữ nguyên mốc', ...)
it('printing → printed → shipping → done giữ print_started_at; printed → printing (in lại) đặt mốc mới', ...)
it('lùi về received / paid / confirmed hoặc cancelled → print_started_at null', ...)
it('confirmed ghi paid_at = at; vào confirmed lần hai không đổi paid_at', ...)
it('printing / printed / shipping / done KHÔNG tự ghi paid_at', ...)
it('markPaid: true khi sang shipping / done ghi paid_at nếu đang null, giữ nguyên nếu đã có', ...)
it('lùi về received / paid hoặc cancelled → paid_at null', ...)
it('extra.hours ghi final_hours, không đụng 3 cột final_* còn lại; quote có hours thì quote thắng', ...)
it('trả order snapshot đúng sau cập nhật', ...)
it('setOrderPaid: true ghi at nếu null, giữ nếu đã có; false đặt null; trả before/after; đơn không có → null', ...)
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run worker/shared/orderRepo.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `changeStatus` và `setOrderPaid`**

Một câu `UPDATE orders ... WHERE code = ? RETURNING status, print_started_at AS printStartedAt, paid_at AS paidAt, final_hours AS finalHours` trong cùng `db.batch` với `INSERT order_events`. Vế phải của `SET` đọc giá trị *cũ* của dòng, nên `status` trong `CASE` là trạng thái trước khi đổi:

```sql
print_started_at = CASE
  WHEN ?to = 'printing' AND status <> 'printing' THEN ?at
  WHEN ?to IN ('printing','printed','shipping','done') THEN print_started_at
  ELSE NULL END,
paid_at = CASE
  WHEN ?to IN ('received','paid','cancelled') THEN NULL
  WHEN ?to = 'confirmed' OR ?markPaid = 1 THEN COALESCE(paid_at, ?at)
  ELSE paid_at END,
final_hours = COALESCE(?hours, final_hours)
```

Khi có `quote` thì vẫn ghi 4 cột `final_*` như cũ (lúc đó `?hours` = `quote.hours`). `markPaid` chỉ có tác dụng với `shipping` / `done`; kiểm tra đầu vào là việc của Task 4. Dùng tham số đánh số (`?1`, `?2`…) như `setFileSaved` để tái dùng giá trị.

`setOrderPaid`: đọc `paid_at` trước, rồi `UPDATE orders SET paid_at = CASE WHEN ?paid = 1 THEN COALESCE(paid_at, ?at) ELSE NULL END WHERE code = ? RETURNING paid_at`.

- [ ] **Step 4: Chạy test, xác nhận đạt**

Run: `npx vitest run worker/shared/orderRepo.test.ts worker/admin/stats.test.ts`
Expected: PASS (sau khi sửa `stats.test.ts:108` theo kiểu trả về mới).

- [ ] **Step 5: Commit**

```bash
git add worker/shared/orderRepo.ts worker/shared/orderRepo.test.ts worker/admin/stats.test.ts
git commit -m "feat(repo): changeStatus ghi print_started_at, paid_at theo quy tắc; thêm setOrderPaid"
```

---

### Task 4: API admin — giờ in bắt buộc, `markPaid`, `PATCH /payment`

**Files:**
- Modify: `worker/admin/orders.ts` (`handleStatus`, regex route khoảng dòng 247, thêm `handlePayment`)
- Test: `worker/admin/api.test.ts`

**Interfaces:**
- Consumes: `changeStatus` (kiểu trả về mới), `setOrderPaid` từ Task 3; `'order.payment'` từ Task 2.
- Produces:
  - `POST /api/orders/:code/status` body thêm `hours?: number`, `markPaid?: boolean`; phản hồi `{ ok: true, event, order: StatusSnapshot, quote? }`.
  - `PATCH /api/orders/:code/payment` body `{ paid: boolean }` → `{ ok: true, paidAt: string | null }`.

- [ ] **Step 1: Viết test thất bại** trong `api.test.ts`:

```ts
describe('giờ in & đã thu tiền', () => {
  it('printing khi đơn chưa có final_hours và không gửi hours → 400 "Cần nhập số giờ in", DB không đổi', ...)
  it('printing kèm hours: 3.5 → 200, final_hours 3.5, order.printStartedAt có giá trị', ...)
  it('printing khi đơn đã có final_hours > 0 → 200 không cần hours (kể cả printing → printing)', ...)
  it('hours 0 / -1 / 10001 / "3" → 400 "Thời gian in phải lớn hơn 0 và không quá 10.000 giờ"', ...)
  it('markPaid: true với done → order.paidAt có giá trị; với printing → 400', ...)
  it('confirmed → order.paidAt có giá trị, gửi statusEmail (không phải paymentEmail)', ...)
  it('PATCH /payment { paid: true } → paidAt, audit order.payment { paid: true, before: null, after }', ...)
  it('PATCH /payment lần hai giữ nguyên paidAt; { paid: false } → null; đơn chưa thu bỏ đánh dấu vẫn 200 và null', ...)
  it('PATCH /payment: body sai → 400; đơn không có → 404; đơn cancelled → 400 "Đơn đã huỷ"', ...)
})
```

Test sẵn có `cancelled rồi về paid` và các test `paid` + quote phải giữ nguyên và vẫn đạt.

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run worker/admin/api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Sửa `handleStatus`, thêm `handlePayment`**

- Kiểm tra `hours` (nếu có), rồi `markPaid` (nếu `=== true` mà `status` không phải `shipping` / `done` → 400 `Chỉ đánh dấu đã thu tiền khi chuyển sang Đang giao hàng hoặc Hoàn tất`). Hai bước này làm trước khi đọc đơn.
- Sau `getOrder`: nếu `status === 'printing'` và `quote?.hours ?? hours ?? order.finalHours` không `> 0` → 400 `Cần nhập số giờ in`.
- Audit `order.status` detail thêm `hours` và `markPaid` khi có.
- `handlePayment(req, env, code, actor, origin, ctx)`: kiểm tra `typeof body.paid === 'boolean'`, `getOrder` (404), `status === 'cancelled'` → 400, `setOrderPaid`, `recordAudit` `order.payment`. Thêm `payment` vào regex `/(status|quote|payment)`, chỉ nhận `PATCH`.

- [ ] **Step 4: Chạy test, xác nhận đạt**

Run: `npx vitest run worker/admin` rồi `npm run typecheck:worker`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add worker/admin/orders.ts worker/admin/api.test.ts
git commit -m "feat(admin-api): bắt buộc giờ in khi vào Đang in, markPaid, PATCH /payment"
```

---

### Task 5: Tổng quan — nhóm "Hoàn tất nhưng chưa thu tiền"

**Files:**
- Modify: `worker/shared/orderRepo.ts` (`OrderStats`, `getStats`)
- Modify: `src/admin/adminApi.ts` (`Stats`)
- Modify: `src/admin/overview/Attention.tsx`, `src/admin/Overview.tsx`
- Test: `worker/admin/stats.test.ts`, `src/admin/Overview.test.tsx`

**Interfaces:**
- Produces: `OrderStats.unpaidDone: OrderListItem[]` (đơn `status = 'done' AND paid_at IS NULL`, `ORDER BY status_updated_at DESC, code DESC LIMIT 8`); `Stats.unpaidDone` cùng kiểu phía client; `Attention({ orders, unpaidDone }: { orders: OrderListItem[]; unpaidDone: OrderListItem[] })`.

- [ ] **Step 1: Viết test thất bại**

```ts
// stats.test.ts
it('unpaidDone: chỉ đơn done chưa thu, mới cập nhật trước, tối đa 8; đơn done đã thu và đơn shipping chưa thu không có', ...)
// sửa test "DB trống" để thêm unpaidDone: []

// Overview.test.tsx
it('có đơn hoàn tất chưa thu → hiện nhóm "Hoàn tất nhưng chưa thu tiền" với mã đơn', ...)
it('unpaidDone rỗng → không hiện nhóm đó; thông báo "Không có việc tồn đọng" chỉ khi cả hai danh sách rỗng', ...)
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run worker/admin/stats.test.ts src/admin/Overview.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Thêm truy vấn vào `Promise.all` của `getStats`; render nhóm thứ hai trong `Attention`**

Nhóm hai có tiêu đề phụ `Hoàn tất nhưng chưa thu tiền`, mỗi dòng dùng `OrderLine` với `meta` = `Hoàn tất ${ago(o.statusUpdatedAt)}`. Lưu ý `OrderListItem` không có `paidAt`, và nhóm này cũng không cần.

- [ ] **Step 4: Chạy test, xác nhận đạt**

Run: `npx vitest run worker/admin/stats.test.ts src/admin/Overview.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add worker/shared/orderRepo.ts worker/admin/stats.test.ts src/admin/adminApi.ts src/admin/overview/Attention.tsx src/admin/Overview.tsx src/admin/Overview.test.tsx
git commit -m "feat(overview): nhắc đơn hoàn tất nhưng chưa thu tiền"
```

---

### Task 6: UI chi tiết đơn — ô giờ in, ô tick "Đã thu tiền", khối Thanh toán

**Files:**
- Modify: `src/admin/adminApi.ts` (`OrderRow`, `setStatus`, thêm `setPayment`)
- Modify: `src/admin/detail/StatusForm.tsx`
- Create: `src/admin/detail/PaymentBlock.tsx`
- Modify: `src/admin/OrderDetail.tsx`
- Test: `src/admin/OrderDetail.test.tsx`

**Interfaces:**
- Consumes: API của Task 4.
- Produces:
  - `OrderRow` (client) thêm `printStartedAt?: string | null`, `paidAt?: string | null`, `dueDate?: string | null`.
  - `setStatus(code, status, note?, opts?: { sendEmail?: boolean; quote?: FinalQuoteInput; hours?: number; markPaid?: boolean })` → `{ event: OrderEvent; order: { status: OrderStatus; printStartedAt: string | null; paidAt: string | null; finalHours: number | null }; quote?: FinalQuoteSnapshot }`.
  - `setPayment(code: string, paid: boolean) => Promise<{ paidAt: string | null }>`.
  - Prop `onSubmit` của `StatusForm`: `opts: { sendEmail: boolean; quote?: FinalQuoteInput; hours?: number; markPaid?: boolean }`.
  - `PaymentBlock({ order, onChange }: { order: OrderRow; onChange: (paid: boolean) => Promise<boolean> })`.

- [ ] **Step 1: Viết test thất bại** trong `OrderDetail.test.tsx` (mock `fetch` như các test sẵn có):

```ts
it('chọn Đang in 3D khi đơn chưa có giờ in → ô "Số giờ in (giờ)" bắt buộc; để trống bấm Cập nhật → báo lỗi, không gọi API', ...)
it('nhập 3,5 giờ → POST /status body có hours: 3.5', ...)          // chấp nhận dấu phẩy thập phân như QuoteFields
it('đơn đã có final_hours 4.5 → ô giờ in điền sẵn 4,5; không đổi thì không gửi hours', ...)
it('chọn Hoàn tất khi chưa thu tiền → có ô tick "Đã thu tiền" (mặc định bỏ tick); tick → body có markPaid: true', ...)
it('đơn đã thu tiền → không có ô tick đó', ...)
it('khối Thanh toán: chưa thu → "Chưa thu tiền" + nút "Đánh dấu đã thu tiền" → PATCH /payment { paid: true } → hiện "Đã thu tiền lúc dd/MM HH:mm"', ...)
it('"Bỏ đánh dấu" cần xác nhận rồi PATCH { paid: false }', ...)
it('đơn đã huỷ: khối Thanh toán không có nút', ...)
it('sau khi đổi trạng thái, paidAt trong khối Thanh toán cập nhật theo order snapshot trả về', ...)
```

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `npx vitest run src/admin/OrderDetail.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Sửa `adminApi.ts`, `StatusForm.tsx`, viết `PaymentBlock.tsx`, gắn vào `OrderDetail.tsx`**

- `StatusForm`: khi `status === 'printing'` hiện ô số giờ. Bắt buộc nếu `!(order.finalHours > 0)`; dùng lại cách parse và kiểm tra giờ của `quoteForm.ts` (chỉ phần giờ). Chỉ gửi `hours` khi người dùng đã sửa ô. Khi `status` là `shipping` / `done` và `!order.paidAt` thì hiện checkbox `Đã thu tiền`.
- `PaymentBlock`: đặt cạnh `OrderFacts` trong cột thông tin; định dạng thời gian bằng hàm `dd/MM HH:mm` sẵn có trong `src/admin/format.ts` (nếu chưa có thì thêm vào đó). "Bỏ đánh dấu" dùng `window.confirm('Bỏ đánh dấu đã thu tiền cho đơn này?')`.
- `OrderDetail.save`: gộp `r.order` vào state (`setOrder(o => ({ ...o, ...r.order, ...(r.quote ?? {}) }))`) và gọi `refreshStats?.()` sau `setPayment`.

- [ ] **Step 4: Chạy test, xác nhận đạt; chạy toàn bộ kiểm tra**

Run: `npm test && npm run typecheck:worker && npm run lint && npm run build`
Expected: tất cả PASS, build không lỗi.

- [ ] **Step 5: Kiểm tra trên trình duyệt** bằng preview admin local (`npx wrangler dev -c wrangler.admin.jsonc` với D1 local đã áp 0007, khởi động qua `preview_start` nếu đã cấu hình `.claude/launch.json`):
  - đổi một đơn sang Đang in 3D có nhập giờ;
  - đánh dấu và bỏ đánh dấu đã thu tiền;
  - xem Tổng quan có Pipeline 7 khối;
  - chụp màn hình làm bằng chứng.

- [ ] **Step 6: Commit**

```bash
git add src/admin
git commit -m "feat(admin-ui): ô giờ in khi vào Đang in, đánh dấu đã thu tiền ở chi tiết đơn"
```
