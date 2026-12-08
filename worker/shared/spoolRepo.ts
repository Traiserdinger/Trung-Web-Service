// Truy cập D1 cho bảng filament_spools (sổ nhập cuộn nhựa).

export interface SpoolRow {
  id: number
  purchasedAt: string
  colorId: number | null
  colorName: string
  colorHex: string | null
  material: string
  weightGrams: number
  priceVnd: number
  note: string | null
  createdAt: string
}

export interface SpoolInput {
  purchasedAt: string
  colorId: number | null
  colorName: string
  colorHex: string | null
  material: string
  weightGrams: number
  priceVnd: number
  note: string | null
  createdAt: string
}

const SPOOL_COLS = `id, purchased_at AS purchasedAt, color_id AS colorId, color_name AS colorName,
  color_hex AS colorHex, material, weight_grams AS weightGrams, price_vnd AS priceVnd,
  note, created_at AS createdAt`

export async function listSpools(db: D1Database): Promise<SpoolRow[]> {
  const { results } = await db
    .prepare(`SELECT ${SPOOL_COLS} FROM filament_spools ORDER BY purchased_at DESC, id DESC LIMIT 200`)
    .all<SpoolRow>()
  return results
}

export async function sumSpoolsInMonth(db: D1Database, yearMonth: string): Promise<number> {
  const row = await db
    .prepare('SELECT COALESCE(SUM(price_vnd), 0) AS total FROM filament_spools WHERE substr(purchased_at, 1, 7) = ?')
    .bind(yearMonth)
    .first<{ total: number }>()
  return Math.round(row?.total ?? 0)
}

export async function getSpool(db: D1Database, id: number): Promise<SpoolRow | null> {
  return db.prepare(`SELECT ${SPOOL_COLS} FROM filament_spools WHERE id = ?`).bind(id).first<SpoolRow>()
}

export async function insertSpool(db: D1Database, input: SpoolInput): Promise<SpoolRow> {
  const r = await db
    .prepare(
      `INSERT INTO filament_spools
       (purchased_at, color_id, color_name, color_hex, material, weight_grams, price_vnd, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.purchasedAt,
      input.colorId,
      input.colorName,
      input.colorHex,
      input.material,
      input.weightGrams,
      input.priceVnd,
      input.note,
      input.createdAt,
    )
    .run()
  return { id: r.meta.last_row_id, ...input }
}

export async function deleteSpool(db: D1Database, id: number): Promise<boolean> {
  const r = await db.prepare('DELETE FROM filament_spools WHERE id = ?').bind(id).run()
  return (r.meta.changes ?? 0) > 0
}
