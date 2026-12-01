# Cập nhật bảng giá in 3D – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đổi giá nhựa, công thức phí giờ in và mức tối thiểu đơn hàng. Thêm nhãn "Giá khai trương" tự ẩn sau 31/01/2027.

**Architecture:**
- Giá và luật tính nằm trong `src/config/pricingConfig.ts`.
- Công thức nằm trong `src/utils/pricing.ts`.
- Giao diện chỉ đổi ở `QuoteResult.tsx`: thêm nhãn khai trương và câu lý do tư vấn cho TPU.
- Server không tính lại giá, nên không phải sửa worker.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, Vite.

**Spec:** `docs/superpowers/specs/2026-12-01-pricing-update-design.md`

## Global Constraints

- PETG 450 đ/g. PLA 590 đ/g. TPU `pricePerGram: null`, `contactOnly: true`. ABS giữ nguyên. Vật liệu mặc định vẫn là PETG.
- Phí giờ in: `minutes <= 30` → 0. Ngược lại → `Math.ceil(minutes / 60) * 8000`.
- `minimumOrder: 30000`. Mức tối thiểu cho đơn n món = `30000 + (n − 1) × 3500`. Bỏ `combinedMinimumOrder`.
- Giữ nguyên: `layerQuality`, `safetyMargin` 1.05, `rangePercent` 20, `roundTo` 1000, `perItemFee` 3500.
- Chữ nhãn: `Giá khai trương – áp dụng đến hết 31/01/2027`. Nhãn ẩn từ `2027-02-01T00:00:00+07:00`.
- Không thêm bảng phí dịch vụ, phí giao hàng hay ưu đãi khác.
- Comment và chữ hiển thị viết bằng tiếng Việt, theo giọng sẵn có của file.

## Review Focus

1. **TPU đã chọn trước rồi chuyển sang chỉ nhận tư vấn.** Kết quả phải là đơn tư vấn, hiện lý do dễ hiểu, không hiện chữ trơn "TPU". Test nằm ở Task 1.
2. **Mức tối thiểu không chia hết cho 1.000** (2 món = 33.500đ). Giá phải giữ nguyên 33.500đ, không bị làm tròn mất. `rangeLow` không được thấp hơn mức này. Test nằm ở Task 2.
3. **Ranh giới ngày khuyến mãi theo giờ Việt Nam.** Lúc 23:59 ngày 31/01 giờ VN thì vẫn hiện nhãn. Lúc 00:00 ngày 01/02 giờ VN (tức 17:00 UTC ngày 31/01) thì phải ẩn. Test nằm ở Task 3.
4. **Đơn tư vấn hoặc đang xếp bàn thì không hiện nhãn khai trương.** Test nằm ở Task 3.
5. **Mốc phút 60/61.** 60' = 8.000đ, 61' = 16.000đ, không lệch một giờ. Test nằm ở Task 2.

---

### Task 1: Giá nhựa mới, TPU chuyển sang chỉ nhận tư vấn

**Files:**
- Modify: `src/config/pricingConfig.ts` (block `materials`)
- Modify: `src/components/quote/QuoteResult.tsx` (danh sách `consultReasons`)
- Test: `src/config/pricingConfig.test.ts`
- Test: `src/utils/quoteState.test.ts`
- Test: `src/components/quote/QuoteResult.test.tsx`

**Interfaces:**
- Produces: `materials.PLA.pricePerGram === 590`. `materials.TPU` có `pricePerGram: null` và `contactOnly: true`. `computeQuoteState` trả `consultReasons` chứa `'TPU'` khi chọn TPU (hàm này đã xử lý sẵn, không cần sửa).

- [ ] **Step 1: Viết test fail**

`pricingConfig.test.ts`, thêm vào `it('holds the agreed prices…')`:

```ts
expect(materials.PLA.pricePerGram).toBe(590)
expect(materials.TPU).toMatchObject({ pricePerGram: null, contactOnly: true })
```

`quoteState.test.ts`: thêm `it('TPU becomes a consult order with no price')`. Dựng giống test ABS sẵn có nhưng dùng `material: 'TPU'`, rồi kiểm tra:
- `orderType === 'consult'`
- `consultReasons` chứa `'TPU'`
- `price === null`

`QuoteResult.test.tsx`: thêm `it('explains the TPU consult reason')`. Render với `orderType: 'consult'` và `consultReasons: ['TPU']`, rồi kiểm tra:
- `screen.getByText('TPU: vật liệu dẻo, cần tư vấn trước khi in')`

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run src/config/pricingConfig.test.ts src/utils/quoteState.test.ts src/components/quote/QuoteResult.test.tsx`

Expected: 3 test mới FAIL.

- [ ] **Step 3: Sửa code**

- `pricingConfig.ts`:
  - PLA đổi `pricePerGram: 590`, bỏ comment "tạm, chỉnh sau".
  - TPU đổi `pricePerGram: null`, `contactOnly: true`, comment `// nhựa dẻo – chỉ nhận tư vấn, không báo giá tự động`.
- `QuoteResult.tsx`: đổi biểu thức trong `consultReasons.map` thành tra bảng nhỏ `consultLabels: Record<string, string>`:
  - `ABS` giữ câu cũ.
  - `TPU` → `'TPU: vật liệu dẻo, cần tư vấn trước khi in'`.
  - Không có trong bảng thì hiện `r` như cũ.

- [ ] **Step 4: Chạy lại test**

Run: lệnh ở Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/config/pricingConfig.ts src/config/pricingConfig.test.ts src/utils/quoteState.test.ts src/components/quote/QuoteResult.tsx src/components/quote/QuoteResult.test.tsx
git commit -m "feat(pricing): PLA 590đ/g, TPU chỉ nhận tư vấn"
```

---

### Task 2: Phí giờ in làm tròn theo giờ, mức tối thiểu 30k tăng theo số món

**Files:**
- Modify: `src/config/pricingConfig.ts` (block `pricingRules`)
- Modify: `src/utils/pricing.ts` (`computeTimeFee`, `priceCombined`)
- Test: `src/config/pricingConfig.test.ts`
- Test: `src/utils/pricing.test.ts`
- Test: `src/utils/quoteState.test.ts`
- Test: `src/utils/plateState.test.ts`

**Interfaces:**
- Produces: `computeTimeFee(minutes: number, r?: PricingRules): number`, chữ ký không đổi.
- Produces: `priceCombined(e, m, itemCount, layerHeight?, r?)`, chữ ký không đổi. Mức tối thiểu = `r.minimumOrder + Math.max(0, itemCount - 1) * r.perItemFee`.
- Produces: `PricingRules` không còn `combinedMinimumOrder`.

- [ ] **Step 1: Viết lại test**

`pricingConfig.test.ts`:
- Đổi `minimumOrder: 20000` → `30000`.
- Thêm `expect(pricingRules).not.toHaveProperty('combinedMinimumOrder')`.

`pricing.test.ts`, test `computeTimeFee` đổi tên thành `'is free up to 30 minutes, then 8.000đ per started hour of the whole print'`:

```ts
expect([0, 30, 31, 60, 61, 90, 120, 121].map((m) => computeTimeFee(m))).toEqual([
  0, 0, 8000, 8000, 16000, 16000, 16000, 24000,
])
```

`pricing.test.ts`, test `'shows a 1.000đ step for a 2 g difference'`:
- Đổi khối lượng thành 70 g / 72 g, vẫn `timeSec: 1500`.
- Expected `[33000, 34000]` (31.500 × 1,05 = 33.075; 32.400 × 1,05 = 34.020).

`pricing.test.ts`, test `'small part hits the minimum order'`:
- `total` 30000
- `rangeLow` 30000
- `rangeHigh` 36000

`pricing.test.ts`, đổi tên `'adds per-item fee after margin; minimum grows with item count'`:

```ts
// (18.000 + 2 giờ × 8.000) × 1,05 + 7.000 = 42.700 → 43.000; tối thiểu 3 món = 37.000
const q = priceCombined({ grams: 40, timeSec: 6000 }, materials.PETG, 3)!
expect(q.total).toBe(43000)
expect(q.rangeLow).toBe(37000)
expect(q.rangeHigh).toBe(52000)
expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 2)!.total).toBe(33500)
expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 3)!.total).toBe(37000)
expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 1)!.total).toBe(30000)
expect(priceCombined({ grams: 5, timeSec: 600 }, materials.ABS, 2)).toBeNull()
```

`pricing.test.ts`, test `'applies the shared layer-height tier'`:
- Expected `50000` (34.000 × 1,2 × 1,05 + 7.000 = 49.840 → 50.000).
- Sửa comment cho khớp.

`quoteState.test.ts:29` và `plateState.test.ts:59`: đổi `20000` → `30000`.

Các test `priceQuote` 100 g / 2 giờ và hệ số độ dày lớp giữ nguyên số (phí 2 giờ vẫn 16.000đ).

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run src/config src/utils/pricing.test.ts src/utils/quoteState.test.ts src/utils/plateState.test.ts`

Expected: FAIL ở các test vừa sửa.

- [ ] **Step 3: Sửa code**

- `pricingConfig.ts`:
  - `minimumOrder: 30000`.
  - Xoá `combinedMinimumOrder`.
  - Sửa comment `timeRatePerHour` thành: `In lâu hơn freeMinutes thì tính cả thời gian in, làm tròn lên theo giờ`.
  - Sửa comment `minimumOrder` thành: `Giá tối thiểu 1 món; mỗi món thêm cộng perItemFee vào mức tối thiểu`.
- `pricing.ts`:
  - Trong `computeTimeFee`, đổi dòng trả về thành `Math.ceil(minutes / 60) * r.timeRatePerHour`, sửa doc comment.
  - Trong `priceCombined`, tính `extra = Math.max(0, itemCount - 1) * r.perItemFee`, rồi truyền `r.minimumOrder + extra` làm `minimum` và `extra` làm `extraFee`. Sửa doc comment.

- [ ] **Step 4: Chạy lại test và typecheck**

Run: lệnh ở Step 2, sau đó `npx tsc -b`.

Expected: PASS, không lỗi type (không còn chỗ nào dùng `combinedMinimumOrder`).

- [ ] **Step 5: Commit**

```bash
git add src/config/pricingConfig.ts src/config/pricingConfig.test.ts src/utils/pricing.ts src/utils/pricing.test.ts src/utils/quoteState.test.ts src/utils/plateState.test.ts
git commit -m "feat(pricing): phí giờ in làm tròn theo giờ, tối thiểu 30k tăng theo số món"
```

---

### Task 3: Nhãn "Giá khai trương" tự ẩn sau 31/01/2027

**Files:**
- Modify: `src/config/pricingConfig.ts` (thêm `promo`)
- Modify: `src/utils/pricing.ts` (thêm `isPromoActive`)
- Modify: `src/components/quote/QuoteResult.tsx`
- Test: `src/utils/pricing.test.ts`
- Test: `src/components/quote/QuoteResult.test.tsx`

**Interfaces:**
- Produces: `export const promo = { label: 'Giá khai trương – áp dụng đến hết 31/01/2027', lastDay: '2027-01-31' }` trong `pricingConfig.ts`. Comment ghi: ngày cuối áp dụng, giờ Việt Nam.
- Produces: `isPromoActive(now: Date = new Date(), p: { lastDay: string } = promo): boolean` trong `pricing.ts`. Trả `true` khi `now < 00:00 (+07:00)` của ngày sau `lastDay`. Gợi ý cách tính: `Date.parse(\`${p.lastDay}T00:00:00+07:00\`) + 86_400_000`.
- Produces: `QuoteResult` nhận thêm prop tuỳ chọn `now?: Date` (mặc định `new Date()`) để test được.

- [ ] **Step 1: Viết test fail**

`pricing.test.ts`:

```ts
describe('isPromoActive', () => {
  it('runs through 31/01/2027 Vietnam time', () => {
    expect(isPromoActive(new Date('2026-12-01T00:00:00+07:00'))).toBe(true)
    expect(isPromoActive(new Date('2027-01-31T23:59:00+07:00'))).toBe(true)
    expect(isPromoActive(new Date('2027-01-31T17:00:00Z'))).toBe(false)
    expect(isPromoActive(new Date('2027-03-01T00:00:00+07:00'))).toBe(false)
  })
})
```

`QuoteResult.test.tsx`, dùng fixture `quote` sẵn có:
- `it('shows the opening-price label before it ends')`: render với `now={new Date('2027-01-15T10:00:00+07:00')}`, kiểm tra `getByText('Giá khai trương – áp dụng đến hết 31/01/2027')`.
- `it('hides the opening-price label after it ends')`: render với `now={new Date('2027-02-01T08:00:00+07:00')}`, kiểm tra `queryByText(/Giá khai trương/)` là null.
- `it('no opening-price label on consult or pending')`: render đơn tư vấn và đơn có `pending`, cả hai cùng `now` trước hạn. Kiểm tra `queryByText(/Giá khai trương/)` là null ở cả hai.

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `npx vitest run src/utils/pricing.test.ts src/components/quote/QuoteResult.test.tsx`

Expected: FAIL (chưa có `isPromoActive` hay `promo`).

- [ ] **Step 3: Sửa code**

- Thêm `promo` vào `pricingConfig.ts`.
- Thêm `isPromoActive` vào `pricing.ts`.
- Trong `QuoteResult.tsx`, nhánh `isQuote`, ngay sau khối khoảng giá (trước khối `savings`), chèn:

```tsx
{isPromoActive(now) && <p className="mt-3 text-[13px] leading-[1.55] text-slate">{promo.label}</p>}
```

- [ ] **Step 4: Chạy lại test**

Run: lệnh ở Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/config/pricingConfig.ts src/utils/pricing.ts src/utils/pricing.test.ts src/components/quote/QuoteResult.tsx src/components/quote/QuoteResult.test.tsx
git commit -m "feat(quote): nhãn giá khai trương, tự ẩn sau 31/01/2027"
```

---

### Task 4: Kiểm tra toàn bộ

- [ ] **Step 1:** `npm test`. Expected: toàn bộ PASS. Nếu `OrderForm.test.tsx` hoặc `orderPayload.test.ts` fail vì số liệu giá cũ, sửa số kỳ vọng theo công thức mới rồi commit.
- [ ] **Step 2:** `npm run lint`, sau đó `npm run build`. Expected: không lỗi.
- [ ] **Step 3:** Mở trang báo giá ở dev server. Thả một STL nhỏ vào, kiểm tra:
  - PETG ra 30.000đ, có nhãn khai trương.
  - Chọn TPU thì chuyển sang "Cần tư vấn" kèm câu lý do TPU.
  - Chụp màn hình làm bằng chứng.
