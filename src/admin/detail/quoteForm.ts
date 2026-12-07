import type { FinalQuoteInput, OrderRow } from '../adminApi.ts'
import { num, parseObj } from '../format.ts'

export interface QuoteDraft {
  total: string
  grams: string
  hours: string
  materialColor: string
}

/** Tạo giá trị mặc định cho 4 ô thông số chốt: ưu tiên giá trị đã chốt, fallback tạm tính. */
export function prefillQuote(order: OrderRow): QuoteDraft {
  const est = parseObj(order.estimate)
  const s = parseObj(order.settings)
  const total = order.finalTotal ?? num(est?.total)
  const grams = order.finalGrams ?? num(est?.grams)
  const estHours = num(est?.timeSec) !== null ? Math.round((num(est?.timeSec)! / 3600) * 100) / 100 : null
  const hours = order.finalHours ?? estHours
  const fallbackMatColor = [typeof s?.material === 'string' ? s.material : '', order.colorName ?? ''].filter(Boolean).join(' - ')
  const materialColor = order.finalMaterialColor ?? fallbackMatColor
  return {
    total: total !== null && total !== undefined ? String(total) : '',
    grams: grams !== null && grams !== undefined ? String(grams) : '',
    hours: hours !== null && hours !== undefined ? String(hours) : '',
    materialColor,
  }
}

/** Kiểm tra hợp lệ 4 ô thông số chốt phía client trước khi gửi server. */
export function validateQuote(d: QuoteDraft): { ok: true; value: FinalQuoteInput } | { ok: false; error: string } {
  const total = Number(d.total.trim())
  if (!d.total.trim() || !Number.isInteger(total) || total <= 0) {
    return { ok: false, error: 'Tổng tiền chốt phải là số nguyên lớn hơn 0.' }
  }
  const grams = Number(d.grams.trim().replace(',', '.'))
  if (!d.grams.trim() || !Number.isFinite(grams) || grams <= 0) {
    return { ok: false, error: 'Số gram nhựa phải là số lớn hơn 0.' }
  }
  const hours = Number(d.hours.trim().replace(',', '.'))
  if (!d.hours.trim() || !Number.isFinite(hours) || hours <= 0) {
    return { ok: false, error: 'Số giờ in phải là số lớn hơn 0.' }
  }
  const materialColor = d.materialColor.trim()
  if (!materialColor) {
    return { ok: false, error: 'Vui lòng nhập loại nhựa và màu.' }
  }
  return { ok: true, value: { total, grams, hours, materialColor } }
}
