import { CALIBRATION_MATERIALS, type CalibrationFactors } from '../shared/calibration'

function isValidFactor(v: unknown): v is { grams: number; hours: number } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const f = v as Record<string, unknown>
  return (
    typeof f.grams === 'number' &&
    Number.isFinite(f.grams) &&
    f.grams > 0 &&
    typeof f.hours === 'number' &&
    Number.isFinite(f.hours) &&
    f.hours > 0
  )
}

/** Lấy hệ số hiệu chỉnh báo giá. Lỗi mạng hoặc phản hồi không hợp lệ thì im lặng dùng mặc định 1.00. */
export async function fetchCalibration(fetchFn: typeof fetch = fetch): Promise<CalibrationFactors> {
  try {
    const res = await fetchFn('/api/calibration')
    if (!res.ok) return {}
    const data = (await res.json()) as { ok?: unknown; factors?: Record<string, unknown> }
    if (data.ok !== true || !data.factors || typeof data.factors !== 'object' || Array.isArray(data.factors)) {
      return {}
    }
    const out: CalibrationFactors = {}
    for (const mat of CALIBRATION_MATERIALS) {
      const f = data.factors[mat]
      if (isValidFactor(f)) {
        out[mat] = { grams: f.grams, hours: f.hours }
      }
    }
    return out
  } catch {
    return {}
  }
}
