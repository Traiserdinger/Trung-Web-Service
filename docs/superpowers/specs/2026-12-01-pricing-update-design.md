# Cập nhật bảng giá in 3D – thiết kế ngắn

Ngày: 2026-12-01 · Nguồn: `pricing-update.md` + trao đổi với Trung

## Mục đích

- Giữ PETG làm giá chủ lực rẻ để thu hút khách.
- Ngừng báo giá TPU tự động.
- Nâng mức tối thiểu vì đơn nhỏ tốn thời gian tư vấn ngang đơn lớn.
- Làm phí giờ in dễ hiểu (tròn theo giờ).

## Phạm vi

**Làm:**
- Sửa cấu hình giá và công thức: `src/config/pricingConfig.ts`, `src/utils/pricing.ts`.
- Thêm nhãn khai trương vào kết quả báo giá (`src/components/quote/QuoteResult.tsx`).
- Sửa các test liên quan.

**Không làm (Trung chốt: giữ web đơn giản):**
- Không thêm bảng phí xử lý file / tiền công.
- Không thêm bảng phí giao hàng.
- Không thêm dòng ưu đãi "in từ 5 cái".

Tức là bỏ mục 3, 4 và phần còn lại của mục 5 trong `pricing-update.md`; chỉ giữ nhãn khai trương.

## Thay đổi

### 1. Giá nhựa (`materials`)

| Nhựa | Cũ | Mới |
|---|---|---|
| PETG | 450 đ/g | 450 đ/g (giữ) |
| PLA | 450 đ/g | **590 đ/g**, bỏ comment "tạm, chỉnh sau" |
| TPU | 450 đ/g | `pricePerGram: null`, `contactOnly: true` |
| ABS | null, contactOnly | giữ |

Vật liệu mặc định trên form vẫn là PETG.

### 2. Phí giờ in (`computeTimeFee`)

- In ≤ `freeMinutes` (30') → 0đ.
- In > 30' → `Math.ceil(minutes / 60) * timeRatePerHour`. Tính cả 30' đầu, làm tròn lên theo giờ.
- `timeRatePerHour` giữ 8000.

| Thời gian in | Phí |
|---|---|
| 30' | 0đ |
| 31' | 8.000đ |
| 60' | 8.000đ |
| 61' | 16.000đ |
| 120' | 16.000đ |
| 121' | 24.000đ |

Chấp nhận việc giá nhảy từ 0 lên 8.000đ ở phút 31: đổi lại công thức đơn giản, dễ giải thích với khách. Sửa comment trong config cho khớp.

### 3. Mức tối thiểu

- `minimumOrder: 30000` (từ 20000).
- Đơn nhiều món: mức tối thiểu = `minimumOrder + (số món − 1) × perItemFee`. Ví dụ: 1 món 30k, 2 món 33,5k, 3 món 37k.
- Bỏ `combinedMinimumOrder`.

**Lý do:** phí theo món đang được cộng trước khi so với mức tối thiểu. Với mức tối thiểu cố định, các món nhỏ bị "nuốt" phí theo món.

Không đổi: `layerQuality`, `safetyMargin`, `rangePercent`, `roundTo`, `perItemFee` (3500).

### 4. Nhãn khai trương

- **Nội dung:** "Giá khai trương – áp dụng đến hết 31/01/2027".
- **Vị trí:** hiện một dòng nhỏ trong `QuoteResult`, ngay dưới khoảng giá, chỉ khi có giá. Vật liệu chỉ nhận tư vấn thì không hiện.
- **Cấu hình:** đặt trong `pricingConfig.ts`, ví dụ `promo = { label, endsAt: '2027-01-31' }`, để Trung đổi chữ hoặc ngày mà không phải sửa code giao diện.
- **Tự ẩn:** hết ngày 31/01/2027 theo giờ Việt Nam (UTC+7) thì nhãn tự ẩn.
- **Kiểu chữ:** theo kiểu dòng phụ sẵn có trong `QuoteResult` (chữ 13px, màu `text-slate`). Giao diện không đổi gì khác.

## Các cách đã cân nhắc

**Phí giờ in:**
- (a) Trừ 30' miễn phí rồi tính block 30' làm tròn xuống, theo tài liệu gốc. Cách này giảm thu với đơn in dài.
- (b) Tính theo phút như hiện tại. Cách này có bậc nhảy nhỏ ở phút 31.
- (c) **Làm tròn lên theo giờ — Trung chọn.**

**Mức tối thiểu đơn nhiều món:**
- (a) Gộp chung một mức 30k. Đơn giản, nhưng phí theo món vẫn bị nuốt.
- (b) **Mức tối thiểu tăng theo số món — chọn.**

## Test

- `pricingConfig.test.ts`: PLA 590, TPU null/contactOnly, `minimumOrder` 30000, không còn `combinedMinimumOrder`.
- `pricing.test.ts`: phí giờ in ở các mốc 30', 31', 60', 61', 120'; mức tối thiểu cho 1, 2, 3 món.
- `QuoteResult.test.tsx`: nhãn hiện trước hạn, ẩn sau 31/01/2027; không hiện khi vật liệu chỉ nhận tư vấn.
- `QuoteResult.test.tsx`, `OrderForm.test.tsx`, `orderPayload.test.ts` và các test khác: sửa số nếu phụ thuộc giá cũ.
- Chạy toàn bộ test và build trước khi commit.

## Để người làm tự quyết

Cách đặt tên và tổ chức test. Cách sửa các số kỳ vọng trong những test phụ thuộc giá.
