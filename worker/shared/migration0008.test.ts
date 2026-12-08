// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyMigration, createFakeD1 } from '../test/fakeD1.ts'

async function insertOrder(db: D1Database, code: string) {
  await db
    .prepare(
      `INSERT INTO orders (
        code, created_at, order_type, consult_reasons, customer_name, customer_phone,
        customer_email, customer_note, settings, dims, surface_area, volume, scale,
        estimate, color_id, color_name, color_hex, file_name, file_size, file_delivery,
        file_status, drive_url, fingerprint, status, status_updated_at,
        delivery_method, pickup_store, delivery_address
      ) VALUES (
        ?, '2026-12-08T00:00:00.000Z', 'quote', '[]', 'Nguyễn Văn A', '0913014605',
        'a@example.com', NULL, '{"material":"PLA"}', '{"x":10,"y":20,"z":30}',
        100, 40, 1.0, '{"grams":50,"timeSec":3600}', 1, 'Đen', '#1f1f1f', 'part.stl', 1024,
        'upload', 'saved', NULL, 'fp-1', 'done', '2026-12-08T01:00:00.000Z',
        'staff', NULL, NULL
      )`,
    )
    .bind(code)
    .run()
}

describe('migration 0008', () => {
  it('thêm orders.calibration_excluded mặc định 0 cho cả đơn cũ lẫn đơn mới', async () => {
    const db = createFakeD1({ upTo: '0007' })
    await insertOrder(db, 'P3D-261208-OLD1')

    applyMigration(db, '0008')

    const oldRow = await db
      .prepare('SELECT calibration_excluded FROM orders WHERE code = ?')
      .bind('P3D-261208-OLD1')
      .first<{ calibration_excluded: number }>()
    expect(oldRow).toEqual({ calibration_excluded: 0 })

    await insertOrder(db, 'P3D-261208-NEW1')
    const newRow = await db
      .prepare('SELECT calibration_excluded FROM orders WHERE code = ?')
      .bind('P3D-261208-NEW1')
      .first<{ calibration_excluded: number }>()
    expect(newRow).toEqual({ calibration_excluded: 0 })

    await db.prepare('UPDATE orders SET calibration_excluded = 1 WHERE code = ?').bind('P3D-261208-NEW1').run()
    const updated = await db
      .prepare('SELECT calibration_excluded FROM orders WHERE code = ?')
      .bind('P3D-261208-NEW1')
      .first<{ calibration_excluded: number }>()
    expect(updated).toEqual({ calibration_excluded: 1 })
  })

  it('tạo bảng calibration_settings nhận ALL / PLA / PETG và chặn loại nhựa lạ', async () => {
    const db = createFakeD1({ upTo: '0007' })
    applyMigration(db, '0008')

    for (const mat of ['ALL', 'PLA', 'PETG']) {
      await db
        .prepare(
          `INSERT INTO calibration_settings (material, grams_factor, hours_factor, sample_count, updated_at, updated_by)
           VALUES (?, 1.12, 1.25, 10, '2026-12-08T09:00:00.000Z', 'trung@x.com')`,
        )
        .bind(mat)
        .run()
    }

    const rows = (
      await db.prepare('SELECT * FROM calibration_settings ORDER BY material').all<Record<string, unknown>>()
    ).results
    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({
      material: 'ALL',
      grams_factor: 1.12,
      hours_factor: 1.25,
      sample_count: 10,
      updated_at: '2026-12-08T09:00:00.000Z',
      updated_by: 'trung@x.com',
    })

    await expect(
      db
        .prepare(
          `INSERT INTO calibration_settings (material, updated_at, updated_by)
           VALUES ('ABS', '2026-12-08T09:00:00.000Z', 'trung@x.com')`,
        )
        .run(),
    ).rejects.toThrow()
  })
})
