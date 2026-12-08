// Thuật toán hiệu chỉnh dự đoán gram và giờ in (thuần TypeScript, dùng chung cho Worker và UI).

export const CALIBRATION_MATERIALS = ['ALL', 'PLA', 'PETG'] as const
export const CALIBRATION_MIN_SAMPLES = 5
export const CALIBRATION_MAX_SAMPLES = 40
export const CALIBRATION_OUTLIER_MIN = 0.4
export const CALIBRATION_OUTLIER_MAX = 2.5
export const CALIBRATION_FACTOR_MIN = 0.65
export const CALIBRATION_FACTOR_MAX = 1.65

export type CalibrationMaterial = (typeof CALIBRATION_MATERIALS)[number]

export type CalibrationFactor = {
  grams: number
  hours: number
}

export type CalibrationSetting = {
  material: CalibrationMaterial
  gramsFactor: number
  hoursFactor: number
  sampleCount: number
  updatedAt: string
  updatedBy: string
}

export type CalibrationFactors = Partial<Record<CalibrationMaterial, CalibrationFactor>>

export type CalibrationSampleInput = {
  code: string
  createdAt: string
  material: string | null
  rawGrams: number
  rawTimeSec: number
  finalGrams: number
  finalHours: number
  excluded: boolean
}

export type CalibrationSampleRow = CalibrationSampleInput & {
  rawHours: number
  rGrams: number
  rHours: number
  outlier: boolean
  valid: boolean
}

export type CalibrationGroupSummary = {
  material: CalibrationMaterial
  totalCount: number
  validCount: number
  outlierCount: number
  excludedCount: number
  ownSetting: CalibrationSetting | null
  effective: CalibrationFactor
  inheritedFrom: 'ALL' | null
  proposed: CalibrationFactor | null
  currentMape: { grams: number; hours: number } | null
  proposedMape: { grams: number; hours: number } | null
  canApply: boolean
}

const DEFAULT_FACTOR: CalibrationFactor = { grams: 1, hours: 1 }

// Ưu tiên hệ số riêng của PLA/PETG, thiếu thì kế thừa ALL, không có thì 1.00.
export function resolveCalibrationFactor(
  factors: CalibrationFactors,
  material: string,
): { factor: CalibrationFactor; inheritedFrom: 'ALL' | null } {
  if ((material === 'PLA' || material === 'PETG') && factors[material]) {
    return { factor: factors[material], inheritedFrom: null }
  }
  if (factors.ALL) {
    return { factor: factors.ALL, inheritedFrom: material === 'ALL' ? null : 'ALL' }
  }
  return { factor: { ...DEFAULT_FACTOR }, inheritedFrom: null }
}

// Chỉ nhân phần gram và thời gian in, giữ nguyên các thuộc tính hình học/bàn in khác.
export function applyCalibration<T extends { grams: number; timeSec: number }>(
  est: T,
  factor: CalibrationFactor,
): T {
  return {
    ...est,
    grams: est.grams * factor.grams,
    timeSec: est.timeSec * factor.hours,
  }
}

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Chặn hệ số trong [0.65, 1.65] và làm tròn 2 chữ số thập phân.
export function clampFactor(x: number): number {
  const clamped = Math.min(CALIBRATION_FACTOR_MAX, Math.max(CALIBRATION_FACTOR_MIN, x))
  return Math.round(clamped * 100) / 100
}

function round1(x: number): number {
  return Math.round(x * 10) / 10
}

function computeMape(
  valid: CalibrationSampleRow[],
  factor: CalibrationFactor,
): { grams: number; hours: number } {
  let sumG = 0
  let sumH = 0
  for (const s of valid) {
    sumG += Math.abs((s.rawGrams * factor.grams - s.finalGrams) / s.finalGrams) * 100
    sumH += Math.abs((s.rawHours * factor.hours - s.finalHours) / s.finalHours) * 100
  }
  return {
    grams: round1(sumG / valid.length),
    hours: round1(sumH / valid.length),
  }
}

// Tổng hợp báo cáo hiệu chỉnh cho 3 nhóm ALL / PLA / PETG từ danh sách mẫu mới nhất trước.
export function computeCalibrationReport(
  samples: CalibrationSampleInput[],
  settings: CalibrationSetting[],
): {
  groups: Record<CalibrationMaterial, CalibrationGroupSummary>
  samples: CalibrationSampleRow[]
} {
  const sampleRows: CalibrationSampleRow[] = samples.map((s) => {
    const rawHours = s.rawTimeSec / 3600
    const rGrams = s.finalGrams / s.rawGrams
    const rHours = s.finalHours / rawHours
    const outlier =
      rGrams < CALIBRATION_OUTLIER_MIN ||
      rGrams > CALIBRATION_OUTLIER_MAX ||
      rHours < CALIBRATION_OUTLIER_MIN ||
      rHours > CALIBRATION_OUTLIER_MAX
    const valid = !s.excluded && !outlier
    return { ...s, rawHours, rGrams, rHours, outlier, valid }
  })

  const settingByMaterial = new Map<CalibrationMaterial, CalibrationSetting>()
  for (const st of settings) settingByMaterial.set(st.material, st)

  const factors: CalibrationFactors = {}
  for (const st of settings) {
    factors[st.material] = { grams: st.gramsFactor, hours: st.hoursFactor }
  }

  const groups = {} as Record<CalibrationMaterial, CalibrationGroupSummary>
  for (const mat of CALIBRATION_MATERIALS) {
    const groupSamples = mat === 'ALL' ? sampleRows : sampleRows.filter((s) => s.material === mat)
    const excludedCount = groupSamples.filter((s) => s.excluded).length
    const outlierCount = groupSamples.filter((s) => !s.excluded && s.outlier).length
    const validSamples = groupSamples.filter((s) => s.valid).slice(0, CALIBRATION_MAX_SAMPLES)

    const ownSetting = settingByMaterial.get(mat) ?? null
    const { factor: effective, inheritedFrom } = resolveCalibrationFactor(factors, mat)

    const currentMape = validSamples.length > 0 ? computeMape(validSamples, effective) : null
    let proposed: CalibrationFactor | null = null
    let proposedMape: { grams: number; hours: number } | null = null
    let canApply = false

    if (validSamples.length >= CALIBRATION_MIN_SAMPLES) {
      proposed = {
        grams: clampFactor(median(validSamples.map((s) => s.rGrams))),
        hours: clampFactor(median(validSamples.map((s) => s.rHours))),
      }
      proposedMape = computeMape(validSamples, proposed)
      canApply = proposed.grams !== effective.grams || proposed.hours !== effective.hours
    }

    groups[mat] = {
      material: mat,
      totalCount: groupSamples.length,
      validCount: validSamples.length,
      outlierCount,
      excludedCount,
      ownSetting,
      effective,
      inheritedFrom,
      proposed,
      currentMape,
      proposedMape,
      canApply,
    }
  }

  return { groups, samples: sampleRows }
}
