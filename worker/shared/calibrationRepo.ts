// Truy cập D1 cho hệ số hiệu chỉnh và danh sách đơn mẫu hiệu chỉnh.
import type {
  CalibrationMaterial,
  CalibrationSampleInput,
  CalibrationSetting,
} from '../../src/shared/calibration.ts'

export async function listCalibrationSettings(db: D1Database): Promise<CalibrationSetting[]> {
  const { results } = await db
    .prepare(
      `SELECT material, grams_factor AS gramsFactor, hours_factor AS hoursFactor,
              sample_count AS sampleCount, updated_at AS updatedAt, updated_by AS updatedBy
       FROM calibration_settings
       ORDER BY material`,
    )
    .all<CalibrationSetting>()
  return results
}

export async function upsertCalibrationSetting(
  db: D1Database,
  s: CalibrationSetting,
): Promise<CalibrationSetting> {
  await db
    .prepare(
      `INSERT INTO calibration_settings (material, grams_factor, hours_factor, sample_count, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(material) DO UPDATE SET
         grams_factor = excluded.grams_factor,
         hours_factor = excluded.hours_factor,
         sample_count = excluded.sample_count,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    )
    .bind(s.material, s.gramsFactor, s.hoursFactor, s.sampleCount, s.updatedAt, s.updatedBy)
    .run()
  return s
}

export async function deleteCalibrationSetting(
  db: D1Database,
  material: CalibrationMaterial,
): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM calibration_settings WHERE material = ?')
    .bind(material)
    .run()
  return (res.meta.changes ?? 0) > 0
}

export async function setOrderCalibrationExcluded(
  db: D1Database,
  code: string,
  excluded: boolean,
): Promise<{ before: boolean; after: boolean } | null> {
  const row = await db
    .prepare('SELECT calibration_excluded AS calibrationExcluded FROM orders WHERE code = ?')
    .bind(code)
    .first<{ calibrationExcluded: number }>()
  if (!row) return null
  await db
    .prepare('UPDATE orders SET calibration_excluded = ? WHERE code = ?')
    .bind(excluded ? 1 : 0, code)
    .run()
  return { before: row.calibrationExcluded === 1, after: excluded }
}

function positiveNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

interface RawSampleRow {
  code: string
  createdAt: string
  settings: string | null
  estimate: string | null
  finalGrams: number
  finalHours: number
  calibrationExcluded: number
}

// Lấy tối đa `limitPerMaterial` đơn mới nhất cho MỖI loại nhựa (spec §3.2: cửa sổ theo từng nhóm),
// để nhựa ít đơn (PETG) không bị nhựa nhiều đơn (PLA) đẩy ra khỏi mẫu. Nhóm ALL dùng hợp của các cửa sổ:
// N đơn mới nhất chung luôn nằm trong hợp các N đơn mới nhất của từng loại.
export async function listCalibrationSamples(
  db: D1Database,
  limitPerMaterial = 120,
): Promise<CalibrationSampleInput[]> {
  const { results } = await db
    .prepare(
      `WITH ranked AS (
         SELECT code, created_at AS createdAt, settings, estimate,
                final_grams AS finalGrams, final_hours AS finalHours,
                calibration_excluded AS calibrationExcluded,
                ROW_NUMBER() OVER (
                  PARTITION BY CASE WHEN json_valid(settings) THEN json_extract(settings, '$.material') END
                  ORDER BY created_at DESC, code DESC
                ) AS rn
         FROM orders
         WHERE order_type = 'quote'
           AND status != 'cancelled'
           AND final_grams IS NOT NULL AND final_grams > 0
           AND final_hours IS NOT NULL AND final_hours > 0
           AND estimate IS NOT NULL
       )
       SELECT code, createdAt, settings, estimate, finalGrams, finalHours, calibrationExcluded
       FROM ranked
       WHERE rn <= ?
       ORDER BY createdAt DESC, code DESC`,
    )
    .bind(limitPerMaterial)
    .all<RawSampleRow>()

  const out: CalibrationSampleInput[] = []
  for (const row of results) {
    const est = parseJsonObject(row.estimate)
    if (!est) continue
    // Ưu tiên mốc gốc rawGrams/rawTimeSec; đơn cũ chưa có thì rơi về grams/timeSec.
    const rawGrams = positiveNum(est.rawGrams) ?? positiveNum(est.grams)
    const rawTimeSec = positiveNum(est.rawTimeSec) ?? positiveNum(est.timeSec)
    if (rawGrams === null || rawTimeSec === null) continue
    const settings = parseJsonObject(row.settings)
    const material = typeof settings?.material === 'string' ? settings.material : null
    out.push({
      code: row.code,
      createdAt: row.createdAt,
      material,
      rawGrams,
      rawTimeSec,
      finalGrams: row.finalGrams,
      finalHours: row.finalHours,
      excluded: row.calibrationExcluded === 1,
    })
  }
  return out
}
