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
  const res = await handler.fetch(
    new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }),
    env,
    fakeCtx(),
  )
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
    await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: null })
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
    const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
    expect(data.text).toContain(`https://site/tra-cuu?ma=${CODE}`)
  })
  it('printing có email → event mới, gửi notifyStatus, email_sent 1', async () => {
    const env = adminEnv()
    await insertOrder(env.DB, row())
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing', note: 'Bắt đầu in' })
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
    const { res, body } = await call(env, 'POST', `/api/orders/${CODE}/status`, { status: 'printing' })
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
