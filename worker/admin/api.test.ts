// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOrder, type OrderFileRow, type OrderItemRow, type OrderRow } from '../shared/orderRepo.ts'
import { fakeAssets, fakeCtx, makeEnv } from '../test/env.ts'
import { makeSessionCookie } from './auth.ts'
import { createAdminHandler } from './index.ts'

const ORIGIN = 'https://admin.example.com'
const CODE = 'P3D-250101-ABCD'

const row = (over: Partial<OrderRow> = {}): OrderRow => ({
  code: CODE, createdAt: '2025-01-01T00:00:00.000Z', orderType: 'quote', consultReasons: '[]',
  customerName: 'Nguyễn An', customerPhone: '0913014605', customerEmail: 'an@example.com',
  customerNote: null, settings: null, dims: null, surfaceArea: null, volume: null, scale: 1,
  estimate: null, colorId: 3, colorName: 'Đỏ', colorHex: '#c62828', fileName: null, fileSize: null,
  fileDelivery: null, fileStatus: null, driveUrl: null, fingerprint: null, status: 'received',
  statusUpdatedAt: '2025-01-01T00:00:00.000Z',
  deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null, ...over,
})

const adminEnv = () =>
  makeEnv({
    ADMIN_SESSION_SECRET: 'sess', ADMIN_EMAILS: 'Trung@x.com, other@x.com',
    APPS_SCRIPT_URL: 'https://script/exec', PUBLIC_SITE_URL: 'https://site',
  })

const handler = createAdminHandler()
// Cookie phiên thật; mặc định cho email đầu tiên (chủ, chữ thường) của ADMIN_EMAILS.
const sessionCookie = async (secret = 'sess', email = 'trung@x.com') =>
  /__Host-admin_session=[^;]*/.exec(await makeSessionCookie(secret, email))![0]

type Env = ReturnType<typeof adminEnv>
async function call(env: Env, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { Cookie: await sessionCookie(), Origin: ORIGIN, ...headers }
  if (body !== undefined) h['content-type'] = 'application/json'
  const ctx = fakeCtx()
  const res = await handler.fetch(
    new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
    ctx,
  )
  // Chờ việc nền (mail cho chủ) xong để test kiểm tra được notified / fetch.
  await ctx.flush()
  return { res, body: (await res.clone().json().catch(() => null)) as Record<string, any> | null } // eslint-disable-line
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('xác thực', () => {
  it('không cookie → 401', async () => {
    const env = adminEnv()
    const res = await handler.fetch(new Request(ORIGIN + '/api/orders'), env, fakeCtx())
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false })
  })
  it('cookie hợp lệ → GET /api/auth/me 200', async () => {
    expect((await call(adminEnv(), 'GET', '/api/auth/me')).res.status).toBe(200)
  })
  it('/api/auth/me: chủ → { ok: true, owner: true }; admin phụ → đúng { ok: true }', async () => {
    const env = adminEnv()
    const owner = await call(env, 'GET', '/api/auth/me')
    expect(owner.res.status).toBe(200)
    expect(owner.body).toEqual({ ok: true, owner: true })
    const second = await call(env, 'GET', '/api/auth/me', undefined, { Cookie: await sessionCookie('sess', 'other@x.com') })
    expect(second.res.status).toBe(200)
    expect(second.body).toEqual({ ok: true })
    expect(Object.keys(second.body!)).toEqual(['ok'])
  })
  it('admin phụ dùng được API đơn hàng', async () => {
    const env = adminEnv()
    const r = await call(env, 'GET', '/api/orders', undefined, { Cookie: await sessionCookie('sess', 'other@x.com') })
    expect(r.res.status).toBe(200)
  })
  it('email bị bỏ khỏi ADMIN_EMAILS → phiên mất hiệu lực ở request kế tiếp', async () => {
    const env = adminEnv()
    const cookie = await sessionCookie('sess', 'other@x.com')
    expect((await call(env, 'GET', '/api/auth/me', undefined, { Cookie: cookie })).res.status).toBe(200)
    env.ADMIN_EMAILS = 'Trung@x.com'
    expect((await call(env, 'GET', '/api/auth/me', undefined, { Cookie: cookie })).res.status).toBe(401)
    expect((await call(env, 'GET', '/api/orders', undefined, { Cookie: cookie })).res.status).toBe(401)
  })
  it('ADMIN_EMAILS chỉ có dấu phẩy / khoảng trắng → 401 với mọi /api', async () => {
    const env = adminEnv()
    env.ADMIN_EMAILS = ' , ,'
    expect((await call(env, 'GET', '/api/auth/me')).res.status).toBe(401)
  })
  it('cookie rác / sai secret / email khác → 401', async () => {
    const env = adminEnv()
    expect((await call(env, 'GET', '/api/orders', undefined, { Cookie: '__Host-admin_session=abc' })).res.status).toBe(401)
    expect((await call(env, 'GET', '/api/orders', undefined, { Cookie: await sessionCookie('other') })).res.status).toBe(401)
    expect((await call(env, 'GET', '/api/orders', undefined, { Cookie: await sessionCookie('sess', 'stranger@x.com') })).res.status).toBe(401)
    expect((await call(env, 'GET', '/api/auth/me', undefined, { Cookie: '__Host-admin_session=abc' })).res.status).toBe(401)
  })
  it('thiếu ADMIN_SESSION_SECRET hoặc ADMIN_EMAILS → 401 với mọi /api', async () => {
    for (const k of ['ADMIN_SESSION_SECRET', 'ADMIN_EMAILS'] as const) {
      const env = adminEnv()
      env[k] = ''
      expect((await call(env, 'GET', '/api/orders')).res.status).toBe(401)
    }
  })
  it('POST thiếu Origin khớp → 403', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const bad = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' }, { Origin: 'https://evil.com' })
    expect(bad.res.status).toBe(403)
    const h = { Cookie: await sessionCookie(), 'content-type': 'application/json' }
    const none = await handler.fetch(
      new Request(ORIGIN + `/api/orders/${CODE}/status`, { method: 'POST', headers: h, body: '{"status":"paid"}' }),
      env, fakeCtx(),
    )
    expect(none.status).toBe(403)
    expect((await env.DB.prepare('SELECT status FROM orders').first<{ status: string }>())?.status).toBe('received')
  })
  it('đường ngoài /api đi về ASSETS', async () => {
    fakeAssets.calls.length = 0
    const res = await handler.fetch(new Request(ORIGIN + '/don'), adminEnv(), fakeCtx())
    expect(await res.text()).toBe('asset')
    expect(fakeAssets.calls).toHaveLength(1)
  })
})

describe('đổi trạng thái', () => {
  it('PUBLIC_SITE_URL có dấu / cuối: link tra cứu không có //', async () => {
    const env = { ...adminEnv(), PUBLIC_SITE_URL: 'https://site/' }
    await insertOrder(env.DB, row())
    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: null, hours: 2 })
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.text).toContain(`https://site/tra-cuu?ma=${CODE}`)
  })
  it('printing có email → event mới, gửi notifyStatus, email_sent 1', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: 'Bắt đầu in', hours: 2 })
    expect(res.status).toBe(200)
    expect(body?.ok).toBe(true)
    expect(body?.event).toMatchObject({ status: 'printing', note: 'Bắt đầu in', emailSent: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(sent.action).toBe('notifyStatus')
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.to).toBe('an@example.com')
    expect(data.subject).toBe(`[In 3D Trung] Đơn ${CODE}: Đang in 3D`)
    expect(data.text).toContain('Nguyễn An')
    expect(data.text).toContain('Đang in 3D')
    expect(data.text).toContain('Bắt đầu in')
    expect(data.text).toContain(`https://site/tra-cuu?ma=${CODE}`)
    expect(data.text).toContain('Liên hệ Zalo 0913014605')
    expect(data.text).toMatch(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/)
    const order = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(order?.order.status).toBe('printing')
    expect(order?.events).toHaveLength(2)
    expect(order?.events[1].emailSent).toBe(1)
  })
  it('không có ghi chú → email không có dòng ghi chú', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.text).not.toContain('Ghi chú')
  })
  it('Apps Script lỗi → vẫn ok, email_sent 0', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    fetchMock.mockRejectedValue(new Error('boom'))
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', hours: 2 })
    expect(res.status).toBe(200)
    expect(body?.event.emailSent).toBe(0)
    expect((await env.DB.prepare('SELECT email_sent FROM order_events ORDER BY id DESC').first<{ email_sent: number }>())?.email_sent).toBe(0)
  })
  it('đơn không email → không gọi Apps Script, email_sent null', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    const { body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(body?.event.emailSent).toBeNull()
  })
  it('cancelled rồi về paid → 3 event, status paid', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'cancelled' })
    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    const o = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(o?.order.status).toBe('paid')
    expect(o?.events.map((e: { status: string }) => e.status)).toEqual(['received', 'cancelled', 'paid'])
  })
  it("status 'xyz' → 400; đơn không có → 404; note cắt 500", async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    expect((await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'xyz' })).res.status).toBe(400)
    expect((await call(env, 'POST', '/api/orders/P3D-250101-ZZZZ/status', { status: 'paid' })).res.status).toBe(404)
    const { body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid', note: 'x'.repeat(600) })
    expect(body?.event.note).toHaveLength(500)
  })
})

describe('giá chốt & email thanh toán', () => {
  const validQuote = { total: 145000, grams: 42.5, hours: 2.5, materialColor: 'PLA - Đen' }

  it('POST /status paid kèm quote + sendEmail: true → lưu 4 cột final_*, gửi HTML VietQR, emailSent 1', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, {
      status: 'paid',
      note: 'Đã kiểm tra file',
      sendEmail: true,
      quote: validQuote,
    })
    expect(res.status).toBe(200)
    expect(body?.ok).toBe(true)
    expect(body?.event).toMatchObject({ status: 'paid', note: 'Đã kiểm tra file', emailSent: 1 })
    expect(body?.quote).toEqual({
      finalTotal: 145000,
      finalGrams: 42.5,
      finalHours: 2.5,
      finalMaterialColor: 'PLA - Đen',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(sent.action).toBe('notifyStatus')
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.to).toBe('an@example.com')
    expect(data.html).toContain('https://img.vietqr.io/image/')
    expect(data.html).toContain('amount=145000')
    expect(data.html).toContain('PLA - Đen')
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order).toMatchObject({
      status: 'paid',
      finalTotal: 145000,
      finalGrams: 42.5,
      finalHours: 2.5,
      finalMaterialColor: 'PLA - Đen',
    })
  })

  it('POST /status paid kèm quote + sendEmail: false → lưu DB, không gọi Apps Script, emailSent null', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, {
      status: 'paid',
      sendEmail: false,
      quote: validQuote,
    })
    expect(res.status).toBe(200)
    expect(body?.event).toMatchObject({ status: 'paid', emailSent: null })
    expect(body?.quote).toEqual({
      finalTotal: 145000,
      finalGrams: 42.5,
      finalHours: 2.5,
      finalMaterialColor: 'PLA - Đen',
    })
    expect(fetchMock).not.toHaveBeenCalled()
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order).toMatchObject({
      status: 'paid',
      finalTotal: 145000,
      finalGrams: 42.5,
      finalHours: 2.5,
      finalMaterialColor: 'PLA - Đen',
    })
  })

  it('POST /status printing + sendEmail: false → không gọi Apps Script, emailSent null', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, {
      status: 'printing',
      sendEmail: false,
      hours: 2,
    })
    expect(res.status).toBe(200)
    expect(body?.event).toMatchObject({ status: 'printing', emailSent: null })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('POST /status paid không gửi quote nhưng đơn đã có đủ 4 cột final_* → vẫn gửi email thanh toán VietQR', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    await call(env, 'PATCH', `/api/orders/${CODE}/quote`, { ...validQuote, sendEmail: false })
    expect(fetchMock).not.toHaveBeenCalled()
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    expect(res.status).toBe(200)
    expect(body?.event.emailSent).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.html).toContain('https://img.vietqr.io/image/')
    expect(data.html).toContain('amount=145000')
  })

  it('PATCH /quote mặc định hoặc sendEmail: false → cập nhật 4 cột, không tạo event mới, không gửi mail', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const r1 = await call(env, 'PATCH', `/api/orders/${CODE}/quote`, validQuote)
    expect(r1.res.status).toBe(200)
    expect(r1.body).toEqual({
      ok: true,
      quote: { finalTotal: 145000, finalGrams: 42.5, finalHours: 2.5, finalMaterialColor: 'PLA - Đen' },
      emailSent: false,
    })
    expect(fetchMock).not.toHaveBeenCalled()

    const r2 = await call(env, 'PATCH', `/api/orders/${CODE}/quote`, {
      total: 160000, grams: 50, hours: 3, materialColor: '  PETG - Trắng  ', sendEmail: false,
    })
    expect(r2.res.status).toBe(200)
    expect(r2.body?.quote).toEqual({
      finalTotal: 160000, finalGrams: 50, finalHours: 3, finalMaterialColor: 'PETG - Trắng',
    })
    expect(fetchMock).not.toHaveBeenCalled()

    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order).toMatchObject({
      status: 'received',
      finalTotal: 160000,
      finalGrams: 50,
      finalHours: 3,
      finalMaterialColor: 'PETG - Trắng',
    })
    expect(detail?.events).toHaveLength(1)
  })

  it('PATCH /quote với sendEmail: true → cập nhật 4 cột và gửi email HTML thanh toán', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'PATCH', `/api/orders/${CODE}/quote`, {
      ...validQuote,
      note: 'Gửi lại báo giá chốt',
      sendEmail: true,
    })
    expect(res.status).toBe(200)
    expect(body).toEqual({
      ok: true,
      quote: { finalTotal: 145000, finalGrams: 42.5, finalHours: 2.5, finalMaterialColor: 'PLA - Đen' },
      emailSent: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(sent.action).toBe('notifyStatus')
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.to).toBe('an@example.com')
    expect(data.html).toContain('https://img.vietqr.io/image/')
    expect(data.html).toContain('Gửi lại báo giá chốt')
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.events).toHaveLength(1)
  })

  it('PATCH /quote: Apps Script lỗi vẫn lưu DB và trả 200 với emailSent: false; đơn không có → 404', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    fetchMock.mockRejectedValue(new Error('network'))
    const r = await call(env, 'PATCH', `/api/orders/${CODE}/quote`, { ...validQuote, sendEmail: true })
    expect(r.res.status).toBe(200)
    expect(r.body?.emailSent).toBe(false)
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.finalTotal).toBe(145000)

    expect((await call(env, 'PATCH', '/api/orders/P3D-250101-ZZZZ/quote', validQuote)).res.status).toBe(404)
  })

  it('validate quote sai → 400 trên cả /status và /quote, DB không đổi', async () => {
    const badQuotes = [
      { ...validQuote, total: 0 },
      { ...validQuote, total: 150 },
      { ...validQuote, total: 100.5 },
      { ...validQuote, total: 1_000_000_001 },
      { ...validQuote, grams: -1 },
      { ...validQuote, grams: 100_001 },
      { ...validQuote, hours: 0 },
      { ...validQuote, hours: 10_001 },
      { ...validQuote, materialColor: '   ' },
      { ...validQuote, materialColor: 'a'.repeat(121) },
    ]
    const env = adminEnv()
    await insertOrder(env.DB, row())
    for (const q of badQuotes) {
      const s = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid', quote: q })
      expect(s.res.status).toBe(400)
      expect(s.body?.ok).toBe(false)
      expect(typeof s.body?.error).toBe('string')

      const p = await call(env, 'PATCH', `/api/orders/${CODE}/quote`, q)
      expect(p.res.status).toBe(400)
      expect(p.body?.ok).toBe(false)
      expect(typeof p.body?.error).toBe('string')
    }
    expect(fetchMock).not.toHaveBeenCalled()
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.status).toBe('received')
    expect(detail?.order.finalTotal).toBeNull()
    expect(detail?.events).toHaveLength(1)
  })
})

describe('giờ in & đã thu tiền', () => {
  it('printing khi đơn chưa có final_hours và không gửi hours → 400 "Cần nhập số giờ in", DB không đổi', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing' })
    expect(res.status).toBe(400)
    expect(body).toEqual({ ok: false, error: 'Cần nhập số giờ in' })
    expect(fetchMock).not.toHaveBeenCalled()
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.status).toBe('received')
    expect(detail?.order.finalHours).toBeNull()
    expect(detail?.order.printStartedAt).toBeNull()
    expect(detail?.events).toHaveLength(1)
  })

  it('printing kèm hours: 3.5 → 200, final_hours 3.5, order.printStartedAt có giá trị', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', hours: 3.5 })
    expect(res.status).toBe(200)
    expect(body?.ok).toBe(true)
    expect(body?.order).toMatchObject({ status: 'printing', finalHours: 3.5, paidAt: null })
    expect(typeof body?.order.printStartedAt).toBe('string')
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.finalHours).toBe(3.5)
    expect(detail?.order.printStartedAt).toBe(body?.order.printStartedAt)
  })

  it('printing khi đơn đã có final_hours > 0 → 200 không cần hours (kể cả printing → printing)', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    await call(env, 'PATCH', `/api/orders/${CODE}/quote`, {
      total: 120000, grams: 30, hours: 4, materialColor: 'PLA - Đỏ',
    })
    const r1 = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing' })
    expect(r1.res.status).toBe(200)
    expect(r1.body?.order).toMatchObject({ status: 'printing', finalHours: 4 })
    expect(typeof r1.body?.order.printStartedAt).toBe('string')

    const r2 = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: 'In lại' })
    expect(r2.res.status).toBe(200)
    expect(r2.body?.order.printStartedAt).toBe(r1.body?.order.printStartedAt)
    expect(r2.body?.order.finalHours).toBe(4)
  })

  it('hours 0 / -1 / 10001 / "3" → 400 "Thời gian in phải lớn hơn 0 và không quá 10.000 giờ"', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    for (const bad of [0, -1, 10_001, '3']) {
      const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', hours: bad })
      expect(res.status).toBe(400)
      expect(body).toEqual({ ok: false, error: 'Thời gian in phải lớn hơn 0 và không quá 10.000 giờ' })
    }
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.status).toBe('received')
    expect(detail?.events).toHaveLength(1)
  })

  it('markPaid: true với done → order.paidAt có giá trị; với printing → 400', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    const bad = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', hours: 2, markPaid: true })
    expect(bad.res.status).toBe(400)
    expect(bad.body).toEqual({ ok: false, error: 'Chỉ đánh dấu đã thu tiền khi chuyển sang Đang giao hàng hoặc Hoàn tất' })

    const badType = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'done', markPaid: 'yes' })
    expect(badType.res.status).toBe(400)

    const ok = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'done', markPaid: true })
    expect(ok.res.status).toBe(200)
    expect(ok.body?.order.status).toBe('done')
    expect(typeof ok.body?.order.paidAt).toBe('string')
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.paidAt).toBe(ok.body?.order.paidAt)
  })

  it('confirmed → order.paidAt có giá trị, gửi statusEmail (không phải paymentEmail)', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    await call(env, 'PATCH', `/api/orders/${CODE}/quote`, {
      total: 150000, grams: 40, hours: 2, materialColor: 'PLA - Đỏ',
    })
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'confirmed' })
    expect(res.status).toBe(200)
    expect(body?.order.status).toBe('confirmed')
    expect(typeof body?.order.paidAt).toBe('string')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.html).toBeUndefined()
    expect(data.text).toContain('Đã thanh toán')
  })

  it('PATCH /payment { paid: true } → paidAt, audit order.payment { paid: true, before: null, after }', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ status: 'printing' }))
    const { res, body } = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })
    expect(res.status).toBe(200)
    expect(body?.ok).toBe(true)
    expect(typeof body?.paidAt).toBe('string')
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.paidAt).toBe(body?.paidAt)
    const audit = await env.DB
      .prepare('SELECT action, target, detail FROM admin_audit ORDER BY id DESC LIMIT 1')
      .first<{ action: string; target: string; detail: string }>()
    expect(audit).toMatchObject({ action: 'order.payment', target: CODE })
    expect(JSON.parse(audit!.detail)).toEqual({ paid: true, before: null, after: body?.paidAt })
  })

  it('PATCH /payment lần hai giữ nguyên paidAt; { paid: false } → null; đơn chưa thu bỏ đánh dấu vẫn 200 và null', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ status: 'shipping' }))
    const r0 = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: false })
    expect(r0.res.status).toBe(200)
    expect(r0.body).toEqual({ ok: true, paidAt: null })

    const r1 = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })
    expect(r1.res.status).toBe(200)
    const firstPaidAt = r1.body?.paidAt as string
    expect(typeof firstPaidAt).toBe('string')

    const r2 = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })
    expect(r2.res.status).toBe(200)
    expect(r2.body?.paidAt).toBe(firstPaidAt)

    const r3 = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: false })
    expect(r3.res.status).toBe(200)
    expect(r3.body).toEqual({ ok: true, paidAt: null })
    const detail = (await call(env, 'GET', `/api/orders/${CODE}`)).body
    expect(detail?.order.paidAt).toBeNull()
  })

  it('PATCH /payment: body sai → 400; đơn không có → 404; đơn received/paid/confirmed/cancelled không cho đánh dấu → 400', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: 'true' })).res.status).toBe(400)
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/payment`, {})).res.status).toBe(400)
    expect((await call(env, 'GET', `/api/orders/${CODE}/payment`)).res.status).toBe(404)
    expect((await call(env, 'PATCH', '/api/orders/P3D-250101-ZZZZ/payment', { paid: true })).res.status).toBe(404)

    const onReceived = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })
    expect(onReceived.res.status).toBe(400)
    expect(onReceived.body?.error).toContain('Chỉ đánh dấu đã thu tiền')
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).body?.order.paidAt).toBeNull()

    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid', sendEmail: false })
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })).res.status).toBe(400)

    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'confirmed', sendEmail: false })
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })).res.status).toBe(400)

    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'cancelled' })
    const cancelled = await call(env, 'PATCH', `/api/orders/${CODE}/payment`, { paid: true })
    expect(cancelled.res.status).toBe(400)
    expect(cancelled.body).toEqual({ ok: false, error: 'Đơn đã huỷ' })
  })

  it('PATCH /schedule: đặt dueDate, cập nhật lại, xoá bằng null, ghi audit order.schedule', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())

    const r1 = await call(env, 'PATCH', `/api/orders/${CODE}/schedule`, { dueDate: '2026-12-15' })
    expect(r1.res.status).toBe(200)
    expect(r1.body).toEqual({ ok: true, dueDate: '2026-12-15' })
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).body?.order.dueDate).toBe('2026-12-15')

    const a1 = await env.DB
      .prepare('SELECT action, target, detail FROM admin_audit ORDER BY id DESC LIMIT 1')
      .first<{ action: string; target: string; detail: string }>()
    expect(a1).toMatchObject({ action: 'order.schedule', target: CODE })
    expect(JSON.parse(a1!.detail)).toEqual({ before: null, after: '2026-12-15' })

    const r2 = await call(env, 'PATCH', `/api/orders/${CODE}/schedule`, { dueDate: null })
    expect(r2.res.status).toBe(200)
    expect(r2.body).toEqual({ ok: true, dueDate: null })
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).body?.order.dueDate).toBeNull()

    const a2 = await env.DB
      .prepare('SELECT action, target, detail FROM admin_audit ORDER BY id DESC LIMIT 1')
      .first<{ action: string; target: string; detail: string }>()
    expect(a2).toMatchObject({ action: 'order.schedule', target: CODE })
    expect(JSON.parse(a2!.detail)).toEqual({ before: '2026-12-15', after: null })
  })

  it('PATCH /schedule: ngày không hợp lệ (2026-02-30, 2026-13-01, chuỗi rác) → 400; đơn không có → 404; GET → 404', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-1-5', 'abc', 123, undefined]) {
      const r = await call(env, 'PATCH', `/api/orders/${CODE}/schedule`, bad === undefined ? {} : { dueDate: bad })
      expect(r.res.status).toBe(400)
      expect(r.body).toEqual({ ok: false, error: 'Ngày hạn giao không hợp lệ' })
    }
    expect((await call(env, 'GET', `/api/orders/${CODE}/schedule`)).res.status).toBe(404)
    expect((await call(env, 'PATCH', '/api/orders/P3D-250101-ZZZZ/schedule', { dueDate: '2026-12-15' })).res.status).toBe(404)
  })
})

describe('xoá đơn', () => {
  it('confirm sai → 400, đơn còn; đúng → đơn và events mất, không gửi mail', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    expect((await call(env, 'DELETE', `/api/orders/${CODE}`, { confirm: 'nope' })).res.status).toBe(400)
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).res.status).toBe(200)
    expect((await call(env, 'DELETE', `/api/orders/${CODE}`, { confirm: CODE })).res.status).toBe(200)
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).res.status).toBe(404)
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM order_events').first<{ n: number }>())?.n).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('màu', () => {
  it('PATCH màu 3 không đổi color_hex của đơn cũ', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const p = await call(env, 'PATCH', '/api/colors/3', { hex: '#ff0000' })
    expect(p.body?.color).toMatchObject({ id: 3, hex: '#ff0000' })
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).body?.order.colorHex).toBe('#c62828')
  })
  it('GET trả cả màu ẩn; POST thêm sort=max+1; hex sai / tên sai → 400', async () => {
    const env = adminEnv()
    await call(env, 'PATCH', '/api/colors/4', { active: 0 })
    const list = (await call(env, 'GET', '/api/colors')).body
    expect(list?.colors).toHaveLength(4)
    expect(list?.colors[3]).toMatchObject({ id: 4, active: 0 })
    const c = await call(env, 'POST', '/api/colors', { name: 'Xanh', hex: '#00FF00' })
    expect(c.body?.color).toMatchObject({ name: 'Xanh', hex: '#00FF00', sort: 5, active: 1 })
    expect((await call(env, 'POST', '/api/colors', { name: 'Xanh', hex: 'red' })).res.status).toBe(400)
    expect((await call(env, 'POST', '/api/colors', { name: '', hex: '#00ff00' })).res.status).toBe(400)
    expect((await call(env, 'POST', '/api/colors', { name: 'x'.repeat(31), hex: '#00ff00' })).res.status).toBe(400)
    expect((await call(env, 'PATCH', '/api/colors/2', { hex: 'zzz' })).res.status).toBe(400)
    expect((await call(env, 'PATCH', '/api/colors/99', { name: 'A' })).res.status).toBe(404)
  })
  it('không có route xoá màu', async () => {
    const { res } = await call(adminEnv(), 'DELETE', '/api/colors/1')
    expect(res.status).toBe(404)
  })
})

describe('danh sách', () => {
  it('lọc status, tìm q theo SĐT/tên/mã, phân trang', async () => {
    const env = adminEnv()
    for (let i = 0; i < 31; i++) {
      const n = String(i).padStart(2, '0')
      await insertOrder(env.DB, row({
        code: `P3D-2501${n}-AAAA`, createdAt: `2025-01-01T00:00:${n}.000Z`, status: i === 5 ? 'printing' : 'received',
        fileStatus: i === 3 ? 'pending' : null,
        customerName: i === 7 ? 'Lê Văn B' : 'Nguyễn An', customerPhone: i === 9 ? '0987654321' : '0913014605',
      }))
    }
    const printing = (await call(env, 'GET', '/api/orders?status=printing')).body
    expect(printing?.total).toBe(1)
    expect(printing?.orders[0].code).toBe('P3D-250105-AAAA')
    expect((await call(env, 'GET', '/api/orders?q=0913')).body?.total).toBe(30)
    expect((await call(env, 'GET', '/api/orders?q=%2B84987654321')).body?.total).toBe(1)
    expect((await call(env, 'GET', '/api/orders?q=Lê')).body?.total).toBe(1)
    expect((await call(env, 'GET', '/api/orders?q=250107')).body?.total).toBe(1)
    expect((await call(env, 'GET', '/api/orders?q=%25')).body?.total).toBe(0)
    expect((await call(env, 'GET', '/api/orders?q=0913&status=received')).body?.total).toBe(29)
    const p1 = (await call(env, 'GET', '/api/orders')).body
    expect(p1).toMatchObject({ total: 31, page: 1, pageSize: 30 })
    expect(p1?.orders).toHaveLength(30)
    expect(p1?.orders[0].code).toBe('P3D-250130-AAAA')
    expect(p1?.orders.find((o: { code: string }) => o.code === 'P3D-250103-AAAA')?.fileStatus).toBe('pending')
    const p2 = (await call(env, 'GET', '/api/orders?page=2')).body
    expect(p2?.orders).toHaveLength(1)
  })

  it('GET /api/orders?active=1 và status=active: lọc đơn đang chạy, hỗ trợ q, trả trường Kanban', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({
      code: 'P3D-250101-ACT1', createdAt: '2025-01-01T01:00:00.000Z', status: 'received',
      customerName: 'Lê Minh', estimate: JSON.stringify({ total: 95_000 }),
    }))
    await insertOrder(env.DB, row({
      code: 'P3D-250101-ACT2', createdAt: '2025-01-01T02:00:00.000Z', status: 'printing',
      customerName: 'Nguyễn An',
    }))
    await insertOrder(env.DB, row({
      code: 'P3D-250101-DONE', createdAt: '2025-01-01T03:00:00.000Z', status: 'done',
    }))
    await insertOrder(env.DB, row({
      code: 'P3D-250101-CANC', createdAt: '2025-01-01T04:00:00.000Z', status: 'cancelled',
    }))
    await env.DB.prepare('UPDATE orders SET due_date = ?, final_hours = ?, final_total = ? WHERE code = ?')
      .bind('2025-01-12', 4.5, 160_000, 'P3D-250101-ACT2')
      .run()

    const active = await call(env, 'GET', '/api/orders?active=1')
    expect(active.res.status).toBe(200)
    expect(active.body?.ok).toBe(true)
    expect(active.body?.truncated).toBe(false)
    expect(active.body?.orders.map((o: { code: string }) => o.code)).toEqual(['P3D-250101-ACT2', 'P3D-250101-ACT1'])
    expect(active.body?.orders[0]).toMatchObject({
      code: 'P3D-250101-ACT2',
      finalTotal: 160_000,
      estimateTotal: null,
      finalHours: 4.5,
      dueDate: '2025-01-12',
      printStartedAt: null,
      paidAt: null,
    })
    expect(active.body?.orders[1]).toMatchObject({
      code: 'P3D-250101-ACT1',
      finalTotal: null,
      estimateTotal: 95_000,
    })
    expect(active.body?.orders[0]).not.toHaveProperty('customerEmail')

    const searched = await call(env, 'GET', '/api/orders?active=1&q=Minh')
    expect(searched.body?.orders.map((o: { code: string }) => o.code)).toEqual(['P3D-250101-ACT1'])

    const listActive = await call(env, 'GET', '/api/orders?status=active')
    expect(listActive.res.status).toBe(200)
    expect(listActive.body?.total).toBe(2)
    expect(listActive.body?.orders.map((o: { code: string }) => o.code)).toEqual(['P3D-250101-ACT2', 'P3D-250101-ACT1'])
  })
})

describe('chi tiết đơn nhiều file', () => {
  it('admin detail của đơn cũ chưa có file/món: tự bổ sung 1 file + 1 món', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ fileName: 'old.stl', fileSize: 9, fileDelivery: 'upload', fileStatus: 'pending' }))
    const { res, body } = await call(env, 'GET', `/api/orders/${CODE}`)
    expect(res.status).toBe(200)
    expect(body!.files).toHaveLength(1)
    expect(body!.items).toHaveLength(1)
    const again = await call(env, 'GET', `/api/orders/${CODE}`)
    expect(again.body!.files).toHaveLength(1)
    expect(again.body!.items).toHaveLength(1)
  })

  it('admin detail returns files and items', async () => {
    const env = adminEnv()
    const f: OrderFileRow = {
      orderCode: CODE, fileNo: 1, role: 'source', fileName: 'a.stl', fileSize: 5, fileType: 'stl',
      fileDelivery: 'upload', fileStatus: 'pending', driveUrl: null,
    }
    const it: OrderItemRow = {
      orderCode: CODE, itemNo: 1, fileNo: 1, name: 'a.stl', dims: '{}', volume: 1, surfaceArea: 1, scale: 1, orient: 'auto',
      infillPercent: 15, wallLoops: 2, support: 0, quantity: 3, placements: null, footprint: null,
    }
    await insertOrder(env.DB, row(), [f], [it])
    const { body } = await call(env, 'GET', `/api/orders/${CODE}`)
    expect(body?.files).toEqual([f])
    expect(body?.items).toEqual([it])
    expect(body?.order.code).toBe(CODE)
  })
})

describe('lịch sử thay đổi', () => {
  type AuditRow = { id: number; actor: string; action: string; target: string; detail: string; notified: number | null }
  const audits = async (env: Env) =>
    (await env.DB.prepare('SELECT id, actor, action, target, detail, notified FROM admin_audit ORDER BY id').all<AuditRow>()).results
  const callAs = async (env: Env, method: string, path: string, body?: unknown) =>
    call(env, method, path, body, { Cookie: await sessionCookie('sess', 'other@x.com') })
  // Các lần gọi Apps Script gửi tới email chủ.
  const ownerMails = () =>
    fetchMock.mock.calls
      .map((c) => {
        const sent = JSON.parse(c[1].body)
        return typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
      })
      .filter((d) => d.to === 'trung@x.com')

  it('admin phụ đổi trạng thái → 1 dòng order.status, mail cho chủ, phản hồi giống hệt chủ', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const r = await callAs(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: 'Bắt đầu in', hours: 2 })
    expect(r.res.status).toBe(200)
    const a = await audits(env)
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ actor: 'other@x.com', action: 'order.status', target: CODE, notified: 1 })
    expect(JSON.parse(a[0].detail)).toEqual({ from: 'received', to: 'printing', note: 'Bắt đầu in', sendEmail: true, customerEmailed: true, hours: 2 })
    const mails = ownerMails()
    expect(mails).toHaveLength(1)
    expect(mails[0].subject).toBe(`[In 3D Trung] other@x.com đã đổi đơn ${CODE} sang Đang in 3D`)
    expect(mails[0].text).toContain(`${ORIGIN}/#/orders/${CODE}`)

    const env2 = adminEnv()
    await insertOrder(env2.DB, row())
    const o = await call(env2, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: 'Bắt đầu in', hours: 2 })
    const strip = (b: Record<string, unknown> | null) => ({
      ...b,
      event: { ...(b?.event as object), createdAt: '' },
      order: { ...(b?.order as object), printStartedAt: '' },
    })
    expect(Object.keys(r.body!)).toEqual(Object.keys(o.body!))
    expect(strip(r.body)).toEqual(strip(o.body))
    expect([...r.res.headers]).toEqual([...o.res.headers])
    expect((await audits(env2))[0]).toMatchObject({ actor: 'trung@x.com', notified: null })
  })

  it('admin phụ đổi trạng thái: phản hồi trả về khi mail cho chủ còn đang gửi (waitUntil)', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    let release!: () => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = () => r(new Response('{"ok":true}')))))
    const ctx = fakeCtx()
    const res = await handler.fetch(
      new Request(ORIGIN + `/api/orders/${CODE}/status`, {
        method: 'POST',
        headers: { Cookie: await sessionCookie('sess', 'other@x.com'), Origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'paid' }),
      }),
      env,
      ctx,
    )
    expect(res.status).toBe(200)
    expect((await audits(env))[0]).toMatchObject({ action: 'order.status', notified: null })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    release()
    await ctx.flush()
    expect((await audits(env))[0].notified).toBe(1)
  })

  it('Apps Script lỗi khi gửi mail cho chủ → vẫn 200, phản hồi như thường, notified 0', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ customerEmail: null }))
    fetchMock.mockRejectedValue(new Error('timeout'))
    const r = await callAs(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    expect(r.res.status).toBe(200)
    expect(Object.keys(r.body!)).toEqual(['ok', 'event', 'order'])
    expect(r.body?.event).toMatchObject({ status: 'paid', emailSent: null })
    const a = await audits(env)
    expect(a[0]).toMatchObject({ action: 'order.status', notified: 0 })
    expect(JSON.parse(a[0].detail).customerEmailed).toBe(false)
  })

  it('không có APPS_SCRIPT_URL → vẫn 200, notified 0', async () => {
    const env = { ...adminEnv(), APPS_SCRIPT_URL: '' }
    await insertOrder(env.DB, row())
    const r = await callAs(env, 'POST', `/api/orders/${CODE}/status`, { status: 'paid' })
    expect(r.res.status).toBe(200)
    expect((await audits(env))[0].notified).toBe(0)
  })

  it('admin phụ xoá đơn → đơn mất, dòng order.delete có ảnh chụp đơn', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ estimate: JSON.stringify({ total: 125000 }), status: 'paid' }))
    const r = await callAs(env, 'DELETE', `/api/orders/${CODE}`, { confirm: CODE })
    expect(r.res.status).toBe(200)
    expect(r.body).toEqual({ ok: true })
    expect((await call(env, 'GET', `/api/orders/${CODE}`)).res.status).toBe(404)
    const a = await audits(env)
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ actor: 'other@x.com', action: 'order.delete', target: CODE, notified: 1 })
    expect(JSON.parse(a[0].detail)).toEqual({
      code: CODE, customerName: 'Nguyễn An', customerPhone: '0913014605', status: 'paid', total: 125000,
      createdAt: '2025-01-01T00:00:00.000Z',
    })
    const mails = ownerMails()
    expect(mails).toHaveLength(1)
    expect(mails[0].subject).toBe(`[In 3D Trung] other@x.com đã xoá đơn ${CODE}`)
    expect(mails[0].text).not.toContain('#/orders/')
  })

  it('chủ xoá đơn không có tạm tính → total null, notified NULL', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    await call(env, 'DELETE', `/api/orders/${CODE}`, { confirm: CODE })
    const a = await audits(env)
    expect(JSON.parse(a[0].detail).total).toBeNull()
    expect(a[0].notified).toBeNull()
  })

  it('xoá đơn có giá chốt → audit order.delete ưu tiên finalTotal thay vì estimate.total', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row({ estimate: JSON.stringify({ total: 125000 }) }))
    await call(env, 'PATCH', `/api/orders/${CODE}/quote`, {
      total: 180000, grams: 40, hours: 2, materialColor: 'PLA - Trắng',
    })
    await call(env, 'DELETE', `/api/orders/${CODE}`, { confirm: CODE })
    const a = await audits(env)
    const del = a.find((x) => x.action === 'order.delete')
    expect(del).toBeDefined()
    expect(JSON.parse(del!.detail).total).toBe(180000)
  })

  it('tạo / sửa màu → color.create / color.update có before/after', async () => {
    const env = adminEnv()
    const c = await callAs(env, 'POST', '/api/colors', { name: 'Xanh', hex: '#00ff00' })
    expect(c.res.status).toBe(200)
    const p = await callAs(env, 'PATCH', '/api/colors/3', { hex: '#ff0000', active: 0 })
    expect(p.body?.color).toMatchObject({ id: 3, hex: '#ff0000', active: 0 })
    const a = await audits(env)
    expect(a.map((x) => x.action)).toEqual(['color.create', 'color.update'])
    expect(a[0]).toMatchObject({ target: String(c.body?.color.id), notified: 1 })
    expect(JSON.parse(a[0].detail)).toEqual({ name: 'Xanh', hex: '#00ff00' })
    expect(a[1].target).toBe('3')
    expect(JSON.parse(a[1].detail)).toEqual({
      before: { name: 'Đỏ', hex: '#c62828', active: 1, sort: 3 },
      after: { name: 'Đỏ', hex: '#ff0000', active: 0, sort: 3 },
    })
    expect(ownerMails().map((m) => m.subject)).toEqual([
      '[In 3D Trung] other@x.com đã thêm màu Xanh',
      '[In 3D Trung] other@x.com đã sửa màu Đỏ',
    ])
  })

  it('POST /api/colors/swap → đổi sort hai màu, đúng 1 dòng color.reorder, đúng 1 mail', async () => {
    const env = adminEnv()
    const r = await callAs(env, 'POST', '/api/colors/swap', { a: 3, b: 4 })
    expect(r.res.status).toBe(200)
    expect(r.body).toEqual({
      ok: true,
      a: { id: 3, name: 'Đỏ', hex: '#c62828', sort: 4, active: 1 },
      b: { id: 4, name: 'Nâu', hex: '#6d4c41', sort: 3, active: 1 },
    })
    const list = (await call(env, 'GET', '/api/colors')).body
    expect(list?.colors.map((c: { id: number }) => c.id)).toEqual([1, 2, 4, 3])
    const a = await audits(env)
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ action: 'color.reorder', notified: 1 })
    expect(JSON.parse(a[0].detail)).toEqual({
      a: { id: 3, name: 'Đỏ', sortBefore: 3, sortAfter: 4 },
      b: { id: 4, name: 'Nâu', sortBefore: 4, sortAfter: 3 },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(ownerMails()[0].subject).toBe('[In 3D Trung] other@x.com đã đổi thứ tự màu Đỏ và Nâu')
  })

  it('swap sai dữ liệu → 400, màu không tồn tại → 404, không đổi gì', async () => {
    const env = adminEnv()
    expect((await callAs(env, 'POST', '/api/colors/swap', { a: 3 })).res.status).toBe(400)
    expect((await callAs(env, 'POST', '/api/colors/swap', { a: 3, b: 3 })).res.status).toBe(400)
    expect((await callAs(env, 'POST', '/api/colors/swap', { a: '3', b: 4 })).res.status).toBe(400)
    expect((await callAs(env, 'POST', '/api/colors/swap', { a: 3, b: 99 })).res.status).toBe(404)
    const list = (await call(env, 'GET', '/api/colors')).body
    expect(list?.colors.map((c: { sort: number }) => c.sort)).toEqual([1, 2, 3, 4])
    expect(await audits(env)).toHaveLength(0)
  })

  it('thao tác lỗi (trạng thái sai, đơn không có, confirm sai, màu sai) → không có dòng lịch sử', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    expect((await callAs(env, 'POST', `/api/orders/${CODE}/status`, { status: 'xyz' })).res.status).toBe(400)
    expect((await callAs(env, 'POST', '/api/orders/P3D-250101-ZZZZ/status', { status: 'paid' })).res.status).toBe(404)
    expect((await callAs(env, 'DELETE', `/api/orders/${CODE}`, { confirm: 'nope' })).res.status).toBe(400)
    expect((await callAs(env, 'DELETE', '/api/orders/P3D-250101-ZZZZ', { confirm: 'P3D-250101-ZZZZ' })).res.status).toBe(404)
    expect((await callAs(env, 'POST', '/api/colors', { name: '', hex: '#00ff00' })).res.status).toBe(400)
    expect((await callAs(env, 'PATCH', '/api/colors/2', { hex: 'zzz' })).res.status).toBe(400)
    expect((await callAs(env, 'PATCH', '/api/colors/99', { name: 'A' })).res.status).toBe(404)
    expect(await audits(env)).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('GET /api/audit (chỉ chủ)', () => {
  const secondCookie = async () => ({ Cookie: await sessionCookie('sess', 'other@x.com') })
  const seed = async (env: Env, n: number) => {
    for (let i = 1; i <= n; i++) {
      await env.DB.prepare('INSERT INTO admin_audit (at, actor, action, target, detail, notified) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(`2026-11-30T00:${String(i % 60).padStart(2, '0')}:00.000Z`, 'other@x.com', 'order.status', CODE, JSON.stringify({ from: 'received', to: 'paid', n: i }), i === 1 ? 0 : null)
        .run()
    }
  }

  it('admin phụ → 404 và body y hệt route không tồn tại', async () => {
    const env = adminEnv()
    await seed(env, 2)
    const unknown = await call(env, 'GET', '/api/khong-co')
    const r = await call(env, 'GET', '/api/audit', undefined, await secondCookie())
    expect(r.res.status).toBe(404)
    expect(r.res.status).toBe(unknown.res.status)
    expect(await r.res.clone().text()).toBe(await unknown.res.clone().text())
  })

  it('chủ → mới nhất trước, detail đã parse, notified giữ nguyên', async () => {
    const env = adminEnv()
    await seed(env, 3)
    const r = await call(env, 'GET', '/api/audit')
    expect(r.res.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, page: 1, pageSize: 50, total: 3 })
    expect(r.body!.entries.map((e: { detail: { n: number } }) => e.detail.n)).toEqual([3, 2, 1])
    expect(r.body!.entries[2]).toMatchObject({ actor: 'other@x.com', action: 'order.status', target: CODE, notified: 0, detail: { from: 'received', to: 'paid', n: 1 } })
    expect(r.body!.entries[0].notified).toBeNull()
  })

  it('phân trang 50 dòng; page lỗi → trang 1', async () => {
    const env = adminEnv()
    await seed(env, 55)
    const p1 = await call(env, 'GET', '/api/audit?page=1')
    const p2 = await call(env, 'GET', '/api/audit?page=2')
    expect(p1.body!.entries).toHaveLength(50)
    expect(p2.body!.entries).toHaveLength(5)
    expect(p2.body).toMatchObject({ page: 2, total: 55 })
    expect(p2.body!.entries[4].detail.n).toBe(1)
    for (const bad of ['abc', '0', '-3']) {
      const r = await call(env, 'GET', `/api/audit?page=${bad}`)
      expect(r.body).toMatchObject({ page: 1 })
      expect(r.body!.entries).toHaveLength(50)
    }
  })

  it('page quá lớn (Infinity, vượt số nguyên an toàn) → trang 1, không 500', async () => {
    const env = adminEnv()
    await seed(env, 3)
    for (const bad of ['1e400', '1e300', '9007199254740993']) {
      const r = await call(env, 'GET', `/api/audit?page=${bad}`)
      expect(r.res.status).toBe(200)
      expect(r.body).toMatchObject({ page: 1, total: 3 })
    }
  })

  it('phương thức khác GET → như route không tồn tại, kể cả với chủ', async () => {
    const env = adminEnv()
    expect((await call(env, 'POST', '/api/audit', {})).res.status).toBe(404)
    expect((await call(env, 'DELETE', '/api/audit', {})).res.status).toBe(404)
  })
})

describe('PATCH /api/orders/:code/calibration', () => {
  it('bật/tắt excluded, ghi audit order.calibration, từ chối body sai/đơn không tồn tại/method sai', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())

    // Body sai → 400
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/calibration`, {})).res.status).toBe(400)
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/calibration`, { excluded: 'yes' })).res.status).toBe(400)
    expect((await call(env, 'PATCH', `/api/orders/${CODE}/calibration`, { excluded: 1 })).res.status).toBe(400)

    // Đơn không tồn tại → 404
    expect((await call(env, 'PATCH', '/api/orders/P3D-000000-NONE/calibration', { excluded: true })).res.status).toBe(404)

    // Method không phải PATCH → 404
    expect((await call(env, 'GET', `/api/orders/${CODE}/calibration`)).res.status).toBe(404)
    expect((await call(env, 'POST', `/api/orders/${CODE}/calibration`, { excluded: true })).res.status).toBe(404)

    // Bật excluded = true
    const on = await call(env, 'PATCH', `/api/orders/${CODE}/calibration`, { excluded: true })
    expect(on.res.status).toBe(200)
    expect(on.body).toEqual({ ok: true, excluded: true })
    expect(
      (await env.DB.prepare('SELECT calibration_excluded AS ex FROM orders WHERE code = ?').bind(CODE).first<{ ex: number }>())?.ex,
    ).toBe(1)

    // Tắt excluded = false
    const off = await call(env, 'PATCH', `/api/orders/${CODE}/calibration`, { excluded: false })
    expect(off.res.status).toBe(200)
    expect(off.body).toEqual({ ok: true, excluded: false })
    expect(
      (await env.DB.prepare('SELECT calibration_excluded AS ex FROM orders WHERE code = ?').bind(CODE).first<{ ex: number }>())?.ex,
    ).toBe(0)

    // Kiểm tra audit
    const audits = (
      await env.DB.prepare("SELECT actor, action, target, detail FROM admin_audit WHERE action = 'order.calibration' ORDER BY id").all<{
        actor: string
        action: string
        target: string
        detail: string
      }>()
    ).results
    expect(audits).toHaveLength(2)
    expect(audits[0]).toMatchObject({ actor: 'trung@x.com', action: 'order.calibration', target: CODE })
    expect(JSON.parse(audits[0].detail)).toEqual({ excluded: true, before: false, after: true })
    expect(audits[1]).toMatchObject({ actor: 'trung@x.com', action: 'order.calibration', target: CODE })
    expect(JSON.parse(audits[1].detail)).toEqual({ excluded: false, before: true, after: false })
  })
})
