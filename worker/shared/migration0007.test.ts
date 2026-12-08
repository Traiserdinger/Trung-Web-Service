// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyMigration, createFakeD1, execSql } from '../test/fakeD1.ts'

const BACKFILL_SCRIPT = join(import.meta.dirname, '../../scripts/backfill-0007.sql')

async function insertOrder(
  db: D1Database,
  code: string,
  status: string,
  statusUpdatedAt: string,
  extra: {
    delivery_method?: string
    pickup_store?: string | null
    delivery_address?: string | null
    final_total?: number | null
    final_grams?: number | null
    final_hours?: number | null
    final_material_color?: string | null
  } = {},
) {
  await db
    .prepare(
      `INSERT INTO orders (
        code, created_at, order_type, consult_reasons, customer_name, customer_phone,
        customer_email, customer_note, settings, dims, surface_area, volume, scale,
        estimate, color_id, color_name, color_hex, file_name, file_size, file_delivery,
        file_status, drive_url, fingerprint, status, status_updated_at,
        delivery_method, pickup_store, delivery_address,
        final_total, final_grams, final_hours, final_material_color
      ) VALUES (
        ?, '2026-12-01T00:00:00.000Z', 'quote', '[]', 'Nguyễn Văn A', '0913014605',
        'a@example.com', 'Ghi chú khách', '{"infillPercent":20}', '{"x":10,"y":20,"z":30}',
        120.5, 45.2, 1.0, '{"total":120000}', 1, 'Đen', '#1f1f1f', 'part.stl', 2048,
        'upload', 'saved', 'https://drive.google.com/file/d/1', 'fp-123', ?, ?,
        ?, ?, ?, ?, ?, ?, ?
      )`,
    )
    .bind(
      code,
      status,
      statusUpdatedAt,
      extra.delivery_method ?? 'staff',
      extra.pickup_store ?? null,
      extra.delivery_address ?? null,
      extra.final_total ?? null,
      extra.final_grams ?? null,
      extra.final_hours ?? null,
      extra.final_material_color ?? null,
    )
    .run()
}

async function insertEvent(
  db: D1Database,
  orderCode: string,
  status: string,
  createdAt: string,
  opts: { id?: number; note?: string | null; emailSent?: number | null } = {},
) {
  if (opts.id !== undefined) {
    await db
      .prepare(
        `INSERT INTO order_events (id, order_code, status, note, created_at, email_sent)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(opts.id, orderCode, status, opts.note ?? null, createdAt, opts.emailSent ?? null)
      .run()
  } else {
    await db
      .prepare(
        `INSERT INTO order_events (order_code, status, note, created_at, email_sent)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(orderCode, status, opts.note ?? null, createdAt, opts.emailSent ?? null)
      .run()
  }
}

describe('migration 0007', () => {
  it('giữ nguyên số dòng và mọi cột cũ của orders / order_events', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-AAA1', 'received', '2026-12-01T01:00:00.000Z', {
      delivery_method: 'spx',
      pickup_store: 'CS1',
      delivery_address: '123 Lê Lợi, Q1',
      final_total: 150000,
      final_grams: 42.5,
      final_hours: 4.5,
      final_material_color: 'PLA Đen',
    })
    await insertOrder(db, 'P3D-261201-AAA2', 'paid', '2026-12-01T02:00:00.000Z')
    await insertEvent(db, 'P3D-261201-AAA1', 'received', '2026-12-01T01:00:00.000Z', {
      id: 10,
      note: 'Đã nhận đơn',
      emailSent: 1,
    })
    await insertEvent(db, 'P3D-261201-AAA2', 'paid', '2026-12-01T02:00:00.000Z', {
      id: 11,
      note: 'Khách đã chuyển khoản',
      emailSent: 0,
    })

    const beforeOrders = await db.prepare('SELECT COUNT(*) AS c FROM orders').first<number>('c')
    const beforeEvents = await db.prepare('SELECT COUNT(*) AS c FROM order_events').first<number>('c')

    applyMigration(db, '0007')

    const afterOrders = await db.prepare('SELECT COUNT(*) AS c FROM orders').first<number>('c')
    const afterEvents = await db.prepare('SELECT COUNT(*) AS c FROM order_events').first<number>('c')
    expect(afterOrders).toBe(beforeOrders)
    expect(afterEvents).toBe(beforeEvents)

    const order = await db
      .prepare('SELECT * FROM orders WHERE code = ?')
      .bind('P3D-261201-AAA1')
      .first<Record<string, unknown>>()
    expect(order).toMatchObject({
      code: 'P3D-261201-AAA1',
      created_at: '2026-12-01T00:00:00.000Z',
      order_type: 'quote',
      consult_reasons: '[]',
      customer_name: 'Nguyễn Văn A',
      customer_phone: '0913014605',
      customer_email: 'a@example.com',
      customer_note: 'Ghi chú khách',
      settings: '{"infillPercent":20}',
      dims: '{"x":10,"y":20,"z":30}',
      surface_area: 120.5,
      volume: 45.2,
      scale: 1.0,
      estimate: '{"total":120000}',
      color_id: 1,
      color_name: 'Đen',
      color_hex: '#1f1f1f',
      file_name: 'part.stl',
      file_size: 2048,
      file_delivery: 'upload',
      file_status: 'saved',
      drive_url: 'https://drive.google.com/file/d/1',
      fingerprint: 'fp-123',
      status: 'received',
      status_updated_at: '2026-12-01T01:00:00.000Z',
      delivery_method: 'spx',
      pickup_store: 'CS1',
      delivery_address: '123 Lê Lợi, Q1',
      final_total: 150000,
      final_grams: 42.5,
      final_hours: 4.5,
      final_material_color: 'PLA Đen',
      due_date: null,
      print_started_at: null,
      paid_at: null,
    })

    const events = (await db.prepare('SELECT * FROM order_events ORDER BY id').all()).results
    expect(events).toEqual([
      {
        id: 10,
        order_code: 'P3D-261201-AAA1',
        status: 'received',
        note: 'Đã nhận đơn',
        created_at: '2026-12-01T01:00:00.000Z',
        email_sent: 1,
      },
      {
        id: 11,
        order_code: 'P3D-261201-AAA2',
        status: 'paid',
        note: 'Khách đã chuyển khoản',
        created_at: '2026-12-01T02:00:00.000Z',
        email_sent: 0,
      },
    ])
  })

  it('đơn paid → confirmed, paid_at = event paid sớm nhất', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-PAI1', 'paid', '2026-12-02T03:00:00.000Z')
    await insertEvent(db, 'P3D-261201-PAI1', 'paid', '2026-12-01T03:00:00.000Z')
    await insertEvent(db, 'P3D-261201-PAI1', 'paid', '2026-12-02T03:00:00.000Z')

    applyMigration(db, '0007')

    const row = await db
      .prepare('SELECT status, paid_at, print_started_at FROM orders WHERE code = ?')
      .bind('P3D-261201-PAI1')
      .first<Record<string, unknown>>()
    expect(row).toEqual({
      status: 'confirmed',
      paid_at: '2026-12-01T03:00:00.000Z',
      print_started_at: null,
    })
  })

  it('đơn paid không có event paid → paid_at = status_updated_at', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-PAI2', 'paid', '2026-12-03T05:00:00.000Z')

    applyMigration(db, '0007')

    const row = await db
      .prepare('SELECT status, paid_at, print_started_at FROM orders WHERE code = ?')
      .bind('P3D-261201-PAI2')
      .first<Record<string, unknown>>()
    expect(row).toEqual({
      status: 'confirmed',
      paid_at: '2026-12-03T05:00:00.000Z',
      print_started_at: null,
    })
  })

  it('đơn printing/shipping/done: print_started_at = event printing muộn nhất; paid_at = event paid sớm nhất, không có thì event printing/shipping/done sớm nhất', async () => {
    const db = createFakeD1({ upTo: '0006' })
    const t0 = '2026-12-01T01:00:00.000Z'
    const t1 = '2026-12-01T04:00:00.000Z'
    const t2 = '2026-12-02T04:00:00.000Z'
    const t3 = '2026-12-03T04:00:00.000Z'
    const t4 = '2026-12-04T04:00:00.000Z'

    // done có printing lúc T1 và T3 (in lại), không có event paid → print_started_at = T3, paid_at = T1
    await insertOrder(db, 'P3D-261201-DON1', 'done', t4)
    await insertEvent(db, 'P3D-261201-DON1', 'printing', t1)
    await insertEvent(db, 'P3D-261201-DON1', 'shipping', t2)
    await insertEvent(db, 'P3D-261201-DON1', 'printing', t3)
    await insertEvent(db, 'P3D-261201-DON1', 'done', t4)

    // printing có event paid lúc T0 và printing lúc T1 → paid_at = T0, print_started_at = T1
    await insertOrder(db, 'P3D-261201-PRT1', 'printing', t1)
    await insertEvent(db, 'P3D-261201-PRT1', 'paid', t0)
    await insertEvent(db, 'P3D-261201-PRT1', 'printing', t1)

    // shipping chỉ có event shipping lúc T2 → print_started_at = null, paid_at = T2
    await insertOrder(db, 'P3D-261201-SHP1', 'shipping', t2)
    await insertEvent(db, 'P3D-261201-SHP1', 'shipping', t2)

    applyMigration(db, '0007')

    expect(
      await db
        .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
        .bind('P3D-261201-DON1')
        .first(),
    ).toEqual({ status: 'done', print_started_at: t3, paid_at: t1 })

    expect(
      await db
        .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
        .bind('P3D-261201-PRT1')
        .first(),
    ).toEqual({ status: 'printing', print_started_at: t1, paid_at: t0 })

    expect(
      await db
        .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
        .bind('P3D-261201-SHP1')
        .first(),
    ).toEqual({ status: 'shipping', print_started_at: null, paid_at: t2 })
  })

  it('đơn done không có event printing → print_started_at null, paid_at = status_updated_at', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-DON2', 'done', '2026-12-04T08:00:00.000Z')
    await insertEvent(db, 'P3D-261201-DON2', 'received', '2026-12-01T00:00:00.000Z')

    applyMigration(db, '0007')

    const row = await db
      .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
      .bind('P3D-261201-DON2')
      .first<Record<string, unknown>>()
    expect(row).toEqual({
      status: 'done',
      print_started_at: null,
      paid_at: '2026-12-04T08:00:00.000Z',
    })
  })

  it('đơn received / cancelled: cả hai mốc null, status giữ nguyên', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-REC1', 'received', '2026-12-01T00:00:00.000Z')
    await insertOrder(db, 'P3D-261201-CAN1', 'cancelled', '2026-12-02T00:00:00.000Z')
    // Đơn huỷ dù trước đó từng có event paid / printing vẫn để NULL
    await insertEvent(db, 'P3D-261201-CAN1', 'paid', '2026-12-01T01:00:00.000Z')
    await insertEvent(db, 'P3D-261201-CAN1', 'printing', '2026-12-01T02:00:00.000Z')

    applyMigration(db, '0007')

    expect(
      await db
        .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
        .bind('P3D-261201-REC1')
        .first(),
    ).toEqual({ status: 'received', print_started_at: null, paid_at: null })

    expect(
      await db
        .prepare('SELECT status, print_started_at, paid_at FROM orders WHERE code = ?')
        .bind('P3D-261201-CAN1')
        .first(),
    ).toEqual({ status: 'cancelled', print_started_at: null, paid_at: null })
  })

  it('CHECK mới nhận confirmed / printed, vẫn chặn mã lạ', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-CHK1', 'received', '2026-12-01T00:00:00.000Z')

    applyMigration(db, '0007')

    await db.prepare("UPDATE orders SET status = 'confirmed' WHERE code = ?").bind('P3D-261201-CHK1').run()
    await db.prepare("UPDATE orders SET status = 'printed' WHERE code = ?").bind('P3D-261201-CHK1').run()
    await expect(
      db.prepare("UPDATE orders SET status = 'xyz' WHERE code = ?").bind('P3D-261201-CHK1').run(),
    ).rejects.toThrow()

    await db
      .prepare("INSERT INTO order_events (order_code, status, created_at) VALUES (?, 'confirmed', '2026-12-02T00:00:00.000Z')")
      .bind('P3D-261201-CHK1')
      .run()
    await db
      .prepare("INSERT INTO order_events (order_code, status, created_at) VALUES (?, 'printed', '2026-12-02T01:00:00.000Z')")
      .bind('P3D-261201-CHK1')
      .run()
    await expect(
      db
        .prepare("INSERT INTO order_events (order_code, status, created_at) VALUES (?, 'xyz', '2026-12-02T02:00:00.000Z')")
        .bind('P3D-261201-CHK1')
        .run(),
    ).rejects.toThrow()
  })

  it('order_events mới tiếp tục id sau id lớn nhất cũ', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-SEQ1', 'received', '2026-12-01T00:00:00.000Z')
    await insertEvent(db, 'P3D-261201-SEQ1', 'received', '2026-12-01T00:00:00.000Z', { id: 42 })

    applyMigration(db, '0007')

    const res = await db
      .prepare("INSERT INTO order_events (order_code, status, created_at) VALUES (?, 'confirmed', '2026-12-02T00:00:00.000Z')")
      .bind('P3D-261201-SEQ1')
      .run()
    expect(res.meta.last_row_id).toBeGreaterThan(42)
  })

  it('có filament_spools và các index mới', async () => {
    const db = createFakeD1({ upTo: '0006' })
    applyMigration(db, '0007')

    const indexes = (
      await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all<{ name: string }>()
    ).results.map((r) => r.name)

    expect(indexes).toEqual(
      expect.arrayContaining([
        'idx_orders_due_date',
        'idx_orders_print_started_at',
        'idx_orders_paid_at',
        'idx_orders_created_at',
        'idx_orders_customer_phone',
        'idx_order_events_order_code',
        'idx_filament_spools_purchased_at',
      ]),
    )

    await db
      .prepare(
        `INSERT INTO filament_spools (purchased_at, color_id, color_name, color_hex, price_vnd, note, created_at)
         VALUES ('2026-12-08', 1, 'Đen', '#1f1f1f', 220000, 'Cuộn 1kg', '2026-12-08T05:00:00.000Z')`,
      )
      .run()
    const spool = await db.prepare('SELECT * FROM filament_spools').first<Record<string, unknown>>()
    expect(spool).toMatchObject({
      purchased_at: '2026-12-08',
      color_id: 1,
      color_name: 'Đen',
      color_hex: '#1f1f1f',
      material: 'PLA',
      weight_grams: 1000,
      price_vnd: 220000,
      note: 'Cuộn 1kg',
      created_at: '2026-12-08T05:00:00.000Z',
    })
  })

  it('scripts/backfill-0007.sql chạy lại được: chỉ điền print_started_at còn NULL', async () => {
    const db = createFakeD1({ upTo: '0006' })
    await insertOrder(db, 'P3D-261201-BF01', 'printing', '2026-12-01T00:00:00.000Z')
    await insertOrder(db, 'P3D-261201-BF02', 'printing', '2026-12-01T00:00:00.000Z')
    await insertOrder(db, 'P3D-261201-BF03', 'received', '2026-12-01T00:00:00.000Z')

    applyMigration(db, '0007')

    // Giả lập code cũ chuyển đơn sang printing mà không ghi print_started_at
    await db.prepare('UPDATE orders SET print_started_at = NULL WHERE code = ?').bind('P3D-261201-BF01').run()
    await insertEvent(db, 'P3D-261201-BF01', 'printing', '2026-12-08T01:00:00.000Z')
    await insertEvent(db, 'P3D-261201-BF01', 'printing', '2026-12-08T04:00:00.000Z')

    // Đơn đã có sẵn giá trị X không bị ghi đè dù có event mới hơn
    const existingX = '2026-12-01T10:00:00.000Z'
    await db.prepare('UPDATE orders SET print_started_at = ? WHERE code = ?').bind(existingX, 'P3D-261201-BF02').run()
    await insertEvent(db, 'P3D-261201-BF02', 'printing', '2026-12-08T09:00:00.000Z')

    // Đơn printed còn NULL cũng được bù
    await db.prepare("UPDATE orders SET status = 'printed', print_started_at = NULL WHERE code = ?").bind('P3D-261201-BF03').run()
    await insertEvent(db, 'P3D-261201-BF03', 'printing', '2026-12-08T06:00:00.000Z')

    const sql = readFileSync(BACKFILL_SCRIPT, 'utf8')
    execSql(db, sql)
    execSql(db, sql)

    expect(
      await db.prepare('SELECT print_started_at FROM orders WHERE code = ?').bind('P3D-261201-BF01').first('print_started_at'),
    ).toBe('2026-12-08T04:00:00.000Z')
    expect(
      await db.prepare('SELECT print_started_at FROM orders WHERE code = ?').bind('P3D-261201-BF02').first('print_started_at'),
    ).toBe(existingX)
    expect(
      await db.prepare('SELECT print_started_at FROM orders WHERE code = ?').bind('P3D-261201-BF03').first('print_started_at'),
    ).toBe('2026-12-08T06:00:00.000Z')
  })
})
