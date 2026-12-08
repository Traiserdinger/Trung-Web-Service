// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { changeStatus, getOrder, insertOrder, setOrderPaid, updateOrderQuote, type OrderRow } from '../shared/orderRepo.ts'
import { insertSpool } from '../shared/spoolRepo.ts'
import { getWeeklyStats } from '../shared/weeklyStats.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { makeSessionCookie } from './auth.ts'
import { createAdminHandler } from './index.ts'
import { handleStats } from './stats.ts'

const ORIGIN = 'https://admin.example.com'
const HOUR = 3_600_000
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString()

let n = 0
const row = (over: Partial<OrderRow> = {}): OrderRow => {
  const code = `P3D-261124-${String(n++).padStart(4, '0')}`
  const at = over.createdAt ?? ago(1)
  return {
    code, createdAt: at, orderType: 'quote', consultReasons: '[]', customerName: 'Nguyễn An',
    customerPhone: '0913014605', customerEmail: null, customerNote: null, settings: null, dims: null,
    surfaceArea: null, volume: null, scale: 1, estimate: null, colorId: 1, colorName: 'Đen', colorHex: '#1f1f1f',
    fileName: null, fileSize: null, fileDelivery: null, fileStatus: null, driveUrl: null, fingerprint: null,
    status: 'received', statusUpdatedAt: at,
    deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null, ...over,
  }
}

const env = () => makeEnv({ ADMIN_SESSION_SECRET: 'sess', ADMIN_EMAILS: 'trung@x.com' })
const handler = createAdminHandler()

async function getStats(e: ReturnType<typeof env>, cookie = true) {
  const c = /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', 'trung@x.com'))![0]
  const res = await handler.fetch(new Request(ORIGIN + '/api/stats', { headers: cookie ? { Cookie: c } : {} }), e, fakeCtx())
  return { res, body: (await res.json()) as Record<string, any> } // eslint-disable-line
}

describe('GET /api/stats', () => {
  it('không cookie → 401', async () => {
    expect((await getStats(env(), false)).res.status).toBe(401)
  })

  it('DB trống → mọi số bằng 0, attention rỗng', async () => {
    const { res, body } = await getStats(env())
    expect(res.status).toBe(200)
    expect(body).toEqual({
      ok: true,
      byStatus: { received: 0, paid: 0, confirmed: 0, printing: 0, printed: 0, shipping: 0, done: 0, cancelled: 0 },
      last7Days: 0, estimate30Days: 0, pendingFiles: 0, attention: [], unpaidDone: [],
    })
  })

  it('đếm theo trạng thái, 7 ngày, tạm tính 30 ngày bỏ đơn huỷ, đơn chưa có file', async () => {
    const e = env()
    const est = (total: number) => JSON.stringify({ total, grams: 10 })
    await insertOrder(e.DB, row({ status: 'received', estimate: est(100_000), createdAt: ago(2) }))
    await insertOrder(e.DB, row({ status: 'paid', estimate: est(50_000), createdAt: ago(24 * 6) }))
    await insertOrder(e.DB, row({ status: 'printing', estimate: est(25_000), createdAt: ago(24 * 20), fileStatus: 'pending' }))
    await insertOrder(e.DB, row({ status: 'cancelled', estimate: est(999_000), createdAt: ago(3), fileStatus: 'pending' }))
    await insertOrder(e.DB, row({ status: 'done', estimate: est(7_000), createdAt: ago(24 * 40) }))
    await insertOrder(e.DB, row({ status: 'done', estimate: null, createdAt: ago(5) }))
    await insertOrder(e.DB, row({ status: 'shipping', estimate: 'không phải json', createdAt: ago(6) }))
    const { body } = await getStats(e)
    expect(body.byStatus).toEqual({
      received: 1, paid: 1, confirmed: 0, printing: 1, printed: 0, shipping: 1, done: 2, cancelled: 1,
    })
    expect(body.last7Days).toBe(5)
    expect(body.estimate30Days).toBe(175_000)
    expect(body.pendingFiles).toBe(1)
  })

  it('attention: chưa có file trước, rồi đã nhận quá 24 giờ; mới nhất trước; tối đa 8', async () => {
    const e = env()
    const fresh = row({ status: 'received', createdAt: ago(3) })
    const old1 = row({ status: 'received', createdAt: ago(30) })
    const old2 = row({ status: 'received', createdAt: ago(50) })
    const pendA = row({ status: 'paid', fileStatus: 'pending', createdAt: ago(100) })
    const pendB = row({ status: 'received', fileStatus: 'pending', createdAt: ago(10) })
    const pendCancelled = row({ status: 'cancelled', fileStatus: 'pending', createdAt: ago(1) })
    for (const o of [fresh, old1, old2, pendA, pendB, pendCancelled]) await insertOrder(e.DB, o)
    const { body } = await getStats(e)
    expect(body.attention.map((o: { code: string }) => o.code)).toEqual([pendB.code, pendA.code, old1.code, old2.code])
    expect(body.attention[0]).toMatchObject({ customerName: 'Nguyễn An', colorHex: '#1f1f1f', fileStatus: 'pending', status: 'received' })
    expect(body.attention[0]).not.toHaveProperty('customerEmail')

    for (let i = 0; i < 10; i++) await insertOrder(e.DB, row({ status: 'received', createdAt: ago(40 + i) }))
    const many = (await getStats(e)).body
    expect(many.attention).toHaveLength(8)
    expect(many.attention.slice(0, 2).map((o: { code: string }) => o.code)).toEqual([pendB.code, pendA.code])
  })

  it('unpaidDone: chỉ đơn done chưa thu, mới cập nhật trước, tối đa 8; đơn done đã thu và đơn shipping chưa thu không có', async () => {
    const e = env()
    const dOld = row({ status: 'done', statusUpdatedAt: ago(20), createdAt: ago(30) })
    const dNew = row({ status: 'done', statusUpdatedAt: ago(2), createdAt: ago(50) })
    const dMid = row({ status: 'done', statusUpdatedAt: ago(10), createdAt: ago(40) })
    const dPaid = row({ status: 'done', statusUpdatedAt: ago(1), createdAt: ago(15) })
    const shipUnpaid = row({ status: 'shipping', statusUpdatedAt: ago(1), createdAt: ago(12) })
    for (const o of [dOld, dNew, dMid, dPaid, shipUnpaid]) await insertOrder(e.DB, o)
    await setOrderPaid(e.DB, dPaid.code, true, ago(1))

    const { body } = await getStats(e)
    expect(body.unpaidDone.map((o: { code: string }) => o.code)).toEqual([dNew.code, dMid.code, dOld.code])
    expect(body.unpaidDone[0]).toMatchObject({ code: dNew.code, status: 'done', customerName: 'Nguyễn An' })
    expect(body.unpaidDone[0]).not.toHaveProperty('customerEmail')

    for (let i = 0; i < 10; i++) {
      await insertOrder(e.DB, row({ status: 'done', statusUpdatedAt: ago(30 + i), createdAt: ago(60 + i) }))
    }
    const many = (await getStats(e)).body
    expect(many.unpaidDone).toHaveLength(8)
    expect(many.unpaidDone.slice(0, 3).map((o: { code: string }) => o.code)).toEqual([dNew.code, dMid.code, dOld.code])
  })

  it('estimate30Days ưu tiên final_total thay vì estimate.total, tính cả đơn tư vấn và bỏ đơn huỷ', async () => {
    const e = env()
    const o1 = row({ status: 'paid', estimate: JSON.stringify({ total: 100_000 }), createdAt: ago(2) })
    const o2 = row({ status: 'paid', orderType: 'consult', estimate: null, createdAt: ago(3) })
    const o3 = row({ status: 'cancelled', estimate: JSON.stringify({ total: 50_000 }), createdAt: ago(4) })
    await insertOrder(e.DB, o1)
    await insertOrder(e.DB, o2)
    await insertOrder(e.DB, o3)
    await updateOrderQuote(e.DB, o1.code, { total: 145_000, grams: 62.5, hours: 3.2, materialColor: 'PETG Đen' })
    await updateOrderQuote(e.DB, o2.code, { total: 200_000, grams: 90, hours: 4.5, materialColor: 'PLA Trắng' })
    await updateOrderQuote(e.DB, o3.code, { total: 500_000, grams: 200, hours: 10, materialColor: 'ABS Đỏ' })

    const { body } = await getStats(e)
    expect(body.estimate30Days).toBe(345_000)
  })

  it('changeStatus có quote lưu đồng thời status và 4 cột final_*', async () => {
    const e = env()
    const o = row({ status: 'received', createdAt: ago(2) })
    await insertOrder(e.DB, o)
    const at = ago(1)
    const { event: ev } = await changeStatus(e.DB, o.code, 'paid', 'Đã chốt báo giá', at, {
      total: 180_000,
      grams: 75.5,
      hours: 3.75,
      materialColor: 'PETG Xám',
    })
    expect(ev.status).toBe('paid')
    expect(ev.note).toBe('Đã chốt báo giá')
    const updated = await getOrder(e.DB, o.code)
    expect(updated).toMatchObject({
      status: 'paid',
      statusUpdatedAt: at,
      finalTotal: 180_000,
      finalGrams: 75.5,
      finalHours: 3.75,
      finalMaterialColor: 'PETG Xám',
    })
  })
})

describe('GET /api/stats/weekly', () => {
  async function fetchWeekly(e: ReturnType<typeof env>, query = '', cookie = true) {
    const c = /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', 'trung@x.com'))![0]
    const res = await handler.fetch(
      new Request(`${ORIGIN}/api/stats/weekly${query}`, { headers: cookie ? { Cookie: c } : {} }),
      e,
      fakeCtx(),
    )
    return { res, body: (await res.json()) as Record<string, any> } // eslint-disable-line
  }

  it('không cookie → 401; weeks sai → 400; mặc định 8 tuần, weeks=12 → 12 tuần', async () => {
    const e = env()
    expect((await fetchWeekly(e, '', false)).res.status).toBe(401)

    const bad = await fetchWeekly(e, '?weeks=5')
    expect(bad.res.status).toBe(400)
    expect(bad.body.error).toBe('Số tuần chỉ nhận 8 hoặc 12')

    const w8 = await fetchWeekly(e)
    expect(w8.res.status).toBe(200)
    expect(w8.body.weeks).toHaveLength(8)

    const w12 = await fetchWeekly(e, '?weeks=12')
    expect(w12.res.status).toBe(200)
    expect(w12.body.weeks).toHaveLength(12)
  })

  it('chia tuần Thứ 2–Chủ nhật theo giờ VN, tính đúng doanh thu, nhựa nhập, gram & giờ in', async () => {
    const e = env()
    // Thứ 4, 2026-12-09 10:00 VN (2026-12-09T03:00:00Z)
    // Tuần hiện tại (index 7): 2026-12-07 (Thứ 2) .. 2026-12-13 (CN), elapsedDays = 3
    // Tuần trước (index 6): 2026-11-30 (Thứ 2) .. 2026-12-06 (CN), elapsedDays = 7
    const now = new Date('2026-12-09T03:00:00.000Z')

    // 1. Đơn đã thu tiền lúc Chủ nhật 2026-12-06 20:00Z = Thứ 2 2026-12-07 03:00 VN → vào tuần hiện tại (idx 7)
    // Dùng final_total (150k) thay cho estimate (100k), status done → tính cả gram & giờ in theo print_started_at
    const oCur = row({
      status: 'done',
      estimate: JSON.stringify({ total: 100_000 }),
      createdAt: '2026-12-01T01:00:00.000Z',
    })
    await insertOrder(e.DB, oCur)
    await updateOrderQuote(e.DB, oCur.code, { total: 150_000, grams: 42.34, hours: 2.66, materialColor: 'PLA Đen' })
    await e.DB
      .prepare('UPDATE orders SET paid_at = ?, print_started_at = ? WHERE code = ?')
      .bind('2026-12-06T20:00:00.000Z', '2026-12-08T02:00:00.000Z', oCur.code)
      .run()

    // 2. Đơn đã thu tiền Chủ nhật 2026-12-06 16:30Z = CN 2026-12-06 23:30 VN → vào tuần trước (idx 6)
    // Không có final_total → fallback estimate.total (80k)
    const oPrev = row({
      status: 'printing',
      estimate: JSON.stringify({ total: 80_000 }),
      createdAt: '2026-12-02T05:00:00.000Z',
    })
    await insertOrder(e.DB, oPrev)
    await e.DB
      .prepare('UPDATE orders SET paid_at = ?, final_grams = ?, final_hours = ? WHERE code = ?')
      .bind('2026-12-06T16:30:00.000Z', 100.5, 5.25, oPrev.code)
      .run()

    // 3. Đơn chưa thu tiền (paid_at NULL) ở trạng thái confirmed → không tính tiền, không tính gram/giờ
    const oConf = row({ status: 'confirmed', estimate: JSON.stringify({ total: 300_000 }), createdAt: '2026-12-08T01:00:00.000Z' })
    await insertOrder(e.DB, oConf)
    await updateOrderQuote(e.DB, oConf.code, { total: 300_000, grams: 200, hours: 10, materialColor: 'PLA Đỏ' })

    // 4. Đơn received & paid có final_grams/hours → không tính gram/giờ
    const oPaidStatus = row({ status: 'paid', createdAt: '2026-12-08T01:00:00.000Z' })
    await insertOrder(e.DB, oPaidStatus)
    await updateOrderQuote(e.DB, oPaidStatus.code, { total: 50_000, grams: 30, hours: 1.5, materialColor: 'PLA Xám' })

    // 5. Đơn huỷ → không tính tiền kể cả có paid_at, không tính gram/giờ
    const oCanc = row({ status: 'cancelled', estimate: JSON.stringify({ total: 999_000 }), createdAt: '2026-12-08T01:00:00.000Z' })
    await insertOrder(e.DB, oCanc)
    await e.DB
      .prepare('UPDATE orders SET paid_at = ?, final_grams = 500, final_hours = 20 WHERE code = ?')
      .bind('2026-12-08T02:00:00.000Z', oCanc.code)
      .run()

    // 6. Nhập cuộn nhựa ở tuần trước và tuần hiện tại
    await insertSpool(e.DB, {
      purchasedAt: '2026-12-05',
      colorId: 1,
      colorName: 'Đen',
      colorHex: '#111111',
      material: 'PLA',
      weightGrams: 1000,
      priceVnd: 260_000,
      note: null,
      createdAt: '2026-12-05T01:00:00.000Z',
    })
    await insertSpool(e.DB, {
      purchasedAt: '2026-12-07',
      colorId: 2,
      colorName: 'Trắng',
      colorHex: '#ffffff',
      material: 'PETG',
      weightGrams: 1000,
      priceVnd: 320_000,
      note: null,
      createdAt: '2026-12-07T01:00:00.000Z',
    })

    const weeks = await getWeeklyStats(e.DB, now, 8)
    expect(weeks).toHaveLength(8)
    expect(weeks[0].weekStart).toBe('2026-10-19')
    expect(weeks[0].elapsedDays).toBe(7)

    // Tuần trước (idx 6): 2026-11-30 .. 2026-12-06
    expect(weeks[6]).toEqual({
      weekStart: '2026-11-30',
      weekEnd: '2026-12-06',
      elapsedDays: 7,
      revenueVnd: 80_000,
      spoolCostVnd: 260_000,
      gramsUsed: 100.5,
      printHours: 5.3,
      paidOrderCount: 1,
    })

    // Tuần hiện tại (idx 7): 2026-12-07 .. 2026-12-13
    expect(weeks[7]).toEqual({
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
      elapsedDays: 3,
      revenueVnd: 150_000,
      spoolCostVnd: 320_000,
      gramsUsed: 42.3,
      printHours: 2.7,
      paidOrderCount: 1,
    })

    // Kiểm tra qua handleStats với weeks=12
    const res12 = await handleStats(
      new Request(`${ORIGIN}/api/stats/weekly?weeks=12`),
      e,
      new URL(`${ORIGIN}/api/stats/weekly?weeks=12`),
      now,
    )
    const d12 = (await res12!.json()) as { ok: boolean; weeks: typeof weeks }
    expect(d12.ok).toBe(true)
    expect(d12.weeks).toHaveLength(12)
    expect(d12.weeks[11]).toEqual(weeks[7])
  })
})
