// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { describeAudit, type AuditEntry } from '../../src/shared/audit.ts'
import { insertOrder, type OrderRow } from '../shared/orderRepo.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { recordAudit } from './audit.ts'
import { makeSessionCookie } from './auth.ts'
import { createAdminHandler } from './index.ts'

const ORIGIN = 'https://admin.example.com'
const CODE = 'P3D-301126-AB12'
const NOW = new Date('2026-11-30T03:05:00.000Z')

const env = () =>
  makeEnv({ ADMIN_EMAILS: 'Trung@x.com, khang@x.com', APPS_SCRIPT_URL: 'https://script/exec', ADMIN_SESSION_SECRET: 'sess' })

const statusEntry = (actor: string): AuditEntry => ({
  actor,
  action: 'order.status',
  target: CODE,
  detail: { from: 'received', to: 'printing', note: null, customerEmailed: true },
})

type Row = { at: string; actor: string; action: string; target: string; detail: string; notified: number | null }
const rows = async (e: ReturnType<typeof env>) =>
  (await e.DB.prepare('SELECT at, actor, action, target, detail, notified FROM admin_audit ORDER BY id').all<Row>()).results

const sentData = (call: unknown[]) => {
  const sent = JSON.parse((call[1] as { body: string }).body)
  return typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
}

// Ghi lịch sử rồi chờ hết việc nền (mail cho chủ, cập nhật notified).
async function record(e: ReturnType<typeof env>, entry: AuditEntry) {
  const ctx = fakeCtx()
  await recordAudit(e, entry, ORIGIN, ctx, NOW)
  await ctx.flush()
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('recordAudit', () => {
  it('chủ làm → có dòng, notified NULL, không gửi mail', async () => {
    const e = env()
    await record(e, statusEntry('trung@x.com'))
    const r = await rows(e)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ at: NOW.toISOString(), actor: 'trung@x.com', action: 'order.status', target: CODE, notified: null })
    expect(JSON.parse(r[0].detail)).toEqual({ from: 'received', to: 'printing', note: null, customerEmailed: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('admin phụ làm → gửi mail cho chủ, notified 1', async () => {
    const e = env()
    await record(e, statusEntry('khang@x.com'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://script/exec')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('notifyStatus')
    const data = sentData(fetchMock.mock.calls[0])
    expect(data.to).toBe('trung@x.com')
    expect(data.subject).toBe(`[In 3D Trung] khang@x.com đã đổi đơn ${CODE} sang Đang in 3D`)
    expect(data.text).toContain('30/11/2026 10:05')
    expect(data.text).toContain('khang@x.com')
    expect(data.text).toContain('from: received')
    expect(data.text).toContain('to: printing')
    expect(data.text).toContain(`${ORIGIN}/#/orders/${CODE}`)
    expect((await rows(e))[0].notified).toBe(1)
  })

  it('order.payment, order.schedule và order.calibration → mail cho chủ có link tới đơn', async () => {
    const e = env()
    await record(e, {
      actor: 'khang@x.com',
      action: 'order.payment',
      target: CODE,
      detail: { paid: true, before: null, after: '2026-11-30T03:05:00.000Z' },
    })
    await record(e, {
      actor: 'khang@x.com',
      action: 'order.schedule',
      target: CODE,
      detail: { before: null, after: '2026-12-10' },
    })
    await record(e, {
      actor: 'khang@x.com',
      action: 'order.calibration',
      target: CODE,
      detail: { excluded: true },
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    for (const c of fetchMock.mock.calls) {
      expect(sentData(c).text).toContain(`${ORIGIN}/#/orders/${CODE}`)
    }
  })

  it('xoá đơn / màu → mail không có link tới đơn', async () => {
    const e = env()
    await record(e, { actor: 'khang@x.com', action: 'order.delete', target: CODE, detail: { code: CODE } })
    await record(e, { actor: 'khang@x.com', action: 'color.create', target: '5', detail: { name: 'Xanh', hex: '#00ff00' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const c of fetchMock.mock.calls) expect(sentData(c).text).not.toContain('#/orders/')
  })

  it('Apps Script ném lỗi → không ném, notified 0', async () => {
    const e = env()
    fetchMock.mockRejectedValue(new Error('boom'))
    await expect(record(e, statusEntry('khang@x.com'))).resolves.toBeUndefined()
    expect((await rows(e))[0].notified).toBe(0)
  })

  it('Apps Script trả ok:false → notified 0', async () => {
    const e = env()
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false })))
    await record(e, statusEntry('khang@x.com'))
    expect((await rows(e))[0].notified).toBe(0)
  })
})

describe('recordAudit: gửi mail ở nền', () => {
  it('dòng lịch sử có ngay; mail cho chủ chạy qua ctx.waitUntil', async () => {
    let release!: () => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = () => r(new Response('{"ok":true}')))))
    const e = env()
    const ctx = fakeCtx()
    await recordAudit(e, statusEntry('khang@x.com'), ORIGIN, ctx, NOW)
    expect((await rows(e))[0]).toMatchObject({ action: 'order.status', notified: null })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    release()
    await ctx.flush()
    expect((await rows(e))[0].notified).toBe(1)
  })
})

describe('describeAudit', () => {
  const d = (action: AuditEntry['action'], target: string, detail: Record<string, unknown>) =>
    describeAudit({ actor: 'khang@x.com', action, target, detail })

  it('mô tả đủ 6 loại thao tác', () => {
    expect(d('order.status', CODE, { from: 'received', to: 'printing' })).toBe(`đổi đơn ${CODE} sang Đang in 3D`)
    expect(d('order.quote', CODE, {})).toBe(`cập nhật giá chốt đơn ${CODE}`)
    expect(d('order.delete', CODE, { code: CODE })).toBe(`xoá đơn ${CODE}`)
    expect(d('color.create', '5', { name: 'Xanh', hex: '#00ff00' })).toBe('thêm màu Xanh')
    expect(
      d('color.update', '3', {
        before: { name: 'Đỏ', hex: '#c62828', active: 1, sort: 3 },
        after: { name: 'Đỏ', hex: '#ff0000', active: 1, sort: 3 },
      }),
    ).toBe('sửa màu Đỏ')
    expect(
      d('color.reorder', '3,4', {
        a: { id: 3, name: 'Đỏ', sortBefore: 3, sortAfter: 4 },
        b: { id: 4, name: 'Nâu', sortBefore: 4, sortAfter: 3 },
      }),
    ).toBe('đổi thứ tự màu Đỏ và Nâu')
  })

  it('describeAudit order.payment', () => {
    expect(describeAudit({ actor: 'a', action: 'order.payment', target: 'P3D-1', detail: { paid: true } })).toBe(
      'đánh dấu đã thu tiền đơn P3D-1',
    )
    expect(describeAudit({ actor: 'a', action: 'order.payment', target: 'P3D-1', detail: { paid: false } })).toBe(
      'bỏ đánh dấu đã thu tiền đơn P3D-1',
    )
  })

  it('describeAudit order.schedule', () => {
    expect(
      describeAudit({ actor: 'a', action: 'order.schedule', target: 'P3D-1', detail: { before: null, after: '2026-12-10' } }),
    ).toBe('cập nhật hạn giao đơn P3D-1 (2026-12-10)')
    expect(
      describeAudit({ actor: 'a', action: 'order.schedule', target: 'P3D-1', detail: { before: '2026-12-10', after: null } }),
    ).toBe('xoá hạn giao đơn P3D-1')
  })

  it('describeAudit spool.create và spool.delete', () => {
    expect(
      describeAudit({ actor: 'a', action: 'spool.create', target: '1', detail: { colorName: 'Đen', priceVnd: 280000 } }),
    ).toBe(`nhập cuộn nhựa Đen (${(280000).toLocaleString('vi-VN')}đ)`)
    expect(
      describeAudit({ actor: 'a', action: 'spool.delete', target: '1', detail: { colorName: 'Đen' } }),
    ).toBe('xoá bản ghi cuộn nhựa Đen')
    expect(
      describeAudit({ actor: 'a', action: 'spool.delete', target: '7', detail: {} }),
    ).toBe('xoá bản ghi cuộn nhựa 7')
  })

  it('describeAudit calibration.apply, calibration.reset và order.calibration', () => {
    expect(
      describeAudit({
        actor: 'a',
        action: 'calibration.apply',
        target: 'PLA',
        detail: { material: 'PLA', gramsFactor: 1.12, hoursFactor: 1.25 },
      }),
    ).toBe('áp hệ số hiệu chỉnh PLA (gram ×1.12, giờ ×1.25)')
    expect(
      describeAudit({
        actor: 'a',
        action: 'calibration.reset',
        target: 'ALL',
        detail: { material: 'ALL' },
      }),
    ).toBe('đặt lại hệ số hiệu chỉnh ALL về mặc định')
    expect(
      describeAudit({
        actor: 'a',
        action: 'order.calibration',
        target: 'P3D-1',
        detail: { excluded: true },
      }),
    ).toBe('loại đơn P3D-1 khỏi mẫu hiệu chỉnh')
    expect(
      describeAudit({
        actor: 'a',
        action: 'order.calibration',
        target: 'P3D-1',
        detail: { excluded: false },
      }),
    ).toBe('đưa đơn P3D-1 lại vào mẫu hiệu chỉnh')
  })
})

describe('PATCH /api/orders/:code/quote — ghi lịch sử order.quote', () => {
  const handler = createAdminHandler()
  const baseOrder = (over: Partial<OrderRow> = {}): OrderRow => ({
    code: CODE, createdAt: '2026-11-30T00:00:00.000Z', orderType: 'quote', consultReasons: '[]',
    customerName: 'Nguyễn An', customerPhone: '0913014605', customerEmail: 'an@example.com',
    customerNote: null, settings: null, dims: null, surfaceArea: null, volume: null, scale: 1,
    estimate: null, colorId: 1, colorName: 'Đen', colorHex: '#111111', fileName: null, fileSize: null,
    fileDelivery: null, fileStatus: null, driveUrl: null, fingerprint: null, status: 'received',
    statusUpdatedAt: '2026-11-30T00:00:00.000Z',
    deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null, ...over,
  })

  it('admin phụ cập nhật giá chốt → ghi admin_audit action order.quote và gửi mail báo chủ', async () => {
    const e = env()
    await insertOrder(e.DB, baseOrder())
    const cookie = /__Host-admin_session=[^;]*/.exec(await makeSessionCookie('sess', 'khang@x.com'))![0]
    const ctx = fakeCtx()
    const res = await handler.fetch(
      new Request(`${ORIGIN}/api/orders/${CODE}/quote`, {
        method: 'PATCH',
        headers: { Cookie: cookie, Origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({
          total: 145000,
          grams: 42.5,
          hours: 2.5,
          materialColor: 'PLA - Đen',
          sendEmail: false,
        }),
      }),
      e,
      ctx,
    )
    await ctx.flush()
    expect(res.status).toBe(200)

    const r = await rows(e)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({
      actor: 'khang@x.com',
      action: 'order.quote',
      target: CODE,
      notified: 1,
    })
    expect(JSON.parse(r[0].detail)).toEqual({
      before: { total: null, grams: null, hours: null, materialColor: null },
      after: { total: 145000, grams: 42.5, hours: 2.5, materialColor: 'PLA - Đen' },
      sendEmail: false,
      customerEmailed: false,
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const ownerMail = sentData(fetchMock.mock.calls[0])
    expect(ownerMail.to).toBe('trung@x.com')
    expect(ownerMail.subject).toBe(`[In 3D Trung] khang@x.com đã cập nhật giá chốt đơn ${CODE}`)
    expect(ownerMail.text).toContain(`${ORIGIN}/#/orders/${CODE}`)
  })
})
