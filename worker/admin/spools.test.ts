// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { insertColor } from '../shared/orderRepo.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { makeSessionCookie } from './auth.ts'
import { createAdminHandler } from './index.ts'
import { handleSpools } from './spools.ts'

const ORIGIN = 'https://admin.example.com'
const handler = createAdminHandler()
const env = () => makeEnv({ ADMIN_SESSION_SECRET: 'sess', ADMIN_EMAILS: 'trung@x.com' })

async function cookieHeader() {
  return /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', 'trung@x.com'))![0]
}

async function reqJson(
  e: ReturnType<typeof env>,
  method: string,
  path: string,
  body?: unknown,
  withAuth = true,
) {
  const headers: Record<string, string> = {}
  if (withAuth) headers.Cookie = await cookieHeader()
  if (method !== 'GET') headers.Origin = ORIGIN
  if (body !== undefined) headers['content-type'] = 'application/json'
  const ctx = fakeCtx()
  const res = await handler.fetch(
    new Request(ORIGIN + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }),
    e,
    ctx,
  )
  await ctx.flush()
  return { res, body: (await res.json()) as Record<string, any> } // eslint-disable-line
}

describe('Spools API (/api/spools)', () => {
  it('không có cookie → 401', async () => {
    const { res } = await reqJson(env(), 'GET', '/api/spools', undefined, false)
    expect(res.status).toBe(401)
  })

  it('DB trống → trả danh sách rỗng và monthTotalVnd = 0', async () => {
    const { res, body } = await reqJson(env(), 'GET', '/api/spools')
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true, spools: [], monthTotalVnd: 0 })
  })

  it('POST /api/spools hợp lệ: tra colorId tự điền tên/hex, ghi audit spool.create', async () => {
    const e = env()
    const color = await insertColor(e.DB, 'Xanh rêu', '#2e5e4e')
    const { res, body } = await reqJson(e, 'POST', '/api/spools', {
      colorId: color.id,
      priceVnd: 280_000,
      purchasedAt: '2026-12-05',
      note: 'eSUN Shopee',
    })
    expect(res.status).toBe(201)
    expect(body.ok).toBe(true)
    expect(body.spool).toMatchObject({
      colorId: color.id,
      colorName: 'Xanh rêu',
      colorHex: '#2e5e4e',
      material: 'PLA',
      weightGrams: 1000,
      priceVnd: 280_000,
      purchasedAt: '2026-12-05',
      note: 'eSUN Shopee',
    })

    const audits = (
      await e.DB.prepare('SELECT action, target, detail FROM admin_audit ORDER BY id').all<{
        action: string
        target: string
        detail: string
      }>()
    ).results
    expect(audits).toHaveLength(1)
    expect(audits[0].action).toBe('spool.create')
    expect(audits[0].target).toBe(String(body.spool.id))
    expect(JSON.parse(audits[0].detail)).toMatchObject({ colorName: 'Xanh rêu', priceVnd: 280_000 })
  })

  it('GET /api/spools tính đúng monthTotalVnd theo giờ VN và sắp mới nhất trước', async () => {
    const e = env()
    const ctx = fakeCtx()
    // 2026-12-08T10:00:00Z = 2026-12-08 17:00 VN (tháng 2026-12)
    const now = new Date('2026-12-08T10:00:00.000Z')
    const post = async (payload: Record<string, unknown>) => {
      const res = await handleSpools(
        new Request(ORIGIN + '/api/spools', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        e,
        new URL(ORIGIN + '/api/spools'),
        'trung@x.com',
        ctx,
        now,
      )
      expect(res?.status).toBe(201)
    }
    await post({ colorName: 'Đen', priceVnd: 250_000, purchasedAt: '2026-11-30' })
    await post({ colorName: 'Trắng', priceVnd: 280_000, purchasedAt: '2026-12-01' })
    await post({ colorName: 'Xám', material: 'PETG', weightGrams: 500, priceVnd: 190_000, purchasedAt: '2026-12-08' })
    await ctx.flush()

    const listRes = await handleSpools(
      new Request(ORIGIN + '/api/spools'),
      e,
      new URL(ORIGIN + '/api/spools'),
      'trung@x.com',
      ctx,
      now,
    )
    const data = (await listRes!.json()) as { spools: Array<{ colorName: string }>; monthTotalVnd: number }
    expect(data.monthTotalVnd).toBe(470_000)
    expect(data.spools.map((s) => s.colorName)).toEqual(['Xám', 'Trắng', 'Đen'])
  })

  it('POST /api/spools từ chối dữ liệu sai', async () => {
    const e = env()
    // Thiếu tên màu
    expect((await reqJson(e, 'POST', '/api/spools', { priceVnd: 200_000 })).res.status).toBe(400)
    // Giá <= 0 hoặc không nguyên
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', priceVnd: 0 })).res.status).toBe(400)
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', priceVnd: 100.5 })).res.status).toBe(400)
    // Ngày sai lịch
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', priceVnd: 200_000, purchasedAt: '2026-02-30' })).res.status).toBe(400)
    // Khối lượng vượt trần
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', priceVnd: 200_000, weightGrams: 60_000 })).res.status).toBe(400)
    // Hex sai
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', colorHex: 'red', priceVnd: 200_000 })).res.status).toBe(400)
    // Ghi chú quá 200 ký tự
    expect((await reqJson(e, 'POST', '/api/spools', { colorName: 'Đen', priceVnd: 200_000, note: 'a'.repeat(201) })).res.status).toBe(400)
  })

  it('DELETE /api/spools/:id: 400 nếu id sai, 404 nếu không tồn tại, xoá thành công ghi audit snapshot', async () => {
    const e = env()
    expect((await reqJson(e, 'DELETE', '/api/spools/abc')).res.status).toBe(400)
    expect((await reqJson(e, 'DELETE', '/api/spools/0')).res.status).toBe(400)
    expect((await reqJson(e, 'DELETE', '/api/spools/999')).res.status).toBe(404)

    const created = await reqJson(e, 'POST', '/api/spools', {
      colorName: 'Đỏ',
      colorHex: '#cc0000',
      material: 'ABS',
      weightGrams: 1000,
      priceVnd: 310_000,
      purchasedAt: '2026-12-03',
      note: 'nhập kho',
    })
    const id = created.body.spool.id as number

    const del = await reqJson(e, 'DELETE', `/api/spools/${id}`)
    expect(del.res.status).toBe(200)
    expect(del.body).toEqual({ ok: true })

    // Đã xoá hẳn
    const list = await reqJson(e, 'GET', '/api/spools')
    expect(list.body.spools).toHaveLength(0)

    // Audit có snapshot đầy đủ của bản ghi đã xoá
    const audits = (
      await e.DB.prepare('SELECT action, target, detail FROM admin_audit ORDER BY id').all<{
        action: string
        target: string
        detail: string
      }>()
    ).results
    expect(audits).toHaveLength(2)
    expect(audits[1].action).toBe('spool.delete')
    expect(audits[1].target).toBe(String(id))
    expect(JSON.parse(audits[1].detail)).toMatchObject({
      id,
      colorName: 'Đỏ',
      colorHex: '#cc0000',
      material: 'ABS',
      weightGrams: 1000,
      priceVnd: 310_000,
      purchasedAt: '2026-12-03',
      note: 'nhập kho',
    })
  })
})
