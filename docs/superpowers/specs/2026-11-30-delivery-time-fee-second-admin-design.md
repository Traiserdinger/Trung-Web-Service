# Cách nhận hàng, phí thời gian 8k/giờ, và admin thứ hai có lịch sử — thiết kế

Ngày: 2026-11-30 · Chủ web: Nguyễn Đức Trung

Ghi chú: "quyết định của Claude" = Trung chưa nói, Claude chọn và Trung có thể sửa.

## 1. Mục đích và lý do

Trung cần:

1. Khách chọn **cách nhận hàng** khi tạo đơn: nhận tại một trong hai cửa hàng, nhân viên giao (dưới 10 km), hoặc đặt đơn SPX. Hai cách giao có ô **địa chỉ**.
2. Đơn cũ được coi là **Nhân viên giao hàng**.
3. **Phí thời gian in** lên **8.000đ/giờ**.
4. Sau khi gửi đơn, web **nhắc khách chú ý email/Zalo** vì Trung sẽ báo giá lại.
5. Thêm admin **khang369357@gmail.com** với quyền như Trung. **Mọi thay đổi** của tài khoản này được **ghi lịch sử** và **gửi email cho Trung**, tài khoản kia không biết.

Phí ship do Trung tự báo qua Zalo: web chỉ ghi nhận lựa chọn và địa chỉ.

## 2. Mục tiêu

- Form tạo đơn có lựa chọn cách nhận hàng, bắt buộc chọn, bắt buộc địa chỉ khi chọn giao.
- Lựa chọn + địa chỉ lưu trong D1, hiện ở trang admin (chi tiết đơn, phiếu in) và tin nhắn báo đơn mới cho Trung.
- `timeRatePerHour = 8000`.
- Đăng nhập admin theo email trong `ADMIN_EMAILS`, mã gửi đúng email đó.
- Bảng lịch sử thay đổi của admin; Trung xem được trong trang admin, admin khác không thấy; Trung nhận email cho mỗi thay đổi của admin khác.

## 3. Không làm (non-goals)

- Tính phí ship, tính khoảng cách, chặn địa chỉ ngoài 10 km.
- Báo giá qua email, mã QR thanh toán, tự xác nhận đã thanh toán (đợt sau).
- Giao diện thêm/bớt admin (sửa `ADMIN_EMAILS` trong cấu hình Cloudflare).
- Phân quyền khác nhau giữa các admin: mọi admin cùng quyền.

## 4. Điều tuyệt đối tránh (anti-goals)

- Tài khoản admin phụ thấy được lịch sử, trang lịch sử, hoặc dấu hiệu có email gửi cho Trung (trong giao diện, phản hồi API, hay thông báo lỗi).
- Thay đổi của admin phụ bị mất dấu vì gửi email lỗi: **ghi lịch sử trước, gửi mail sau**, mail lỗi không làm hỏng thao tác.
- Địa chỉ khách lộ ra trang tra cứu công khai.
- Một admin xin mã làm mất mã đang chờ của admin kia.
- Lộ việc email nào là admin qua trang đăng nhập (giữ thông báo chung "Đã gửi mã nếu email hợp lệ").

## 5. Cách tiếp cận đã cân nhắc

| Cách | Đánh đổi | Kết quả |
|---|---|---|
| **A. Danh sách `ADMIN_EMAILS`**, nhập email khi đăng nhập, phiên mang email | Ít việc, ít rủi ro; thêm/bớt người qua cấu hình | **Trung chọn** |
| B. Bảng admin trong DB, quản lý trong trang admin | Linh hoạt hơn nhưng thêm giao diện và phân quyền chưa cần | Loại |
| C. Dùng chung đăng nhập, mã vẫn về email Trung | Không biết ai sửa gì | Loại |

Lưu cách nhận hàng: thêm cột vào `orders` (một cách hợp lý duy nhất, khớp kiểu migration chỉ-thêm hiện có).

## 6. Cách nhận hàng

### 6.1 Giá trị

| Mã (`delivery_method`) | Nhãn hiện cho khách | Địa chỉ |
|---|---|---|
| `pickup` | Nhận tại cửa hàng | Khách chọn 1 trong 2 cửa hàng |
| `staff` | Nhân viên giao hàng (dưới 10 km tính từ 1 trong 2 cửa hàng) | Bắt buộc nhập |
| `spx` | Đặt đơn SPX | Bắt buộc nhập |

Cửa hàng (`pickup_store`): `ba-to` = "267B Ba Tơ, Phường Bình Đông, TP.HCM"; `dinh-hoa` = "26 Đinh Hòa, Phường Phú Định, TP.HCM". Danh sách cửa hàng đặt trong `src/config/contactConfig.ts` để Trung tự sửa (quyết định của Claude).

### 6.2 Form (`OrderForm.tsx`)

Sau ô Email, trước Ghi chú: nhóm radio "Cách nhận hàng".

```
Cách nhận hàng
( ) Nhận tại cửa hàng
      ( ) 267B Ba Tơ, Phường Bình Đông, TP.HCM
      ( ) 26 Đinh Hòa, Phường Phú Định, TP.HCM
( ) Nhân viên giao hàng · dưới 10 km tính từ 1 trong 2 cửa hàng
( ) Đặt đơn SPX
[ Địa chỉ mới ............................................ ]   ← chỉ hiện với staff/spx
Phí ship mình báo riêng qua Zalo.
```

- Không chọn sẵn cách nào; bắt buộc chọn (quyết định của Claude: tránh khách bấm gửi mà không để ý).
- Chọn `pickup` thì bắt buộc chọn cửa hàng; không chọn sẵn cửa hàng.
- Ô địa chỉ: `textarea` 2 dòng, tối đa 300 ký tự, `autoComplete="street-address"`, nhãn "Địa chỉ mới".
- Lỗi: "Vui lòng chọn cách nhận hàng", "Vui lòng chọn cửa hàng", "Vui lòng nhập địa chỉ giao hàng".
- Đổi qua lại giữa các cách không xoá chữ đã gõ trong ô địa chỉ; chỉ gửi địa chỉ khi cách là `staff`/`spx`.
- Áp dụng cho cả đơn báo giá và đơn tư vấn.

`CustomerInfo` thêm `delivery: '' | 'pickup' | 'staff' | 'spx'`, `pickupStore: '' | 'ba-to' | 'dinh-hoa'`, `address: string`. `validateCustomer` kiểm tra các luật trên. `buildOrderMeta` gửi `customer.delivery`, `customer.pickupStore`, `customer.address` (đã trim).

### 6.3 Worker nhận đơn (`worker/public/orders.ts`)

- Kiểm tra lại y như client: `delivery` thuộc 3 giá trị; `pickup` cần `pickupStore` hợp lệ; `staff`/`spx` cần địa chỉ 1–300 ký tự sau trim. Sai → lỗi 400 thông báo tiếng Việt.
- `pickup` → lưu `delivery_address` = NULL, `pickup_store` = mã cửa hàng. `staff`/`spx` → lưu địa chỉ, `pickup_store` = NULL.
- Đưa `delivery`, `pickupStore`, `address` vào `fingerprint`, để gửi lại cùng mã với cách nhận khác bị coi là nội dung khác.
- **Khách dùng trang cũ còn mở** (chưa có trường này): quyết định của Claude — từ chối bằng thông báo `STALE_TAB` đã có sẵn trong `worker/public/orders.ts`. Không âm thầm gán mặc định.

### 6.4 DB — migration `0005_delivery_and_admin_audit.sql`

```sql
ALTER TABLE orders ADD COLUMN delivery_method TEXT NOT NULL DEFAULT 'staff'
  CHECK (delivery_method IN ('pickup','staff','spx'));
ALTER TABLE orders ADD COLUMN pickup_store TEXT;
ALTER TABLE orders ADD COLUMN delivery_address TEXT;
```

`DEFAULT 'staff'` làm mọi đơn cũ thành "Nhân viên giao hàng" (yêu cầu 3). Đơn mới luôn ghi rõ giá trị. Đơn cũ không có địa chỉ: admin hiện "Chưa có địa chỉ".

(Phần bảng lịch sử admin ở §9 nằm cùng migration này.)

### 6.5 Hiển thị

- **Admin – chi tiết đơn** (`OrderFacts.tsx`): dòng "Nhận hàng": nhãn + cửa hàng hoặc địa chỉ (hoặc "Chưa có địa chỉ").
- **Phiếu in** (`PrintSheet.tsx`): cùng dòng đó.
- **Danh sách đơn**: không thêm cột (quyết định của Claude, giữ gọn).
- **Tin nhắn báo đơn mới cho Trung** (`ownerMessage.ts`): thêm dòng "Nhận hàng: …", địa chỉ một dòng.
- **Trang tra cứu công khai**: không hiện địa chỉ. Có thể hiện nhãn cách nhận hàng (không lộ thông tin riêng) — quyết định của Claude: **không** hiện, để không phải sửa giao diện tra cứu đợt này.
- Admin **không sửa** được cách nhận hàng/địa chỉ đợt này (khách đổi thì nhắn Zalo, Trung ghi vào ghi chú trạng thái).

## 7. Phí thời gian 8.000đ/giờ

`pricingRules.timeRatePerHour: 5000 → 8000` trong `src/config/pricingConfig.ts`. Giữ nguyên 30 phút miễn phí, tính theo phút, làm tròn 1.000đ. Sửa các test giá có số cứng. Đơn cũ giữ giá đã lưu (`estimate`), không tính lại.

## 8. Lời nhắn sau khi gửi đơn

Trên màn hình "Đã gửi" của `OrderForm`, thêm một đoạn ngay dưới "Chụp màn hình hoặc lưu mã này…":

- Có email: "Hãy chú ý email **{email}**: mình sẽ báo giá chính thức (kèm phí ship nếu có) qua email hoặc Zalo."
- Không email: "Mình sẽ báo giá chính thức (kèm phí ship nếu có) qua Zalo, bạn để ý tin nhắn nhé."

Nếu chọn nhận tại cửa hàng thì bỏ cụm "(kèm phí ship nếu có)". Văn bản cuối cùng: quyết định của Claude, Trung sửa khi duyệt.

## 9. Admin thứ hai và lịch sử thay đổi

### 9.1 Cấu hình

`ADMIN_EMAILS = "<email Trung>,khang369357@gmail.com"`. **Email đầu tiên là chủ** (owner): người duy nhất xem lịch sử và nhận email báo thay đổi. Các email sau là admin phụ.

Hiện `ADMIN_EMAILS` nằm trong `vars` của `wrangler.admin.jsonc` (đã commit, mỗi lần deploy ghi đè). Quyết định của Claude: **chuyển sang secret** (`wrangler secret put ADMIN_EMAILS`), bỏ khỏi `wrangler.admin.jsonc`, để email khang và việc ai là chủ không nằm trong repo. Cập nhật `docs/setup-cloudflare.md`.

**Mức giấu (Trung đã xác nhận):** admin phụ chỉ dùng trang admin, không có quyền vào GitHub, Cloudflare hay Apps Script. Vì vậy chỉ cần giấu trên giao diện và API (cờ `owner` ở §9.2, 404 ở §9.6). Không cần tách bundle riêng cho chủ: mã trang lịch sử nằm chung bundle admin là chấp nhận được.

### 9.2 Đăng nhập

- `LoginPage`: thêm ô email trước bước xin mã. Ghi nhớ email đã nhập trên máy (localStorage) cho lần sau (quyết định của Claude).
- `POST /api/auth/request-code { email }`: chuẩn hoá chữ thường + trim. Nếu email **không** nằm trong danh sách → vẫn trả `{ ok: true, message: 'Đã gửi mã nếu email hợp lệ' }`, không gửi mail, không tạo mã. Giới hạn tần suất giữ như cũ (theo IP và trần ngày chung), chạy **trước** khi kiểm tra email.
- `admin_codes` thêm cột `email`. Mã mới chỉ huỷ mã cũ **của cùng email**.
- `POST /api/auth/verify { email, code }`: tìm mã theo email. Thành công → cookie phiên ký `session|{email}|{exp}` và **chứa email** (định dạng cookie mới: `{email_b64url}.{exp}.{sig}`).
- `verifySession` trả về email (hoặc null) thay vì boolean; email phải còn nằm trong `ADMIN_EMAILS` lúc kiểm tra (bỏ email khỏi danh sách = phiên của người đó hết hiệu lực ngay).
- Cookie định dạng cũ không hợp lệ nữa → Trung đăng nhập lại một lần sau khi triển khai.
- `GET /api/auth/me` trả `{ ok: true }` cho mọi admin, cộng `owner: true` **chỉ** khi là chủ (admin phụ nhận đúng `{ ok: true }`, giống hệt hiện tại).

### 9.3 Bảng lịch sử

```sql
CREATE TABLE admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,          -- ISO
  actor TEXT NOT NULL,       -- email admin
  action TEXT NOT NULL,      -- 'order.status' | 'order.delete' | 'color.create' | 'color.update' | 'color.reorder'
  target TEXT NOT NULL,      -- mã đơn hoặc id màu
  detail TEXT NOT NULL,      -- JSON: trước/sau
  notified INTEGER           -- 1 đã gửi mail cho chủ, 0 lỗi, NULL không cần gửi
);
CREATE INDEX idx_admin_audit_at ON admin_audit (at);
```

Ghi lại **mọi** thay đổi của **mọi** admin, kể cả Trung (quyết định của Claude: lịch sử đầy đủ có ích hơn, chi phí không đáng kể). Chỉ thay đổi của admin phụ mới gửi email.

Nội dung `detail` theo từng loại:

| action | detail |
|---|---|
| `order.status` | `{ from, to, note, customerEmailed }` |
| `color.reorder` | `{ a: {id,name,sortBefore,sortAfter}, b: {…} }` |
| `order.delete` | ảnh chụp đơn trước khi xoá: `{ code, customerName, customerPhone, status, total, createdAt }` |
| `color.create` | `{ name, hex }` |
| `color.update` | `{ before: {name,hex,active,sort}, after: {…} }` |

Thao tác không thành công (lỗi kiểm tra, 404) không ghi.

Đổi thứ tự màu: `ColorsPage` hiện gửi hai `PATCH` để đổi chỗ. Quyết định của Claude: thêm `POST /api/colors/swap { a, b }` đổi `sort` của hai màu trong một `DB.batch`, ghi **một** dòng `color.reorder` và gửi **một** email; `ColorsPage` dùng endpoint này.

### 9.4 Thứ tự xử lý

Thao tác (với đổi trạng thái: gồm cả gửi mail cho khách như hiện tại, để biết `customerEmailed`) → ghi `admin_audit` → (nếu actor không phải chủ) gửi email cho chủ qua `callAppsScript('notifyStatus', …)` → cập nhật `notified`. Lỗi gửi mail bị nuốt; phản hồi trả cho admin phụ **giống hệt** khi không có lịch sử. Với xoá đơn, ghi lịch sử và xoá trong cùng một `DB.batch` để không có đơn bị xoá mà mất dấu.

### 9.5 Email cho chủ

- Tiêu đề: `[In 3D Trung] {actor} đã {mô tả ngắn}` — ví dụ "khang369357@gmail.com đã đổi đơn P3D-301126-AB12 sang Đang in" (mã đơn thật dạng `P3D-######-XXXX`).
- Nội dung: thời điểm (giờ VN), người làm, thao tác, chi tiết trước/sau, link tới đơn trong trang admin (dựng từ `url.origin` của request, vì worker admin không có `ADMIN_SITE_URL`).
- Một email cho mỗi thao tác (quyết định của Claude; Trung muốn gộp theo ngày thì đổi sau).

### 9.6 Trang lịch sử (chỉ chủ)

- `GET /api/audit?page=` — chủ: danh sách mới nhất trước, 50 dòng/trang. Admin phụ: **404** như đường dẫn không tồn tại.
- Mục "Lịch sử" trong menu `Shell.tsx` chỉ hiện khi `/api/auth/me` trả `owner: true`. Route `#/history` (route hiện có là tiếng Anh: `#/orders`, `#/colors`); admin phụ gõ thẳng route → về Tổng quan, như mọi route lạ trong `AdminApp.tsx` hiện nay.
- Mỗi dòng: thời gian, người, thao tác bằng tiếng Việt, mã đơn (bấm vào mở đơn; đơn đã xoá thì chữ thường), chi tiết, dấu "chưa gửi mail" nếu `notified = 0`.
- Chi tiết đơn **không** hiện ai đã đổi trạng thái (timeline giữ như cũ), để admin phụ không thấy gì khác.

## 10. Ràng buộc

- Migration chỉ thêm, không xoá/đổi tên cột (quy ước hiện có trong `0001_init.sql`).
- Tiếng Việt cho mọi chữ hiện ra và chú thích mã nguồn, như phần còn lại của repo.
- Giữ các bảo vệ hiện có: kiểm tra `Origin`, rate limit, cookie `__Host-` HttpOnly/Secure/SameSite=Strict, so sánh hằng thời gian.
- Test đi kèm mỗi phần (Vitest; theo kiểu các file `*.test.ts(x)` hiện có).

## 11. Để người làm tự quyết

- Tên hàm, cách tách file trong `worker/admin` (ví dụ `audit.ts`).
- Cách hiển thị nhóm radio cụ thể, miễn khớp phong cách form hiện tại và truy cập được bằng bàn phím.
- Mô tả thao tác bằng tiếng Việt trong trang lịch sử và email.
- Thứ tự commit.

## 12. Triển khai

1. Chạy migration `0005` trên D1 thật.
2. Trung đặt secret `ADMIN_EMAILS` (email Trung đứng đầu, rồi email khang) bằng `wrangler secret put ADMIN_EMAILS -c wrangler.admin.jsonc`.
3. Deploy worker + site + admin cùng lúc (form mới và worker mới phụ thuộc nhau).
4. Trung đăng nhập lại admin.
