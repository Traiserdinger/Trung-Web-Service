// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createFakeD1 } from '../test/fakeD1.ts'
import {
  deleteCalibrationSetting,
  listCalibrationSamples,
  listCalibrationSettings,
  setOrderCalibrationExcluded,
  upsertCalibrationSetting,
} from './calibrationRepo.ts'

async function seedOrder(
  db: D1Database,
  opts: {
    code: string
    createdAt?: string
    orderType?: string
    status?: string
    settings?: string | null
    estimate?: string | null
    finalGrams?: number | null
    finalHours?: number | null
    calibrationExcluded?: number
  },
) {
  await db
    .prepare(
      `INSERT INTO orders (
        code, created_at, order_type, consult_reasons, customer_name, customer_phone,
        customer_email, customer_note, settings, dims, surface_area, volume, scale,
        estimate, color_id, color_name, color_hex, file_name, file_size, file_delivery,
        file_status, drive_url, fingerprint, status, status_updated_at,
        delivery_method, pickup_store, delivery_address,
        final_grams, final_hours, calibration_excluded
      ) VALUES (
        ?, ?, ?, '[]', 'An', '0913014605',
        NULL, NULL, ?, '{"length":10,"width":10,"height":10}',
        600, 1000, 1, ?, 1, 'Đen', '#1f1f1f', 'part.stl', 1000, 'upload',
        'saved', NULL, ?, ?, '2026-12-08T01:00:00.000Z',
        'staff', NULL, '12 Lê Lợi',
        ?, ?, ?
      )`,
    )
    .bind(
      opts.code,
      opts.createdAt ?? '2026-12-08T00:00:00.000Z',
      opts.orderType ?? 'quote',
      opts.settings === undefined ? '{"material":"PLA"}' : opts.settings,
      opts.estimate === undefined ? '{"grams":50,"timeSec":3600}' : opts.estimate,
      'fp-' + opts.code,
      opts.status ?? 'done',
      opts.finalGrams === undefined ? 55 : opts.finalGrams,
      opts.finalHours === undefined ? 1.2 : opts.finalHours,
      opts.calibrationExcluded ?? 0,
    )
    .run()
}

describe('calibrationRepo', () => {
  it('upsert, list, update, and delete calibration settings', async () => {
    const db = createFakeD1()
    expect(await listCalibrationSettings(db)).toEqual([])

    await upsertCalibrationSetting(db, {
      material: 'PLA',
      gramsFactor: 1.1,
      hoursFactor: 1.2,
      sampleCount: 8,
      updatedAt: '2026-12-08T10:00:00.000Z',
      updatedBy: 'trung@example.com',
    })
    await upsertCalibrationSetting(db, {
      material: 'ALL',
      gramsFactor: 1.05,
      hoursFactor: 1.15,
      sampleCount: 12,
      updatedAt: '2026-12-08T09:00:00.000Z',
      updatedBy: 'trung@example.com',
    })

    // Ordered by material (ALL before PLA)
    expect(await listCalibrationSettings(db)).toEqual([
      {
        material: 'ALL',
        gramsFactor: 1.05,
        hoursFactor: 1.15,
        sampleCount: 12,
        updatedAt: '2026-12-08T09:00:00.000Z',
        updatedBy: 'trung@example.com',
      },
      {
        material: 'PLA',
        gramsFactor: 1.1,
        hoursFactor: 1.2,
        sampleCount: 8,
        updatedAt: '2026-12-08T10:00:00.000Z',
        updatedBy: 'trung@example.com',
      },
    ])

    // Upsert overwrites existing row
    await upsertCalibrationSetting(db, {
      material: 'PLA',
      gramsFactor: 1.15,
      hoursFactor: 1.25,
      sampleCount: 10,
      updatedAt: '2026-12-08T11:00:00.000Z',
      updatedBy: 'admin2@example.com',
    })
    const afterUpdate = await listCalibrationSettings(db)
    expect(afterUpdate.find((s) => s.material === 'PLA')).toEqual({
      material: 'PLA',
      gramsFactor: 1.15,
      hoursFactor: 1.25,
      sampleCount: 10,
      updatedAt: '2026-12-08T11:00:00.000Z',
      updatedBy: 'admin2@example.com',
    })

    expect(await deleteCalibrationSetting(db, 'PLA')).toBe(true)
    expect(await deleteCalibrationSetting(db, 'PLA')).toBe(false)
    expect((await listCalibrationSettings(db)).map((s) => s.material)).toEqual(['ALL'])
  })

  it('setOrderCalibrationExcluded returns null for missing order and toggles existing order', async () => {
    const db = createFakeD1()
    expect(await setOrderCalibrationExcluded(db, 'P3D-000000-NONE', true)).toBeNull()

    await seedOrder(db, { code: 'P3D-261208-AAA1' })
    expect(await setOrderCalibrationExcluded(db, 'P3D-261208-AAA1', true)).toEqual({
      before: false,
      after: true,
    })
    expect(await setOrderCalibrationExcluded(db, 'P3D-261208-AAA1', false)).toEqual({
      before: true,
      after: false,
    })
  })

  it('listCalibrationSamples prefers rawGrams/rawTimeSec, falls back to legacy grams/timeSec, and filters invalid rows', async () => {
    const db = createFakeD1()
    // Valid order with rawGrams/rawTimeSec
    await seedOrder(db, {
      code: 'P3D-261208-RAW1',
      createdAt: '2026-12-08T03:00:00.000Z',
      settings: '{"material":"PETG"}',
      estimate: '{"grams":60,"timeSec":4500,"rawGrams":50,"rawTimeSec":3600}',
      finalGrams: 58,
      finalHours: 1.25,
      calibrationExcluded: 1,
    })
    // Valid legacy order without raw fields
    await seedOrder(db, {
      code: 'P3D-261208-LEG1',
      createdAt: '2026-12-08T02:00:00.000Z',
      settings: '{"material":"PLA"}',
      estimate: '{"grams":40,"timeSec":1800}',
      finalGrams: 44,
      finalHours: 0.6,
    })
    // Excluded by SQL filters: cancelled, consult, missing final_grams, null estimate
    await seedOrder(db, { code: 'P3D-261208-CANC', status: 'cancelled' })
    await seedOrder(db, { code: 'P3D-261208-CONS', orderType: 'consult' })
    await seedOrder(db, { code: 'P3D-261208-NOFG', finalGrams: null })
    await seedOrder(db, { code: 'P3D-261208-NOES', estimate: null })
    // Skipped in JS: malformed JSON or zero raw values
    await seedOrder(db, { code: 'P3D-261208-BADJ', estimate: '{broken' })
    await seedOrder(db, { code: 'P3D-261208-ZERO', estimate: '{"grams":0,"timeSec":3600}' })

    const samples = await listCalibrationSamples(db)
    expect(samples).toEqual([
      {
        code: 'P3D-261208-RAW1',
        createdAt: '2026-12-08T03:00:00.000Z',
        material: 'PETG',
        rawGrams: 50,
        rawTimeSec: 3600,
        finalGrams: 58,
        finalHours: 1.25,
        excluded: true,
      },
      {
        code: 'P3D-261208-LEG1',
        createdAt: '2026-12-08T02:00:00.000Z',
        material: 'PLA',
        rawGrams: 40,
        rawTimeSec: 1800,
        finalGrams: 44,
        finalHours: 0.6,
        excluded: false,
      },
    ])
  })

  it('listCalibrationSamples giữ cửa sổ mẫu riêng cho từng loại nhựa (không bị nhựa khác đẩy ra)', async () => {
    const db = createFakeD1()
    for (let i = 0; i < 8; i++) {
      await seedOrder(db, {
        code: `P3D-261001-PET${i}`,
        createdAt: `2026-10-0${i + 1}T00:00:00.000Z`,
        settings: '{"material":"PETG"}',
      })
    }
    for (let i = 0; i < 130; i++) {
      await seedOrder(db, {
        code: `P3D-261101-P${String(i).padStart(3, '0')}`,
        createdAt: new Date(Date.UTC(2026, 10, 1) + i * 3_600_000).toISOString(),
      })
    }
    // settings hỏng không được làm lỗi truy vấn
    await seedOrder(db, { code: 'P3D-261208-BADS', settings: '{broken' })

    const samples = await listCalibrationSamples(db)
    expect(samples.filter((s) => s.material === 'PETG')).toHaveLength(8)
    expect(samples.filter((s) => s.material === 'PLA')).toHaveLength(120)
    expect(samples.some((s) => s.code === 'P3D-261208-BADS')).toBe(true)
    // vẫn sắp mới nhất trước
    const times = samples.map((s) => s.createdAt)
    expect([...times].sort().reverse()).toEqual(times)
  })
})
