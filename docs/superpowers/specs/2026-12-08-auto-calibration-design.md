# Thiết kế Tính năng Hiệu chỉnh Dự đoán Giờ in, Gram & Giá (Semi-Auto Calibration)

- **Ngày lập:** 2026-12-08
- **Phạm vi:** Công thức tính dùng chung (`src/shared/calibration.ts`), trang báo giá công khai (`src/components/quote/*`, `worker/public/*`), trang quản trị (`src/admin/*`, `worker/admin/*`), và migration D1 bổ sung (`migrations/0008_calibration.sql`).
- **Trạng thái:** Chờ chủ duyệt trước khi lập kế hoạch triển khai.

---

## 1. Mục tiêu & Vấn đề cần giải quyết

### Mục tiêu (Goals)
1. **Càng nhiều đơn, báo giá càng sát thực tế Bambu Studio:** Tận dụng cặp dữ liệu đã có sẵn trên mỗi đơn đã chốt (`estimate` lúc khách đặt vs. `final_grams`, `final_hours`, `final_total` khi admin chốt báo giá) để hiệu chỉnh dự đoán gram và giờ in.
2. **Giá tự động chính xác mà không méo bảng giá:** Hiệu chỉnh **gram** và **giờ in** (vật lý thuần), sau đó vẫn chạy qua đúng công thức tính giá chuẩn ở `src/utils/pricing.ts` (`priceQuote` / `priceCombined`) để giá hiển thị nhất quán và minh bạch.
3. **Chủ kiểm soát hoàn toàn:** Admin xem rõ sai số hiện tại (%) và sai số dự kiến sau khi áp hệ số mới trên các đơn cũ, rồi bấm 1 nút **"Áp dụng lên trang báo giá"** (lưu vào D1, có hiệu lực ngay không cần sửa code/deploy lại) hoặc **"Về mặc định"**.

### Không nằm trong phạm vi (Non-goals)
- Không dùng mô hình ML ngoài hay hồi quy trực tiếp ra VNĐ (tránh giá bị méo do các đơn chiết khấu tay cho khách quen).
- Không tự động đổi giá ngầm ngoài trang khách mà không có sự bấm duyệt của chủ.
- Không thay đổi công thức vật lý cốt lõi trong `slicerEstimator.ts` hay bảng giá đơn vị trong `pricingConfig.ts`.

### Tiêu chí thất bại cần tránh (Anti-goals)
- **Vòng lặp tự cắn đuôi (feedback-loop oscillation):** Nếu lưu `estimate` đã nhân hệ số mà không lưu số gốc `raw`, lần tính lại sau sẽ chia cho số đã nhân và tự kéo hệ số về `1,00×`, khiến giá nhảy qua nhảy lại.
- **Đơn đổi file qua Zalo làm hỏng hệ số chung:** Khách đặt 1 món trên web nhưng gửi file khác / tăng số lượng qua Zalo làm lệch gấp nhiều lần so với dự đoán gốc.
- **Trang báo giá công khai bị lỗi/chậm khi API hiệu chỉnh lỗi:** Nếu `/api/calibration` chậm hoặc lỗi mạng, trang báo giá phải âm thầm dùng hệ số `1,00×` như hiện tại, tuyệt đối không chặn khách báo giá.

---

## 2. Phương án đã cân nhắc (Approaches)

- **Phương án A — Bán tự động (Gợi ý hệ số theo loại nhựa + 1 nút "Áp dụng" trên Admin) (Đã chọn):**
  - Hệ thống tự tính hệ số đề xuất từ các đơn đã chốt (dùng trung vị, lọc ngoại lệ, cho phép admin tick loại tay đơn đổi file Zalo), hiển thị so sánh sai số trước/sau, chủ duyệt bằng 1 nút bấm.
  - *Ưu điểm:* An toàn tuyệt đối với giá hiển thị cho khách, nhìn rõ bằng chứng sai số giảm trước khi áp, không cần sửa code/deploy.
- **Phương án B — Tự động hoàn toàn (tự cập nhật ngầm sau mỗi đơn chốt):**
  - *Lý do không chọn làm mặc định:* Với quy mô 10–100 đơn/tháng, giá trên web có thể nhích bất ngờ ngay sau 1 đơn chốt mới; có thể thêm công tắc bật sau nếu chủ muốn.
- **Phương án C — Hồi quy trực tiếp từ kích thước/thể tích ra tiền VNĐ:**
  - *Lý do không chọn:* Cần hàng trăm đơn mới ổn định, dễ loạn giá khi có đơn giảm giá/phụ phí riêng.

---

## 3. Thiết kế chi tiết

### 3.1. Lưu mốc gốc (`raw`) để chống vòng lặp tự cắn đuôi
Khi khách tính báo giá trên `Quote3DCalculator` và gửi đơn (`OrderMeta.estimate` lưu dạng JSON vào `orders.estimate`):
- Giữ nguyên `grams`, `timeSec`, `total`, `rangeLow`, `rangeHigh` là các con số **đã áp hệ số hiệu chỉnh** (đúng với con số khách nhìn thấy).
- Bổ sung 2 trường tuỳ chọn trong JSON `estimate`:
  - `rawGrams`: số gram gốc từ `slicerEstimator` **trước** khi nhân `gramsFactor`.
  - `rawTimeSec`: số giây gốc từ `slicerEstimator` **trước** khi nhân `hoursFactor`.
- Với các đơn cũ trong DB (tạo trước khi có tính năng này, chưa có `rawGrams` / `rawTimeSec`), hệ thống tự lấy `estimate.grams` và `estimate.timeSec` làm mốc gốc (vì chúng được tính ở hệ số `1,00×`).

### 3.2. Thuật toán tính hệ số hiệu chỉnh (`src/shared/calibration.ts`)
Module thuần TypeScript dùng chung cho Worker và UI:

1. **Tập mẫu đầu vào** (lấy tối đa **40 đơn chốt gần nhất** mỗi nhóm, sắp theo `created_at DESC`):
   - `order_type = 'quote'`
   - `status != 'cancelled'`
   - `final_grams > 0` và `final_hours > 0`
   - `rawGrams > 0` và `rawTimeSec > 0`
   - Loại nhựa trích từ `settings.material` (`PLA` hoặc `PETG`).
2. **Phân loại từng đơn mẫu:**
   - Tính tỉ lệ thực tế / gốc:
     - `rGrams = final_grams / rawGrams`
     - `rHours = (final_hours * 3600) / rawTimeSec`
   - Đơn bị đánh dấu **bỏ qua** nếu:
     - Admin đã tick loại tay (`calibration_excluded = 1`), **hoặc**
     - **Ngoại lệ tự động (outlier):** `rGrams` hoặc `rHours` nằm ngoài khoảng `[0.4, 2.5]` (ví dụ khách đổi file/thêm món qua Zalo).
3. **Tính hệ số đề xuất:**
   - Ngưỡng tối thiểu: **`MIN_SAMPLES = 5`** đơn hợp lệ (không bị loại tay và không phải outlier).
   - Công thức: lấy **trung vị (median)** của `rGrams` và `rHours` trên tập đơn hợp lệ, làm tròn 2 chữ số thập phân và chặn biên an toàn **`[0.65, 1.65]`**.
   - Quy tắc fallback khi áp dụng trên trang báo giá:
     - Nếu loại nhựa (`PLA` hoặc `PETG`) có hệ số đã áp dụng riêng → dùng hệ số riêng đó.
     - Nếu chưa có riêng → dùng hệ số chung (`ALL`) nếu đã áp dụng.
     - Nếu chưa có → dùng `1.00`.
4. **Chỉ số kiểm chứng trước/sau (hiển thị trên Admin):**
   - Với mỗi nhóm (`ALL`, `PLA`, `PETG`), tính **sai số tuyệt đối trung bình (MAPE %)** của `gram` và `giờ in` trên các đơn hợp lệ:
     - **Hiện tại:** với `PLA` / `PETG`, dùng **hệ số hiệu lực thực tế** (dòng riêng của nhựa đó → nếu chưa có thì kế thừa `ALL` → nếu chưa có thì `1,00×`); với `ALL`, dùng hệ số đang lưu của `ALL` (hoặc `1,00×` nếu chưa có).
     - **Nếu áp đề xuất mới:** dùng hệ số vừa tính cho nhóm đó.
   - Ví dụ hiển thị: *"Giờ in: lệch 24% → giảm còn 7% (trên 12 đơn hợp lệ)"*.

### 3.3. Áp dụng trên trang báo giá công khai (`Quote3DCalculator`)
- Public Worker (`worker/public/index.ts`) thêm endpoint:
  - `GET /api/calibration` → `{ ok: true, factors: { ALL?: { grams, hours }, PLA?: { grams, hours }, PETG?: { grams, hours } }, updatedAt: string | null }`.
  - Header `Cache-Control: public, max-age=60` (đủ nhanh và cập nhật trong vòng 1 phút sau khi admin bấm Áp dụng).
- Trang báo giá (`Quote3DCalculator.tsx`):
  - Tải `/api/calibration` song song khi mở trang (giống `listColors`). Lỗi mạng hoặc thiếu dữ liệu → im lặng dùng `{ grams: 1, hours: 1 }`.
  - Khi tính ước tính cho 1 món hoặc nhiều món trên bàn:
    - Tính `raw = estimatePrint(...)` / `estimatePlate(...)`.
    - Áp `grams = raw.grams * factor.grams` và `timeSec = raw.timeSec * factor.hours` (chỉ nhân phần gram và thời gian, giữ nguyên `layers`, `plates`, `copiesPerPlate`), rồi truyền vào `priceQuote` / `priceCombined` như hiện tại.
  - Khi gửi đơn (`buildOrderPayload`), gửi kèm `rawGrams: raw.grams` và `rawTimeSec: raw.timeSec` trong `estimate`.

### 3.4. Giao diện quản trị (Admin Dashboard)
Đặt một khối gọn **"Hiệu chỉnh báo giá"** trên trang **Tổng quan (`#/`)** (ngay dưới 3 biểu đồ thống kê theo tuần, không thêm mục mới vào sidebar để giữ menu 5 mục gọn gàng):
- Thanh chọn nhóm: **`Tất cả`** | **`PLA`** | **`PETG`**.
- Hiển thị cho nhóm đang chọn:
  - Hệ số đang áp dụng trên web (vd: `Gram ×1,00 · Giờ in ×1,00`, ghi chú *"kế thừa từ Tất cả"* nếu `PLA`/`PETG` chưa có dòng riêng) và số đơn hợp lệ / tổng đơn đã chốt.
  - So sánh sai số trung bình (MAPE): **Hiện tại** vs **Nếu áp đề xuất mới** cho cả Gram và Giờ in.
  - Nếu `< 5` đơn hợp lệ: hiện rõ *"Cần tối thiểu 5 đơn đã chốt hợp lệ (hiện có X/5) để đề xuất hệ số"*.
  - Nút **"Áp dụng lên trang báo giá"** (chỉ bật khi đủ ≥ 5 đơn hợp lệ và hệ số đề xuất khác hệ số hiệu lực hiện tại) + nút đặt lại (chỉ hiện khi nhóm đang chọn **có dòng lưu riêng** trong `calibration_settings`, có `window.confirm`: nhãn *"Về mặc định (1,00×)"* với `ALL` hoặc khi chưa có `ALL`; nhãn *"Dùng theo Tất cả"* khi `PLA`/`PETG` đang ghi đè `ALL`).
- Nút bung **"Xem danh sách đơn mẫu (N)"**:
  - Bảng liệt kê từng đơn đã chốt: Mã đơn (link mở chi tiết), Nhựa, `Gram web → Thực tế`, `Giờ web → Thực tế`, trạng thái (`Hợp lệ` / `Ngoại lệ` / `Đã loại`), và nút tick **"Loại khỏi mẫu"** (gọi `PATCH /api/orders/:code/calibration` và tính lại ngay đề xuất).

---

## 4. Cơ sở dữ liệu (D1 Migration `0008_calibration.sql`)

Migration **thuần bổ sung** (không dựng lại bảng nào, tương thích ngược 100% với cả 2 Worker đang chạy):

```sql
-- Bổ sung cờ loại đơn khỏi mẫu hiệu chỉnh và bảng lưu hệ số hiệu chỉnh báo giá.
ALTER TABLE orders ADD COLUMN calibration_excluded INTEGER NOT NULL DEFAULT 0;

CREATE TABLE calibration_settings (
  material TEXT PRIMARY KEY CHECK (material IN ('ALL', 'PLA', 'PETG')),
  grams_factor REAL NOT NULL DEFAULT 1,
  hours_factor REAL NOT NULL DEFAULT 1,
  sample_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
```

---

## 5. API mới & Audit

### Public Worker (`worker/public/index.ts`)
| Endpoint | Phương thức | Mô tả |
|---|---|---|
| `/api/calibration` | `GET` | Trả hệ số đang áp dụng trong `calibration_settings` (rỗng nếu chưa áp lần nào). |

### Admin Worker (`worker/admin/*`)
| Endpoint | Phương thức | Mô tả |
|---|---|---|
| `/api/calibration` | `GET` | Trả hệ số đang áp dụng, hệ số đề xuất + MAPE trước/sau cho `ALL`/`PLA`/`PETG`, và danh sách đơn mẫu gần nhất. |
| `/api/calibration/apply` | `POST` | Body `{ material: 'ALL' \| 'PLA' \| 'PETG', gramsFactor: number, hoursFactor: number, sampleCount: number }` (kiểm tra trong `[0.65, 1.65]`). Lưu vào `calibration_settings`, ghi audit `calibration.apply`. |
| `/api/calibration/reset` | `POST` | Body `{ material: 'ALL' \| 'PLA' \| 'PETG' }`. Xoá dòng tương ứng khỏi `calibration_settings` (với `ALL` về `1,00×`; với `PLA`/`PETG` bỏ ghi đè để kế thừa `ALL` hoặc `1,00×`), ghi audit `calibration.reset`. |
| `/api/orders/:code/calibration` | `PATCH` | Body `{ excluded: boolean }`. Cập nhật `orders.calibration_excluded`, ghi audit `order.calibration`. |

### Audit (`src/shared/audit.ts`)
Thêm 3 action mới vào `AuditAction` và `describeAudit`:
- `calibration.apply`: `áp hệ số hiệu chỉnh {material} (gram ×{g}, giờ ×{h})`
- `calibration.reset`: `đặt lại hệ số hiệu chỉnh {material} về mặc định`
- `order.calibration`: `loại đơn {code} khỏi mẫu hiệu chỉnh` / `đưa đơn {code} lại vào mẫu hiệu chỉnh`

---

## 6. Quyết định mặc định đã chốt
1. **Ngưỡng kích hoạt:** tối thiểu `5` đơn hợp lệ (đã chốt đủ `final_grams` và `final_hours`, không huỷ, không ngoại lệ, không bị loại tay).
2. **Lọc ngoại lệ tự động:** tỉ lệ thực tế/gốc nằm ngoài `[0.4, 2.5]` bị đánh dấu `Ngoại lệ` và tự bỏ qua.
3. **Biên an toàn hệ số:** chặn trong `[0.65, 1.65]` (tối đa giảm 35% hoặc tăng 65%).
4. **Cửa sổ học:** tối đa `40` đơn chốt gần nhất cho mỗi nhóm để ưu tiên cấu hình máy/profile hiện tại.
5. **Phân quyền:** Mọi admin đã đăng nhập đều xem và thao tác hiệu chỉnh được (giống `Màu nhựa` / `Cuộn nhựa`); mọi thay đổi ghi `admin_audit` và tự gửi mail báo chủ khi admin phụ thao tác.
6. **Thứ tự deploy:** Chạy `npx wrangler d1 migrations apply trung-3d --remote` (thuần bổ sung, không gây downtime), sau đó build & deploy cả 2 Worker.

---

## 7. Phần để kỹ sư triển khai tự quyết (Left to builder)
- Cấu trúc component con trong `src/admin/overview/CalibrationCard.tsx` và helper trong `src/lib/calibration.ts`.
- Cách tổ chức unit test (`vitest`) cho `src/shared/calibration.ts`, `worker/admin/calibration.test.ts`, `worker/public/calibration.test.ts`, và UI tests.
