// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { insertOrder, type CalendarDay, type OrderRow } from '../shared/orderRepo.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { makeSessionCookie } from './auth.ts'
import { currentVnMonth } from './calendar.ts'
import { createAdminHandler } from './index.ts'

const ORIGIN = 'https://admin.example.com'
const handler = createAdminHandler()

const adminEnv = () =>
  makeEnv({ ADMIN_EMAILS: 'trung@x.com', ADMIN_SESSION_SECRET: 'sess' })

const sessionCookie = async () =>
  /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', 'trung@x.com'))![0]

const baseOrder = (over: Partial<OrderRow> = {}): OrderRow => ({
  code: 'P3D-081226-AAA1',
  createdAt: '2026-12-08T01:00:00.000Z',
  orderType: 'print',
  consultReasons: null,
  customerName: 'Nguyễn An',
  customerPhone: '0913014605',
  customerEmail: null,
  customerNote: null,
  settings: null,
  dims: null,
  surfaceArea: null,
  volume: null,
  scale: 1,
  estimate: null,
  colorId: 1,
  colorName: 'Đen',
  colorHex: '#111111',
  fileName: null,
  fileSize: null,
  fileDelivery: null,
  fileStatus: null,
  driveUrl: null,
  fingerprint: null,
  status: 'printing',
  statusUpdatedAt: '2026-12-08T01:00:00.000Z',
  deliveryMethod: 'staff',
  pickupStore: null,
  deliveryAddress: null,
  ...over,
})

interface CalendarResponse {
  ok: boolean
  error?: string
  month: string
  days: Record<string, CalendarDay>
}

async function getCal(env: ReturnType<typeof adminEnv>, query = '') {
  const ctx = fakeCtx()
  const res = await handler.fetch(
    new Request(`${ORIGIN}/api/calendar${query}`, {
      method: 'GET',
      headers: { Cookie: await sessionCookie() },
    }),
    env,
    ctx,
  )
  await ctx.flush()
  return { res, body: (await res.json()) as CalendarResponse }
}

describe('GET /api/calendar', () => {
  it('gom đơn bắt đầu in theo ngày VN (+7h), cộng dồn giờ in, loại đơn huỷ, gom deadline theo due_date', async () => {
    const env = adminEnv()
    // 2026-12-07T18:00:00.000Z = 2026-12-08 01:00 VN
    await insertOrder(env.DB, baseOrder({ code: 'P3D-081226-VN01', customerName: 'Khách A', status: 'printing' }))
    await env.DB
      .prepare('UPDATE orders SET print_started_at = ?, final_hours = ?, due_date = ? WHERE code = ?')
      .bind('2026-12-07T18:00:00.000Z', 6.25, '2026-12-10', 'P3D-081226-VN01')
      .run()

    // Cùng ngày VN 2026-12-08 (10:30 VN)
    await insertOrder(env.DB, baseOrder({ code: 'P3D-081226-VN02', customerName: 'Khách B', status: 'done' }))
    await env.DB
      .prepare('UPDATE orders SET print_started_at = ?, final_hours = ?, due_date = ? WHERE code = ?')
      .bind('2026-12-08T03:30:00.000Z', 8.3, '2026-12-08', 'P3D-081226-VN02')
      .run()

    // 2026-11-30T17:30:00.000Z = 2026-12-01 00:30 VN → rơi vào tháng 12!
    await insertOrder(env.DB, baseOrder({ code: 'P3D-011226-EDGE', customerName: 'Khách Đầu Tháng', status: 'printed' }))
    await env.DB
      .prepare('UPDATE orders SET print_started_at = ?, final_hours = ? WHERE code = ?')
      .bind('2026-11-30T17:30:00.000Z', 4.5, 'P3D-011226-EDGE')
      .run()

    // Đơn huỷ có cả print_started_at lẫn due_date → phải bị loại
    await insertOrder(env.DB, baseOrder({ code: 'P3D-081226-CANC', status: 'cancelled' }))
    await env.DB
      .prepare('UPDATE orders SET print_started_at = ?, final_hours = ?, due_date = ? WHERE code = ?')
      .bind('2026-12-08T05:00:00.000Z', 9, '2026-12-08', 'P3D-081226-CANC')
      .run()

    // Đơn khác tháng → không xuất hiện
    await insertOrder(env.DB, baseOrder({ code: 'P3D-050127-NEXT', status: 'printing' }))
    await env.DB
      .prepare('UPDATE orders SET print_started_at = ?, final_hours = ?, due_date = ? WHERE code = ?')
      .bind('2027-01-05T02:00:00.000Z', 5, '2027-01-06', 'P3D-050127-NEXT')
      .run()

    const { res, body } = await getCal(env, '?month=2026-12')
    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.month).toBe('2026-12')

    expect(Object.keys(body.days).sort()).toEqual(['2026-12-01', '2026-12-08', '2026-12-10'])

    expect(body.days['2026-12-01'].printHours).toBe(4.5)
    expect(body.days['2026-12-01'].printing.map((o: { code: string }) => o.code)).toEqual(['P3D-011226-EDGE'])
    expect(body.days['2026-12-01'].due).toEqual([])

    expect(body.days['2026-12-08'].printHours).toBe(14.55)
    expect(body.days['2026-12-08'].printing.map((o: { code: string }) => o.code)).toEqual([
      'P3D-081226-VN01',
      'P3D-081226-VN02',
    ])
    expect(body.days['2026-12-08'].due.map((o: { code: string }) => o.code)).toEqual(['P3D-081226-VN02'])

    expect(body.days['2026-12-10'].printHours).toBe(0)
    expect(body.days['2026-12-10'].printing).toEqual([])
    expect(body.days['2026-12-10'].due.map((o: { code: string }) => o.code)).toEqual(['P3D-081226-VN01'])
  })

  it('month sai định dạng → 400; không truyền month → mặc định tháng VN hiện tại', async () => {
    const env = adminEnv()
    for (const bad of ['2026-13', '2026-00', '2026-1', 'abc', '2026-12-01']) {
      const r = await getCal(env, `?month=${encodeURIComponent(bad)}`)
      expect(r.res.status).toBe(400)
      expect(r.body).toEqual({ ok: false, error: 'Tháng không hợp lệ' })
    }
    const def = await getCal(env)
    expect(def.res.status).toBe(200)
    expect(def.body.month).toBe(currentVnMonth())
    expect(def.body.days).toEqual({})
  })

  it('currentVnMonth chuyển tháng đúng theo UTC+7', () => {
    expect(currentVnMonth(new Date('2026-11-30T16:59:59.000Z'))).toBe('2026-11')
    expect(currentVnMonth(new Date('2026-11-30T17:00:00.000Z'))).toBe('2026-12')
  })
})
