import { describe, expect, it } from 'vitest'
import {
  CALIBRATION_FACTOR_MAX,
  CALIBRATION_FACTOR_MIN,
  CALIBRATION_MATERIALS,
  CALIBRATION_MAX_SAMPLES,
  CALIBRATION_MIN_SAMPLES,
  CALIBRATION_OUTLIER_MAX,
  CALIBRATION_OUTLIER_MIN,
  applyCalibration,
  clampFactor,
  computeCalibrationReport,
  median,
  resolveCalibrationFactor,
  type CalibrationSampleInput,
  type CalibrationSetting,
} from './calibration.ts'

function makeSample(over: Partial<CalibrationSampleInput> = {}): CalibrationSampleInput {
  return {
    code: 'P3D-261208-0001',
    createdAt: '2026-12-08T00:00:00.000Z',
    material: 'PLA',
    rawGrams: 100,
    rawTimeSec: 3600,
    finalGrams: 110,
    finalHours: 1.2,
    excluded: false,
    ...over,
  }
}

describe('calibration constants & primitives', () => {
  it('xuất đủ hằng số đúng giá trị spec', () => {
    expect(CALIBRATION_MATERIALS).toEqual(['ALL', 'PLA', 'PETG'])
    expect(CALIBRATION_MIN_SAMPLES).toBe(5)
    expect(CALIBRATION_MAX_SAMPLES).toBe(40)
    expect(CALIBRATION_OUTLIER_MIN).toBe(0.4)
    expect(CALIBRATION_OUTLIER_MAX).toBe(2.5)
    expect(CALIBRATION_FACTOR_MIN).toBe(0.65)
    expect(CALIBRATION_FACTOR_MAX).toBe(1.65)
  })

  it('median tính đúng cho mảng lẻ, chẵn và không đột biến mảng gốc', () => {
    const odd = [3, 1, 2]
    expect(median(odd)).toBe(2)
    expect(odd).toEqual([3, 1, 2])
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([1.25])).toBe(1.25)
  })

  it('clampFactor chặn biên [0.65, 1.65] và làm tròn 2 chữ số thập phân', () => {
    expect(clampFactor(0.2)).toBe(0.65)
    expect(clampFactor(2.4)).toBe(1.65)
    expect(clampFactor(1.126)).toBe(1.13)
    expect(clampFactor(1.124)).toBe(1.12)
    expect(clampFactor(0.65)).toBe(0.65)
    expect(clampFactor(1.65)).toBe(1.65)
  })

  it('applyCalibration chỉ nhân grams và timeSec, giữ nguyên các trường khác', () => {
    const est = { grams: 50, timeSec: 3600, layers: 200, plates: 2 }
    const out = applyCalibration(est, { grams: 1.1, hours: 1.25 })
    expect(out.grams).toBeCloseTo(55, 10)
    expect(out.timeSec).toBeCloseTo(4500, 10)
    expect(out.layers).toBe(200)
    expect(out.plates).toBe(2)
    expect(est.grams).toBe(50)
  })
})

describe('resolveCalibrationFactor', () => {
  it('ưu tiên hệ số riêng của PLA/PETG, thiếu thì kế thừa ALL, không có gì thì 1.00', () => {
    const both = { ALL: { grams: 1.1, hours: 1.2 }, PLA: { grams: 1.05, hours: 1.15 } }
    expect(resolveCalibrationFactor(both, 'PLA')).toEqual({
      factor: { grams: 1.05, hours: 1.15 },
      inheritedFrom: null,
    })
    expect(resolveCalibrationFactor(both, 'PETG')).toEqual({
      factor: { grams: 1.1, hours: 1.2 },
      inheritedFrom: 'ALL',
    })
    expect(resolveCalibrationFactor(both, 'ALL')).toEqual({
      factor: { grams: 1.1, hours: 1.2 },
      inheritedFrom: null,
    })
    expect(resolveCalibrationFactor({}, 'PLA')).toEqual({
      factor: { grams: 1, hours: 1 },
      inheritedFrom: null,
    })
    expect(resolveCalibrationFactor({ PLA: { grams: 1.05, hours: 1.15 } }, 'PETG')).toEqual({
      factor: { grams: 1, hours: 1 },
      inheritedFrom: null,
    })
  })
})

describe('computeCalibrationReport', () => {
  it('dưới 5 mẫu hợp lệ → proposed null, canApply false, vẫn tính currentMape nếu có mẫu hợp lệ', () => {
    const samples = Array.from({ length: 4 }, (_, i) =>
      makeSample({ code: `P3D-${i}`, finalGrams: 120, finalHours: 1.25 }),
    )
    const report = computeCalibrationReport(samples, [])
    expect(report.groups.ALL.validCount).toBe(4)
    expect(report.groups.ALL.proposed).toBeNull()
    expect(report.groups.ALL.proposedMape).toBeNull()
    expect(report.groups.ALL.canApply).toBe(false)
    // |100*1 - 120| / 120 * 100 = 16.666... -> 16.7; |1*1 - 1.25| / 1.25 * 100 = 20
    expect(report.groups.ALL.currentMape).toEqual({ grams: 16.7, hours: 20 })
    expect(report.groups.PETG.validCount).toBe(0)
    expect(report.groups.PETG.currentMape).toBeNull()
  })

  it('lọc ngoại lệ ngoài [0.4, 2.5] và mẫu bị loại tay (excluded)', () => {
    const samples: CalibrationSampleInput[] = [
      makeSample({ code: 'OK-1', finalGrams: 110, finalHours: 1.2 }),
      makeSample({ code: 'OK-2', finalGrams: 40, finalHours: 0.4 }), // đúng biên 0.4 -> hợp lệ
      makeSample({ code: 'OK-3', finalGrams: 250, finalHours: 2.5 }), // đúng biên 2.5 -> hợp lệ
      makeSample({ code: 'OUT-LOW-G', finalGrams: 39, finalHours: 1.0 }),
      makeSample({ code: 'OUT-HIGH-H', finalGrams: 100, finalHours: 2.51 }),
      makeSample({ code: 'EXCL', finalGrams: 110, finalHours: 1.2, excluded: true }),
    ]
    const report = computeCalibrationReport(samples, [])
    const byCode = Object.fromEntries(report.samples.map((s) => [s.code, s]))
    expect(byCode['OK-1'].valid).toBe(true)
    expect(byCode['OK-2'].valid).toBe(true)
    expect(byCode['OK-3'].valid).toBe(true)
    expect(byCode['OUT-LOW-G'].outlier).toBe(true)
    expect(byCode['OUT-LOW-G'].valid).toBe(false)
    expect(byCode['OUT-HIGH-H'].outlier).toBe(true)
    expect(byCode['OUT-HIGH-H'].valid).toBe(false)
    expect(byCode['EXCL'].excluded).toBe(true)
    expect(byCode['EXCL'].valid).toBe(false)

    expect(report.groups.ALL.totalCount).toBe(6)
    expect(report.groups.ALL.validCount).toBe(3)
    expect(report.groups.ALL.outlierCount).toBe(2)
    expect(report.groups.ALL.excludedCount).toBe(1)
  })

  it('đủ 5 mẫu hợp lệ → tính trung vị, chặn biên [0.65, 1.65], so sánh currentMape vs proposedMape, bật canApply', () => {
    const ratiosG = [1.1, 1.2, 1.2, 1.3, 1.8] // median = 1.2
    const ratiosH = [1.8, 1.9, 2.0, 2.1, 2.2] // median = 2.0 -> clamp 1.65
    const samples = ratiosG.map((g, i) =>
      makeSample({
        code: `S-${i}`,
        material: 'PLA',
        rawGrams: 100,
        rawTimeSec: 3600,
        finalGrams: 100 * g,
        finalHours: ratiosH[i],
      }),
    )
    const report = computeCalibrationReport(samples, [])
    const pla = report.groups.PLA
    expect(pla.validCount).toBe(5)
    expect(pla.proposed).toEqual({ grams: 1.2, hours: 1.65 })
    expect(pla.canApply).toBe(true)
    expect(pla.currentMape).not.toBeNull()
    expect(pla.proposedMape).not.toBeNull()
    expect(pla.proposedMape!.grams).toBeLessThan(pla.currentMape!.grams)
    expect(pla.proposedMape!.hours).toBeLessThan(pla.currentMape!.hours)
  })

  it('giới hạn cửa sổ tối đa 40 mẫu hợp lệ mới nhất cho median và MAPE', () => {
    // 40 mẫu mới nhất có tỉ lệ 1.2, 20 mẫu cũ hơn có tỉ lệ 1.5
    const newest = Array.from({ length: 40 }, (_, i) =>
      makeSample({ code: `NEW-${i}`, finalGrams: 120, finalHours: 1.2 }),
    )
    const older = Array.from({ length: 20 }, (_, i) =>
      makeSample({ code: `OLD-${i}`, finalGrams: 150, finalHours: 1.5 }),
    )
    const report = computeCalibrationReport([...newest, ...older], [])
    expect(report.groups.ALL.totalCount).toBe(60)
    expect(report.groups.ALL.validCount).toBe(40)
    expect(report.groups.ALL.proposed).toEqual({ grams: 1.2, hours: 1.2 })
    expect(report.groups.ALL.proposedMape).toEqual({ grams: 0, hours: 0 })
  })

  it('PLA/PETG kế thừa ALL khi chưa có dòng riêng và canApply = false khi proposed trùng effective', () => {
    const samples = Array.from({ length: 5 }, (_, i) =>
      makeSample({ code: `P-${i}`, material: 'PLA', finalGrams: 120, finalHours: 1.3 }),
    )
    const settings: CalibrationSetting[] = [
      {
        material: 'ALL',
        gramsFactor: 1.2,
        hoursFactor: 1.3,
        sampleCount: 5,
        updatedAt: '2026-12-08T08:00:00.000Z',
        updatedBy: 'trung@x.com',
      },
    ]
    const report = computeCalibrationReport(samples, settings)
    expect(report.groups.ALL.ownSetting).toEqual(settings[0])
    expect(report.groups.ALL.inheritedFrom).toBeNull()
    expect(report.groups.ALL.canApply).toBe(false)

    expect(report.groups.PLA.ownSetting).toBeNull()
    expect(report.groups.PLA.effective).toEqual({ grams: 1.2, hours: 1.3 })
    expect(report.groups.PLA.inheritedFrom).toBe('ALL')
    expect(report.groups.PLA.proposed).toEqual({ grams: 1.2, hours: 1.3 })
    expect(report.groups.PLA.canApply).toBe(false)
  })
})
