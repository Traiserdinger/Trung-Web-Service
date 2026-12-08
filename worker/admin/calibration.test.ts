// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOrder, type OrderRow } from '../shared/orderRepo.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { makeSessionCookie } from './auth.ts'
import { createAdminHandler } from './index.ts'

const ORIGIN = 'https://admin.example.com'
const handler = createAdminHandler()

const adminEnv = () =>
  makeEnv({
    ADMIN_SESSION_SECRET: 'sess',
    ADMIN_EMAILS: 'trung@x.com, other@x.com',
    APPS_SCRIPT_URL: 'https://script/exec',
    PUBLIC_SITE_URL: 'https://site',
  })

async function cookieHeader(email = 'trung@x.com') {
  return /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', email))![0]
}

async function reqJson(
  env: ReturnType<typeof adminEnv>,
  method: string,
  path: string,
  body?: unknown,
  opts: { withAuth?: boolean; email?: string } = {},
) {
  const headers: Record<string, string> = {}
  if (opts.withAuth !== false) headers.Cookie = await cookieHeader(opts.email)
  if (method !== 'GET') headers.Origin = ORIGIN
  if (body !== undefined) headers['content-type'] = 'application/json'
  const ctx = fakeCtx()
  const res = await handler.fetch(
    new Request(ORIGIN + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    ctx,
  )
  await ctx.flush()
  return { res, body: (await res.json()) as Record<string, any> } // eslint-disable-line
}

function makeOrder(over: Partial<OrderRow> = {}): OrderRow {
  return {
    code: 'P3D-261208-0001',
    createdAt: '2026-12-08T01:00:00.000Z',
    orderType: 'quote',
    consultReasons: '[]',
    customerName: 'Nguyễn An',
    customerPhone: '0913014605',
    customerEmail: 'an@example.com',
    customerNote: null,
    settings: JSON.stringify({ material: 'PLA' }),
    dims: null,
    surfaceArea: null,
    volume: null,
    scale: 1,
    estimate: JSON.stringify({ grams: 100, timeSec: 7200, total: 100_000 }),
    colorId: 3,
    colorName: 'Đỏ',
    colorHex: '#c62828',
    fileName: null,
    fileSize: null,
    fileDelivery: null,
    fileStatus: null,
    driveUrl: null,
    fingerprint: null,
    status: 'done',
    statusUpdatedAt: '2026-12-08T01:00:00.000Z',
    deliveryMethod: 'staff',
    pickupStore: null,
    deliveryAddress: null,
    ...over,
  }
}

async function seedFinalizedOrder(
  env: ReturnType<typeof adminEnv>,
  opts: {
    code: string
    createdAt: string
    material?: string | null
    orderType?: 'quote' | 'consult'
    status?: OrderRow['status']
    estimate?: Record<string, unknown> | null
    finalGrams?: number | null
    finalHours?: number | null
    excluded?: boolean
  },
) {
  await insertOrder(
    env.DB,
    makeOrder({
      code: opts.code,
      createdAt: opts.createdAt,
      orderType: opts.orderType ?? 'quote',
      status: opts.status ?? 'done',
      settings: opts.material === undefined ? JSON.stringify({ material: 'PLA' }) : opts.material ? JSON.stringify({ material: opts.material }) : null,
      estimate: opts.estimate === undefined ? JSON.stringify({ grams: 100, timeSec: 7200 }) : opts.estimate ? JSON.stringify(opts.estimate) : null,
    }),
  )
  await env.DB.prepare(
    'UPDATE orders SET final_grams = ?, final_hours = ?, calibration_excluded = ? WHERE code = ?',
  )
    .bind(
      opts.finalGrams === undefined ? 120 : opts.finalGrams,
      opts.finalHours === undefined ? 2.5 : opts.finalHours,
      opts.excluded ? 1 : 0,
      opts.code,
    )
    .run()
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('Admin Calibration API (/api/calibration)', () => {
  it('không có cookie → 401 cho GET, apply, reset', async () => {
    const env = adminEnv()
    expect((await reqJson(env, 'GET', '/api/calibration', undefined, { withAuth: false })).res.status).toBe(401)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'ALL', gramsFactor: 1.1, hoursFactor: 1.1, sampleCount: 5 }, { withAuth: false })).res.status,
    ).toBe(401)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/reset', { material: 'ALL' }, { withAuth: false })).res.status,
    ).toBe(401)
  })

  it('GET /api/calibration tổng hợp đúng từ đơn chốt, bỏ cancelled/consult/thiếu final, ưu tiên rawGrams/rawTimeSec, gắn outlier và excluded', async () => {
    const env = adminEnv()

    // 5 đơn PLA hợp lệ (3 đơn cũ dùng grams/timeSec, 2 đơn mới có rawGrams/rawTimeSec)
    for (let i = 1; i <= 3; i++) {
      await seedFinalizedOrder(env, {
        code: `P3D-261208-P00${i}`,
        createdAt: `2026-12-08T0${i}:00:00.000Z`,
        material: 'PLA',
        estimate: { grams: 100, timeSec: 7200 },
        finalGrams: 120, // rGrams = 1.2
        finalHours: 2.5, // rawHours = 2, rHours = 1.25
      })
    }
    for (let i = 4; i <= 5; i++) {
      await seedFinalizedOrder(env, {
        code: `P3D-261208-P00${i}`,
        createdAt: `2026-12-08T0${i}:00:00.000Z`,
        material: 'PLA',
        // grams/timeSec đã nhân hệ số, phải lấy rawGrams/rawTimeSec
        estimate: { grams: 120, timeSec: 9000, rawGrams: 100, rawTimeSec: 7200 },
        finalGrams: 120, // rGrams = 1.2
        finalHours: 2.5, // rHours = 1.25
      })
    }

    // 1 đơn PETG hợp lệ
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-G001',
      createdAt: '2026-12-08T06:00:00.000Z',
      material: 'PETG',
      estimate: { rawGrams: 50, rawTimeSec: 3600, grams: 50, timeSec: 3600 },
      finalGrams: 55, // rGrams = 1.1
      finalHours: 1.1, // rHours = 1.1
    })

    // 1 đơn ngoại lệ (rGrams = 3.0 > 2.5)
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-OUT1',
      createdAt: '2026-12-08T07:00:00.000Z',
      material: 'PLA',
      estimate: { grams: 100, timeSec: 7200 },
      finalGrams: 300,
      finalHours: 2.0,
    })

    // 1 đơn bị admin loại tay
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-EXC1',
      createdAt: '2026-12-08T08:00:00.000Z',
      material: 'PLA',
      estimate: { grams: 100, timeSec: 7200 },
      finalGrams: 120,
      finalHours: 2.5,
      excluded: true,
    })

    // Các đơn phải bị bỏ qua hoàn toàn: cancelled, consult, thiếu final_grams/final_hours
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-CANC',
      createdAt: '2026-12-08T09:00:00.000Z',
      status: 'cancelled',
      finalGrams: 120,
      finalHours: 2.5,
    })
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-CONS',
      createdAt: '2026-12-08T10:00:00.000Z',
      orderType: 'consult',
      finalGrams: 120,
      finalHours: 2.5,
    })
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-NOFG',
      createdAt: '2026-12-08T11:00:00.000Z',
      finalGrams: null,
      finalHours: 2.5,
    })
    await seedFinalizedOrder(env, {
      code: 'P3D-261208-NOFH',
      createdAt: '2026-12-08T12:00:00.000Z',
      finalGrams: 120,
      finalHours: null,
    })

    const { res, body } = await reqJson(env, 'GET', '/api/calibration')
    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.settings).toEqual([])
    expect(body.samples).toHaveLength(8)

    const codes = body.samples.map((s: { code: string }) => s.code)
    expect(codes).not.toContain('P3D-261208-CANC')
    expect(codes).not.toContain('P3D-261208-CONS')
    expect(codes).not.toContain('P3D-261208-NOFG')
    expect(codes).not.toContain('P3D-261208-NOFH')

    const outRow = body.samples.find((s: { code: string }) => s.code === 'P3D-261208-OUT1')
    expect(outRow).toMatchObject({ outlier: true, valid: false, excluded: false })
    const excRow = body.samples.find((s: { code: string }) => s.code === 'P3D-261208-EXC1')
    expect(excRow).toMatchObject({ excluded: true, valid: false })
    const rawRow = body.samples.find((s: { code: string }) => s.code === 'P3D-261208-P005')
    expect(rawRow).toMatchObject({ rawGrams: 100, rawTimeSec: 7200, rGrams: 1.2, rHours: 1.25, valid: true })

    expect(body.groups.PLA).toMatchObject({
      totalCount: 7,
      validCount: 5,
      outlierCount: 1,
      excludedCount: 1,
      effective: { grams: 1, hours: 1 },
      inheritedFrom: null,
      proposed: { grams: 1.2, hours: 1.25 },
      canApply: true,
    })
    expect(body.groups.PETG).toMatchObject({
      totalCount: 1,
      validCount: 1,
      proposed: null,
      canApply: false,
    })
    expect(body.groups.ALL).toMatchObject({
      totalCount: 8,
      validCount: 6,
      outlierCount: 1,
      excludedCount: 1,
      canApply: true,
    })
  })

  it('POST /api/calibration/apply kiểm tra biên/vật liệu/sampleCount, lưu DB, ghi audit và cập nhật GET /api/calibration', async () => {
    const env = adminEnv()
    for (let i = 1; i <= 5; i++) {
      await seedFinalizedOrder(env, {
        code: `P3D-261208-A00${i}`,
        createdAt: `2026-12-08T0${i}:00:00.000Z`,
        material: 'PLA',
        estimate: { rawGrams: 100, rawTimeSec: 7200, grams: 100, timeSec: 7200 },
        finalGrams: 120,
        finalHours: 2.5,
      })
    }

    // Dữ liệu sai → 400
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'ABS', gramsFactor: 1.1, hoursFactor: 1.1, sampleCount: 5 })).res.status,
    ).toBe(400)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'PLA', gramsFactor: 0.64, hoursFactor: 1.1, sampleCount: 5 })).res.status,
    ).toBe(400)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'PLA', gramsFactor: 1.1, hoursFactor: 1.66, sampleCount: 5 })).res.status,
    ).toBe(400)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'PLA', gramsFactor: 1.1, hoursFactor: 1.1, sampleCount: -1 })).res.status,
    ).toBe(400)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'PLA', gramsFactor: 1.1, hoursFactor: 1.1, sampleCount: 5.5 })).res.status,
    ).toBe(400)
    expect(
      (await reqJson(env, 'POST', '/api/calibration/apply', { material: 'PLA', gramsFactor: 1.1, hoursFactor: 1.1, sampleCount: 10001 })).res.status,
    ).toBe(400)

    const before = await reqJson(env, 'GET', '/api/calibration')
    expect(before.body.groups.PLA.currentMape).toEqual({ grams: 16.7, hours: 20 })

    // Áp hệ số (có số lẻ > 2 chữ số để kiểm tra làm tròn)
    const applied = await reqJson(env, 'POST', '/api/calibration/apply', {
      material: 'PLA',
      gramsFactor: 1.204,
      hoursFactor: 1.249,
      sampleCount: 5,
    })
    expect(applied.res.status).toBe(200)
    expect(applied.body.ok).toBe(true)
    expect(applied.body.setting).toMatchObject({
      material: 'PLA',
      gramsFactor: 1.2,
      hoursFactor: 1.25,
      sampleCount: 5,
      updatedBy: 'trung@x.com',
    })

    // Kiểm tra audit
    const audits = (
      await env.DB.prepare('SELECT actor, action, target, detail FROM admin_audit ORDER BY id').all<{
        actor: string
        action: string
        target: string
        detail: string
      }>()
    ).results
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({
      actor: 'trung@x.com',
      action: 'calibration.apply',
      target: 'PLA',
    })
    expect(JSON.parse(audits[0].detail)).toEqual({
      material: 'PLA',
      gramsFactor: 1.2,
      hoursFactor: 1.25,
      sampleCount: 5,
    })

    // GET /api/calibration cập nhật effective & MAPE giảm về 0
    const after = await reqJson(env, 'GET', '/api/calibration')
    expect(after.body.settings).toHaveLength(1)
    expect(after.body.groups.PLA).toMatchObject({
      effective: { grams: 1.2, hours: 1.25 },
      currentMape: { grams: 0, hours: 0 },
      canApply: false,
    })
  })

  it('POST /api/calibration/reset xoá dòng, ghi audit calibration.reset, PLA quay về kế thừa ALL hoặc 1.00', async () => {
    const env = adminEnv()

    // Vật liệu sai → 400
    expect((await reqJson(env, 'POST', '/api/calibration/reset', { material: 'TPU' })).res.status).toBe(400)

    // Áp ALL và PLA
    await reqJson(env, 'POST', '/api/calibration/apply', {
      material: 'ALL',
      gramsFactor: 1.1,
      hoursFactor: 1.15,
      sampleCount: 8,
    })
    await reqJson(env, 'POST', '/api/calibration/apply', {
      material: 'PLA',
      gramsFactor: 1.25,
      hoursFactor: 1.3,
      sampleCount: 5,
    })

    // Reset PLA → kế thừa ALL
    const resetPla = await reqJson(env, 'POST', '/api/calibration/reset', { material: 'PLA' })
    expect(resetPla.res.status).toBe(200)
    expect(resetPla.body).toEqual({ ok: true })

    const afterPla = await reqJson(env, 'GET', '/api/calibration')
    expect(afterPla.body.groups.PLA).toMatchObject({
      ownSetting: null,
      effective: { grams: 1.1, hours: 1.15 },
      inheritedFrom: 'ALL',
    })

    // Reset ALL → PLA và ALL về 1.00
    const resetAll = await reqJson(env, 'POST', '/api/calibration/reset', { material: 'ALL' })
    expect(resetAll.res.status).toBe(200)
    expect(resetAll.body).toEqual({ ok: true })

    const afterAll = await reqJson(env, 'GET', '/api/calibration')
    expect(afterAll.body.settings).toEqual([])
    expect(afterAll.body.groups.PLA).toMatchObject({
      ownSetting: null,
      effective: { grams: 1, hours: 1 },
      inheritedFrom: null,
    })
    expect(afterAll.body.groups.ALL).toMatchObject({
      ownSetting: null,
      effective: { grams: 1, hours: 1 },
      inheritedFrom: null,
    })

    // Kiểm tra audit calibration.reset
    const resetAudits = (
      await env.DB.prepare("SELECT actor, action, target, detail FROM admin_audit WHERE action = 'calibration.reset' ORDER BY id").all<{
        actor: string
        action: string
        target: string
        detail: string
      }>()
    ).results
    expect(resetAudits).toHaveLength(2)
    expect(resetAudits[0]).toMatchObject({ actor: 'trung@x.com', action: 'calibration.reset', target: 'PLA' })
    expect(JSON.parse(resetAudits[0].detail)).toEqual({ material: 'PLA' })
    expect(resetAudits[1]).toMatchObject({ actor: 'trung@x.com', action: 'calibration.reset', target: 'ALL' })
    expect(JSON.parse(resetAudits[1].detail)).toEqual({ material: 'ALL' })
  })

  it('phương thức không hỗ trợ trên /api/calibration/* → 404', async () => {
    const env = adminEnv()
    expect((await reqJson(env, 'POST', '/api/calibration', {})).res.status).toBe(404)
    expect((await reqJson(env, 'GET', '/api/calibration/apply')).res.status).toBe(404)
    expect((await reqJson(env, 'GET', '/api/calibration/reset')).res.status).toBe(404)
  })
})
