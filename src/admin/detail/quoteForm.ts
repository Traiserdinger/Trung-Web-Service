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

/** Parse tổng tiền VNĐ: chấp nhận chữ số thuần ("150000") hoặc nhóm hàng nghìn ("150.000", "150,000", "150 000"). */
export function parseVndTotal(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (!/^\d+$/.test(s) && !/^\d{1,3}([.,\s]\d{3})+$/.test(s)) return null
  const n = Number(s.replace(/[.,\s]/g, ''))
  return Number.isSafeInteger(n) ? n : null
}

export const QUOTE_HOURS_MAX = 10_000

/** Parse số giờ in (chấp nhận dấu phẩy thập phân kiểu VN) và kiểm tra 0 < hours ≤ 10.000. */
export function validateHours(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const s = raw.trim()
  const hours = Number(s.replace(',', '.'))
  if (!s || !Number.isFinite(hours) || hours <= 0 || hours > QUOTE_HOURS_MAX) {
    return { ok: false, error: 'Thời gian in phải lớn hơn 0 và không quá 10.000 giờ' }
  }
  return { ok: true, value: hours }
}

/** Định dạng số giờ để điền sẵn vào ô nhập theo kiểu Việt (vd: 4.5 -> "4,5"). */
export function formatHoursInput(hours: number | null | undefined): string {
  return hours != null && hours > 0 ? String(hours).replace('.', ',') : ''
}

/** Kiểm tra hợp lệ 4 ô thông số chốt phía client trước khi gửi server. */
export function validateQuote(d: QuoteDraft): { ok: true; value: FinalQuoteInput } | { ok: false; error: string } {
  const total = parseVndTotal(d.total)
  if (total === null || total < 1000 || total > 1_000_000_000) {
    return { ok: false, error: 'Tổng tiền chốt phải là số nguyên từ 1.000đ đến 1.000.000.000đ.' }
  }
  const grams = Number(d.grams.trim().replace(',', '.'))
  if (!d.grams.trim() || !Number.isFinite(grams) || grams <= 0 || grams > 100_000) {
    return { ok: false, error: 'Số gram nhựa phải là số lớn hơn 0 và không quá 100.000g.' }
  }
  const hoursCheck = validateHours(d.hours)
  if (!hoursCheck.ok) return hoursCheck
  const materialColor = d.materialColor.trim()
  if (!materialColor || materialColor.length > 120) {
    return { ok: false, error: 'Vui lòng nhập loại nhựa và màu (tối đa 120 ký tự).' }
  }
  return { ok: true, value: { total, grams, hours: hoursCheck.value, materialColor } }
}
