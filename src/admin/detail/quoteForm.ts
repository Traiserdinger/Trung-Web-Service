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
    grams: formatDecimalInput(grams),
    hours: formatDecimalInput(hours),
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

/**
 * Parse số thập phân kiểu Việt: dấu phẩy là thập phân, dấu chấm/khoảng trắng nhóm hàng nghìn.
 * "42,5" → 42.5 · "1.500" → 1500 · "1.234,5" → 1234.5 · "1500" → 1500 · "42.5" → 42.5 (chấm lẻ không đủ 3 số = thập phân).
 */
export function parseVnDecimal(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '.')
  if (!s) return null
  let norm: string
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) norm = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d+([.,]\d+)?$/.test(s)) norm = s.replace(',', '.')
  else return null
  const n = Number(norm)
  return Number.isFinite(n) ? n : null
}

/** Định dạng số để điền sẵn vào ô nhập theo kiểu Việt (vd: 12.345 -> "12,345"), để parse lại không bị hiểu là hàng nghìn. */
function formatDecimalInput(n: number | null | undefined): string {
  return n != null && Number.isFinite(n) ? String(n).replace('.', ',') : ''
}

export const QUOTE_GRAMS_MAX = 100_000
export const QUOTE_HOURS_MAX = 10_000

/** Parse số giờ in (chấp nhận dấu phẩy thập phân kiểu VN) và kiểm tra 0 < hours ≤ 10.000. */
export function validateHours(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const hours = parseVnDecimal(raw)
  if (hours === null || hours <= 0 || hours > QUOTE_HOURS_MAX) {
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
  if (!d.grams.trim()) return { ok: false, error: 'Vui lòng nhập số gram nhựa.' }
  const grams = parseVnDecimal(d.grams)
  if (grams === null) {
    return { ok: false, error: 'Số gram nhựa không đúng định dạng (vd: 42,5 hoặc 1.500).' }
  }
  if (grams <= 0 || grams > QUOTE_GRAMS_MAX) {
    return { ok: false, error: 'Số gram nhựa phải lớn hơn 0 và không quá 100.000g (100kg).' }
  }
  const hoursCheck = validateHours(d.hours)
  if (!hoursCheck.ok) return hoursCheck
  const materialColor = d.materialColor.trim()
  if (!materialColor || materialColor.length > 120) {
    return { ok: false, error: 'Vui lòng nhập loại nhựa và màu (tối đa 120 ký tự).' }
  }
  return { ok: true, value: { total, grams, hours: hoursCheck.value, materialColor } }
}
