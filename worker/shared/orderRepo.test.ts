// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyMigration, createFakeD1 } from '../test/fakeD1.ts'
import {
  ACTIVE_ORDERS_LIMIT, aggregateFileStatus, changeStatus, deleteOrder, ensureOrderChildren, getOrder, insertOrder,
  listActiveOrders, listOrderFiles, listOrderItems, listOrders, setFileSaved, setOrderPaid, updateOrderQuote,
  type OrderFileRow, type OrderItemRow, type OrderRow,
} from './orderRepo.ts'

const CODE = 'P3D-250101-ABCD'
const row = (over: Partial<OrderRow> = {}): OrderRow => ({
  code: CODE, createdAt: '2025-01-01T00:00:00.000Z', orderType: 'quote', consultReasons: '[]',
  customerName: 'A', customerPhone: '0913014605', customerEmail: null, customerNote: null, settings: '{}',
  dims: null, surfaceArea: null, volume: null, scale: 1, estimate: null, colorId: 1, colorName: 'Đen',
  colorHex: '#1f1f1f', fileName: 'a.stl', fileSize: 1, fileDelivery: 'upload', fileStatus: 'pending',
  driveUrl: null, fingerprint: 'f', status: 'received', statusUpdatedAt: '2025-01-01T00:00:00.000Z',
  deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null, ...over,
})
const file = (fileNo: number, over: Partial<OrderFileRow> = {}): OrderFileRow => ({
  orderCode: CODE, fileNo, role: 'source', fileName: `f${fileNo}.stl`, fileSize: 100, fileType: 'stl',
  fileDelivery: 'upload', fileStatus: 'pending', driveUrl: null, ...over,
})
const item = (itemNo: number, fileNo: number): OrderItemRow => ({
  orderCode: CODE, itemNo, fileNo, name: `f${fileNo}.stl`, dims: '{"x":1,"y":2,"z":3}', volume: 5, surfaceArea: 6,
  scale: 1, orient: null, infillPercent: 20, wallLoops: 2, support: 0, quantity: 1, placements: null, footprint: null,
})
const twoSourcesAndPlate = () => [file(1), file(2), file(0, { role: 'plate', fileName: '00-ban-in.3mf', fileType: '3mf' })]

describe('migration 0003', () => {
  it('backfills old orders', async () => {
    const db = createFakeD1({ upTo: '0002' })
    await db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, customer_name, customer_phone, settings, dims, volume,
          surface_area, scale, file_name, file_size, file_delivery, file_status, drive_url, status, status_updated_at)
         VALUES (?, ?, 'quote', 'A', '0913014605', ?, '{"x":1}', 7, 8, 2, 'old.stl', 99, 'upload', 'saved', 'https://d/x',
          'received', ?)`,
      )
      .bind(CODE, '2025-01-01T00:00:00.000Z', '{"infillPercent":35,"wallLoops":4,"support":true,"quantity":3}', '2025-01-01T00:00:00.000Z')
      .run()
    await db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, customer_name, customer_phone, settings, status, status_updated_at)
         VALUES ('P3D-250101-BAD1', '2025-01-01T00:00:00.000Z', 'quote', 'B', '0913014605', 'không phải json', 'received', 'x')`,
      )
      .run()
    applyMigration(db, '0003')
    expect(await listOrderFiles(db, CODE)).toEqual([
      { orderCode: CODE, fileNo: 1, role: 'source', fileName: 'old.stl', fileSize: 99, fileType: 'stl',
        fileDelivery: 'upload', fileStatus: 'saved', driveUrl: 'https://d/x' },
    ])
    const items = await listOrderItems(db, CODE)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      itemNo: 1, fileNo: 1, name: 'old.stl', dims: '{"x":1}', volume: 7, surfaceArea: 8, scale: 2, orient: null,
      infillPercent: 35, wallLoops: 4, support: 1, quantity: 3, placements: null, footprint: null,
    })
    expect(await listOrderFiles(db, 'P3D-250101-BAD1')).toHaveLength(1)
    expect(await listOrderItems(db, 'P3D-250101-BAD1')).toHaveLength(1)
  })
})

describe('migration 0004', () => {
  it('backfills an order written after 0003 without child rows, and leaves the others alone', async () => {
    const db = createFakeD1({ upTo: '0003' })
    // đơn có đủ file/món (ghi bởi bản mới)
    // (DB dừng ở 0003 nên chưa có cột 0005: ghi bằng SQL thuần, không qua insertOrder)
    await db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, customer_name, customer_phone, status, status_updated_at)
         VALUES (?, '2025-01-01T00:00:00.000Z', 'quote', 'A', '0913014605', 'received', 'x')`,
      )
      .bind(CODE)
      .run()
    for (const n of [0, 1, 2]) {
      await db
        .prepare(
          `INSERT INTO order_files (order_code, file_no, role, file_name, file_size, file_type, file_delivery, file_status)
           VALUES (?, ?, ?, 'f.stl', 1, 'stl', 'upload', 'pending')`,
        )
        .bind(CODE, n, n === 0 ? 'plate' : 'source')
        .run()
    }
    for (const n of [1, 2]) {
      await db
        .prepare(
          `INSERT INTO order_items (order_code, item_no, file_no, name, dims, volume, surface_area, scale,
            infill_percent, wall_loops, support, quantity) VALUES (?, ?, ?, 'f.stl', '{}', 5, 6, 1, 20, 2, 0, 1)`,
        )
        .bind(CODE, n, n)
        .run()
    }
    // đơn do bản Worker cũ ghi sau 0003: chỉ có dòng orders
    await db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, customer_name, customer_phone, settings, dims, volume,
          surface_area, scale, file_name, file_size, file_delivery, file_status, status, status_updated_at)
         VALUES ('P3D-250101-LATE', '2025-01-01T00:00:00.000Z', 'quote', 'B', '0913014605', ?, '{"x":1}', 7, 8, 1,
          'late.stl', 55, 'upload', 'pending', 'received', 'x')`,
      )
      .bind('{"infillPercent":30,"wallLoops":3,"support":false,"quantity":2}')
      .run()
    expect(await listOrderFiles(db, 'P3D-250101-LATE')).toHaveLength(0)
    applyMigration(db, '0004')
    expect(await listOrderFiles(db, 'P3D-250101-LATE')).toEqual([
      { orderCode: 'P3D-250101-LATE', fileNo: 1, role: 'source', fileName: 'late.stl', fileSize: 55, fileType: 'stl',
        fileDelivery: 'upload', fileStatus: 'pending', driveUrl: null },
    ])
    expect(await listOrderItems(db, 'P3D-250101-LATE')).toMatchObject([
      { itemNo: 1, fileNo: 1, name: 'late.stl', infillPercent: 30, wallLoops: 3, support: 0, quantity: 2 },
    ])
    // đơn đã có dòng: giữ nguyên
    expect((await listOrderFiles(db, CODE)).map((f) => f.fileNo)).toEqual([0, 1, 2])
    expect((await listOrderItems(db, CODE)).map((i) => i.itemNo)).toEqual([1, 2])
    // chạy lại lần nữa: không trùng
    applyMigration(db, '0004')
    expect(await listOrderFiles(db, 'P3D-250101-LATE')).toHaveLength(1)
    expect(await listOrderItems(db, 'P3D-250101-LATE')).toHaveLength(1)
  })
})

describe('migration 0005', () => {
  it('đơn có sẵn trước 0005 thành staff, không địa chỉ', async () => {
    const db = createFakeD1({ upTo: '0004' })
    await db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, customer_name, customer_phone, status, status_updated_at)
         VALUES (?, '2025-01-01T00:00:00.000Z', 'quote', 'A', '0913014605', 'received', 'x')`,
      )
      .bind(CODE)
      .run()
    applyMigration(db, '0005')
    // (DB dừng ở 0005 nên chưa có cột 0006: đọc trực tiếp bằng SQL thay vì getOrder)
    const o = await db
      .prepare(
        'SELECT delivery_method AS deliveryMethod, pickup_store AS pickupStore, delivery_address AS deliveryAddress FROM orders WHERE code = ?',
      )
      .bind(CODE)
      .first<{ deliveryMethod: string; pickupStore: string | null; deliveryAddress: string | null }>()
    expect(o?.deliveryMethod).toBe('staff')
    expect(o?.pickupStore).toBeNull()
    expect(o?.deliveryAddress).toBeNull()
  })

  it('migration 0006: thêm 4 cột final_* mặc định NULL cho đơn cũ', async () => {
    const db = createFakeD1({ upTo: '0005' })
    await insertOrder(db, row())
    applyMigration(db, '0006')
    // (DB dừng ở 0006 nên chưa có cột 0007: đọc trực tiếp bằng SQL thay vì getOrder)
    const o = await db
      .prepare(
        `SELECT final_total AS finalTotal, final_grams AS finalGrams, final_hours AS finalHours,
          final_material_color AS finalMaterialColor FROM orders WHERE code = ?`,
      )
      .bind(CODE)
      .first<{
        finalTotal: number | null
        finalGrams: number | null
        finalHours: number | null
        finalMaterialColor: string | null
      }>()
    expect(o?.finalTotal).toBeNull()
    expect(o?.finalGrams).toBeNull()
    expect(o?.finalHours).toBeNull()
    expect(o?.finalMaterialColor).toBeNull()
  })

  it('insertOrder lưu và đọc lại cách nhận hàng', async () => {
    const db = createFakeD1()
    await insertOrder(db, row({ deliveryMethod: 'pickup', pickupStore: 'ba-to', deliveryAddress: null }))
    expect(await getOrder(db, CODE)).toMatchObject({ deliveryMethod: 'pickup', pickupStore: 'ba-to', deliveryAddress: null })
    await insertOrder(db, row({ code: 'P3D-250101-SPX1', deliveryMethod: 'spx', pickupStore: null, deliveryAddress: '12 Lê Lợi, Q1' }))
    expect(await getOrder(db, 'P3D-250101-SPX1')).toMatchObject({
      deliveryMethod: 'spx', pickupStore: null, deliveryAddress: '12 Lê Lợi, Q1',
    })
  })

  it('CHECK chặn delivery_method lạ', async () => {
    const db = createFakeD1()
    await expect(insertOrder(db, row({ deliveryMethod: 'grab' as unknown as OrderRow['deliveryMethod'] }))).rejects.toThrow()
  })

  it('deleteOrder chạy extra trong cùng batch', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1)])
    const audit = db
      .prepare('INSERT INTO admin_audit (at, actor, action, target, detail, notified) VALUES (?, ?, ?, ?, ?, NULL)')
      .bind('2025-01-02T00:00:00.000Z', 'a@b.c', 'order.delete', CODE, '{}')
    const res = await deleteOrder(db, CODE, [audit])
    expect(res).toHaveLength(5)
    expect(await getOrder(db, CODE)).toBeNull()
    const n = await db.prepare('SELECT COUNT(*) AS n FROM admin_audit WHERE target = ?').bind(CODE).first<{ n: number }>()
    expect(n?.n).toBe(1)
  })
})

describe('orderRepo multi-file', () => {
  it('insertOrder writes files and items', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1), item(2, 2)])
    expect((await listOrderFiles(db, CODE)).map((f) => f.fileNo)).toEqual([0, 1, 2])
    expect((await listOrderItems(db, CODE)).map((i) => i.itemNo)).toEqual([1, 2])
    expect((await getOrder(db, CODE))?.code).toBe(CODE)
  })

  it('setFileSaved updates one file and the aggregate', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1), item(2, 2)])
    expect(await setFileSaved(db, CODE, 1, 'https://d/1', 'https://d/folder')).toBe(true)
    expect((await getOrder(db, CODE))?.fileStatus).toBe('pending')
    expect(await setFileSaved(db, CODE, 2, 'https://d/2', 'https://d/folder')).toBe(true)
    const o = await getOrder(db, CODE)
    expect(o?.fileStatus).toBe('saved')
    expect(o?.driveUrl).toBe('https://d/folder')
    const files = await listOrderFiles(db, CODE)
    expect(files.find((f) => f.fileNo === 1)?.driveUrl).toBe('https://d/1')
    expect(files.find((f) => f.fileNo === 0)?.fileStatus).toBe('pending')
    // gọi lại: không còn file chờ
    expect(await setFileSaved(db, CODE, 2, 'https://d/2', 'https://d/folder')).toBe(false)
    // file bàn in không đổi tổng hợp
    expect(await setFileSaved(db, CODE, 0, 'https://d/0', 'https://d/folder')).toBe(true)
    expect((await getOrder(db, CODE))?.fileStatus).toBe('saved')
  })

  it('setFileSaved: plate saved first leaves aggregate pending', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1), item(2, 2)])
    await setFileSaved(db, CODE, 0, 'https://d/0', 'https://d/folder')
    expect((await getOrder(db, CODE))?.fileStatus).toBe('pending')
  })

  it('setFileSaved: two saves in either order end saved', async () => {
    for (const order of [[1, 2], [2, 1]]) {
      const db = createFakeD1()
      await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1), item(2, 2)])
      for (const n of order) await setFileSaved(db, CODE, n, `https://d/${n}`, 'https://d/folder')
      expect((await getOrder(db, CODE))?.fileStatus).toBe('saved')
    }
  })

  it('setFileSaved: zalo order stays zalo', async () => {
    const db = createFakeD1()
    await insertOrder(db, row({ fileStatus: 'zalo' }), [file(1, { fileDelivery: 'zalo', fileStatus: 'zalo' }), file(2)], [item(1, 1)])
    await setFileSaved(db, CODE, 2, 'https://d/2', 'https://d/folder')
    expect((await getOrder(db, CODE))?.fileStatus).toBe('zalo')
  })

  it('deleteOrder removes files and items', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1)])
    await deleteOrder(db, CODE)
    expect(await getOrder(db, CODE)).toBeNull()
    expect(await listOrderFiles(db, CODE)).toEqual([])
    expect(await listOrderItems(db, CODE)).toEqual([])
  })
})

describe('aggregateFileStatus', () => {
  const f = (role: 'source' | 'plate', fileStatus: 'pending' | 'saved' | 'zalo', fileDelivery: 'upload' | 'zalo' = 'upload') =>
    ({ role, fileStatus, fileDelivery })
  it('ignores plate', () => {
    expect(aggregateFileStatus([f('source', 'saved'), f('plate', 'pending')])).toBe('saved')
    expect(aggregateFileStatus([f('source', 'saved'), f('source', 'pending'), f('plate', 'saved')])).toBe('pending')
    expect(aggregateFileStatus([f('source', 'zalo', 'zalo'), f('source', 'zalo', 'zalo')])).toBe('zalo')
    expect(aggregateFileStatus([f('plate', 'pending')])).toBe('saved')
  })
})

describe('ensureOrderChildren', () => {
  it('đơn chỉ có cột cũ → thêm 1 file nguồn + 1 món; gọi lại không nhân đôi', async () => {
    const db = createFakeD1()
    await insertOrder(db, row({ settings: '{"infillPercent":35,"wallLoops":4,"support":true,"quantity":3}', dims: '{"x":1}', volume: 7 }))
    expect(await listOrderFiles(db, CODE)).toHaveLength(0)
    await ensureOrderChildren(db, CODE)
    await ensureOrderChildren(db, CODE)
    const files = await listOrderFiles(db, CODE)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatchObject({ fileNo: 1, role: 'source', fileName: 'a.stl', fileStatus: 'pending' })
    const items = await listOrderItems(db, CODE)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ itemNo: 1, fileNo: 1, infillPercent: 35, wallLoops: 4, quantity: 3 })
  })

  it('đơn đã có file/món thì không đụng tới; đơn khác không bị ảnh hưởng', async () => {
    const db = createFakeD1()
    await insertOrder(db, row(), twoSourcesAndPlate(), [item(1, 1), item(2, 2)])
    await insertOrder(db, row({ code: 'P3D-250101-ZZZZ' }))
    await ensureOrderChildren(db, CODE)
    expect(await listOrderFiles(db, CODE)).toHaveLength(3)
    expect(await listOrderItems(db, CODE)).toHaveLength(2)
    expect(await listOrderFiles(db, 'P3D-250101-ZZZZ')).toHaveLength(0)
  })
})

describe('changeStatus mốc thời gian và setOrderPaid', () => {
  const T1 = '2025-02-01T08:00:00.000Z'
  const T2 = '2025-02-01T09:00:00.000Z'
  const T3 = '2025-02-01T10:00:00.000Z'
  const T4 = '2025-02-01T11:00:00.000Z'

  it('vào printing: print_started_at = at; printing → printing giữ nguyên mốc', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'printing', null, T1)
    expect((await getOrder(db, CODE))?.printStartedAt).toBe(T1)
    await changeStatus(db, CODE, 'printing', 'Đổi cuộn nhựa', T2)
    expect((await getOrder(db, CODE))?.printStartedAt).toBe(T1)
  })

  it('printing → printed → shipping → done giữ print_started_at; printed → printing (in lại) đặt mốc mới', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'printing', null, T1)
    await changeStatus(db, CODE, 'printed', null, T2)
    expect((await getOrder(db, CODE))?.printStartedAt).toBe(T1)
    await changeStatus(db, CODE, 'shipping', null, T3)
    expect((await getOrder(db, CODE))?.printStartedAt).toBe(T1)
    await changeStatus(db, CODE, 'done', null, T4)
    expect((await getOrder(db, CODE))?.printStartedAt).toBe(T1)

    // In lại từ printed → printing đặt mốc mới
    const code2 = 'P3D-250101-REPR'
    await insertOrder(db, row({ code: code2 }))
    await changeStatus(db, code2, 'printing', null, T1)
    await changeStatus(db, code2, 'printed', null, T2)
    await changeStatus(db, code2, 'printing', 'In lại', T3)
    expect((await getOrder(db, code2))?.printStartedAt).toBe(T3)
  })

  it('lùi về received / paid / confirmed hoặc cancelled → print_started_at null', async () => {
    const db = createFakeD1()
    for (const target of ['received', 'paid', 'confirmed', 'cancelled'] as const) {
      const code = `P3D-250101-${target.slice(0, 4).toUpperCase()}`
      await insertOrder(db, row({ code }))
      await changeStatus(db, code, 'printing', null, T1)
      expect((await getOrder(db, code))?.printStartedAt).toBe(T1)
      await changeStatus(db, code, target, null, T2)
      expect((await getOrder(db, code))?.printStartedAt).toBeNull()
    }
  })

  it('confirmed ghi paid_at = at; vào confirmed lần hai không đổi paid_at', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'confirmed', null, T1)
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)
    await changeStatus(db, CODE, 'confirmed', 'Ghi chú thêm', T2)
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)
    await changeStatus(db, CODE, 'printing', null, T3)
    await changeStatus(db, CODE, 'confirmed', null, T4)
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)
  })

  it('printing / printed / shipping / done KHÔNG tự ghi paid_at', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    for (const [i, st] of (['printing', 'printed', 'shipping', 'done'] as const).entries()) {
      await changeStatus(db, CODE, st, null, `2025-02-01T0${i + 1}:00:00.000Z`)
      expect((await getOrder(db, CODE))?.paidAt).toBeNull()
    }
  })

  it('markPaid: true khi sang shipping / done ghi paid_at nếu đang null, giữ nguyên nếu đã có', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'shipping', null, T1, undefined, { markPaid: true })
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)
    await changeStatus(db, CODE, 'done', null, T2, undefined, { markPaid: true })
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)

    const code2 = 'P3D-250101-DONE'
    await insertOrder(db, row({ code: code2 }))
    await changeStatus(db, code2, 'done', null, T2, undefined, { markPaid: true })
    expect((await getOrder(db, code2))?.paidAt).toBe(T2)

    // markPaid không áp dụng cho trạng thái khác shipping / done
    const code3 = 'P3D-250101-PRNT'
    await insertOrder(db, row({ code: code3 }))
    await changeStatus(db, code3, 'printing', null, T1, undefined, { markPaid: true })
    expect((await getOrder(db, code3))?.paidAt).toBeNull()
  })

  it('lùi về received / paid hoặc cancelled → paid_at null', async () => {
    const db = createFakeD1()
    for (const target of ['received', 'paid', 'cancelled'] as const) {
      const code = `P3D-250101-P${target.slice(0, 3).toUpperCase()}`
      await insertOrder(db, row({ code }))
      await changeStatus(db, code, 'confirmed', null, T1)
      await changeStatus(db, code, 'printing', null, T2)
      expect((await getOrder(db, code))?.paidAt).toBe(T1)
      await changeStatus(db, code, target, null, T3)
      const o = await getOrder(db, code)
      expect(o?.paidAt).toBeNull()
      expect(o?.printStartedAt).toBeNull()
    }
  })

  it('extra.hours ghi final_hours, không đụng 3 cột final_* còn lại; quote có hours thì quote thắng', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'paid', null, T1, {
      total: 150_000, grams: 50, hours: 2.5, materialColor: 'PLA Đen',
    })
    await changeStatus(db, CODE, 'printing', null, T2, undefined, { hours: 4.25 })
    expect(await getOrder(db, CODE)).toMatchObject({
      finalTotal: 150_000, finalGrams: 50, finalHours: 4.25, finalMaterialColor: 'PLA Đen',
    })
    // Không truyền hours → giữ nguyên final_hours
    await changeStatus(db, CODE, 'printed', null, T3)
    expect((await getOrder(db, CODE))?.finalHours).toBe(4.25)
    // Có cả quote và extra.hours → quote thắng
    await changeStatus(
      db, CODE, 'paid', null, T4,
      { total: 200_000, grams: 80, hours: 5, materialColor: 'PETG Trắng' },
      { hours: 9 },
    )
    expect(await getOrder(db, CODE)).toMatchObject({
      finalTotal: 200_000, finalGrams: 80, finalHours: 5, finalMaterialColor: 'PETG Trắng',
    })
  })

  it('trả order snapshot đúng sau cập nhật', async () => {
    const db = createFakeD1()
    await insertOrder(db, row())
    await changeStatus(db, CODE, 'confirmed', null, T1)
    const { event, order } = await changeStatus(db, CODE, 'printing', 'Bắt đầu in', T2, undefined, { hours: 3.5 })
    expect(event).toMatchObject({
      orderCode: CODE, status: 'printing', note: 'Bắt đầu in', createdAt: T2, emailSent: null,
    })
    expect(typeof event.id).toBe('number')
    expect(order).toEqual({
      status: 'printing', printStartedAt: T2, paidAt: T1, finalHours: 3.5,
    })
  })

  it('setOrderPaid: true ghi at nếu null, giữ nếu đã có; false đặt null; trả before/after; đơn không có → null', async () => {
    const db = createFakeD1()
    expect(await setOrderPaid(db, 'P3D-999999-NONE', true, T1)).toBeNull()

    await insertOrder(db, row())
    expect(await setOrderPaid(db, CODE, true, T1)).toEqual({ before: null, after: T1 })
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)

    expect(await setOrderPaid(db, CODE, true, T2)).toEqual({ before: T1, after: T1 })
    expect((await getOrder(db, CODE))?.paidAt).toBe(T1)

    expect(await setOrderPaid(db, CODE, false, T3)).toEqual({ before: T1, after: null })
    expect((await getOrder(db, CODE))?.paidAt).toBeNull()

    expect(await setOrderPaid(db, CODE, false, T4)).toEqual({ before: null, after: null })
    expect((await getOrder(db, CODE))?.paidAt).toBeNull()
  })
})

describe('listActiveOrders và listOrders(status=active)', () => {
  it('loại trừ done/cancelled, trả đủ finalTotal/estimateTotal/finalHours/dueDate/printStartedAt/paidAt, không lộ customerEmail', async () => {
    const db = createFakeD1()
    await insertOrder(db, row({
      code: 'P3D-250101-ACT1', createdAt: '2025-01-01T01:00:00.000Z', status: 'received',
      estimate: JSON.stringify({ total: 125_400.6 }), customerEmail: 'secret@x.com',
    }))
    await insertOrder(db, row({
      code: 'P3D-250101-ACT2', createdAt: '2025-01-01T02:00:00.000Z', status: 'received',
      estimate: 'not-json', customerName: 'Trần Bình',
    }))
    await insertOrder(db, row({
      code: 'P3D-250101-DONE', createdAt: '2025-01-01T03:00:00.000Z', status: 'done',
    }))
    await insertOrder(db, row({
      code: 'P3D-250101-CANC', createdAt: '2025-01-01T04:00:00.000Z', status: 'cancelled',
    }))
    await updateOrderQuote(db, 'P3D-250101-ACT2', {
      total: 180_000, grams: 60, hours: 3.5, materialColor: 'PLA Đen',
    })
    await changeStatus(db, 'P3D-250101-ACT2', 'confirmed', null, '2025-01-01T02:10:00.000Z')
    await changeStatus(db, 'P3D-250101-ACT2', 'printing', null, '2025-01-01T02:20:00.000Z')
    await db.prepare('UPDATE orders SET due_date = ? WHERE code = ?').bind('2025-01-10', 'P3D-250101-ACT2').run()

    const active = await listActiveOrders(db)
    expect(active.truncated).toBe(false)
    expect(active.orders.map((o) => o.code)).toEqual(['P3D-250101-ACT2', 'P3D-250101-ACT1'])
    expect(active.orders[0]).toMatchObject({
      code: 'P3D-250101-ACT2',
      finalTotal: 180_000,
      estimateTotal: null,
      finalHours: 3.5,
      dueDate: '2025-01-10',
      printStartedAt: '2025-01-01T02:20:00.000Z',
      paidAt: '2025-01-01T02:10:00.000Z',
    })
    expect(active.orders[1]).toMatchObject({
      code: 'P3D-250101-ACT1',
      finalTotal: null,
      estimateTotal: 125_401,
      finalHours: null,
      dueDate: null,
      printStartedAt: null,
      paidAt: null,
    })
    expect(active.orders[1]).not.toHaveProperty('customerEmail')

    const filtered = await listActiveOrders(db, { q: 'Trần Bình' })
    expect(filtered.orders.map((o) => o.code)).toEqual(['P3D-250101-ACT2'])

    const listAct = await listOrders(db, { status: 'active', page: 1 })
    expect(listAct.total).toBe(2)
    expect(listAct.orders.map((o) => o.code)).toEqual(['P3D-250101-ACT2', 'P3D-250101-ACT1'])
  })

  it('quá 200 đơn đang chạy → cắt còn 200 và truncated: true', async () => {
    const db = createFakeD1()
    for (let i = 0; i < ACTIVE_ORDERS_LIMIT + 2; i++) {
      const n = String(i).padStart(4, '0')
      await insertOrder(db, row({
        code: `P3D-250101-${n}`,
        createdAt: `2025-01-01T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
        status: 'received',
      }))
    }
    const r = await listActiveOrders(db)
    expect(r.truncated).toBe(true)
    expect(r.orders).toHaveLength(ACTIVE_ORDERS_LIMIT)
    expect(r.orders[0].code).toBe(`P3D-250101-${String(ACTIVE_ORDERS_LIMIT + 1).padStart(4, '0')}`)
  })
})
