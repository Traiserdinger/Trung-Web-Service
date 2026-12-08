import { afterEach, expect, it, vi } from 'vitest'
import { checkSession, listOrders, logout, requestCode, SESSION_EXPIRED, setPayment, setStatus, updateQuote, verifyCode } from './adminApi.ts'

afterEach(() => vi.unstubAllGlobals())

it('401 → lỗi SESSION_EXPIRED', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })))
  await expect(listOrders({ status: '', q: '', page: 1 })).rejects.toThrow(SESSION_EXPIRED)
})

it('fetch ném lỗi (mất mạng) → báo lỗi kết nối, không phải phiên hết hạn', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  const err = await listOrders({ status: '', q: '', page: 1 }).catch((e: Error) => e)
  expect((err as Error).message).toBe('Không kết nối được máy chủ, kiểm tra mạng và thử lại')
  expect((err as Error).message).not.toBe(SESSION_EXPIRED)
})

it('phản hồi bị chuyển hướng (redirected / opaqueredirect) → báo phiên hết hạn', async () => {
  const res = new Response('<html>login</html>', { status: 200 })
  Object.defineProperty(res, 'redirected', { value: true })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res))
  await expect(listOrders({ status: '', q: '', page: 1 })).rejects.toThrow(SESSION_EXPIRED)
  const opaque = new Response('', { status: 200 })
  Object.defineProperty(opaque, 'type', { value: 'opaqueredirect' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(opaque))
  await expect(listOrders({ status: '', q: '', page: 1 })).rejects.toThrow(SESSION_EXPIRED)
})

it('gọi cùng origin với credentials same-origin và body JSON', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, event: { id: 1 } }), { status: 200 }))
  vi.stubGlobal('fetch', f)
  await setStatus('P3D-1', 'shipping', 'GHN 123')
  expect(f).toHaveBeenCalledWith('/api/orders/P3D-1/status', expect.objectContaining({
    method: 'POST', credentials: 'same-origin', body: JSON.stringify({ status: 'shipping', note: 'GHN 123' }),
  }))
})

it('setStatus gửi sendEmail và quote khi có opts; updateQuote gọi PATCH /quote', async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, event: { id: 2 }, quote: { finalTotal: 150000, finalGrams: 50, finalHours: 2, finalMaterialColor: 'PLA - Đen' } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, quote: { finalTotal: 160000, finalGrams: 55, finalHours: 2.5, finalMaterialColor: 'PETG - Đỏ' }, emailSent: true }), { status: 200 }))
  vi.stubGlobal('fetch', f)

  const quote = { total: 150_000, grams: 50, hours: 2, materialColor: 'PLA - Đen' }
  const r1 = await setStatus('P3D-1', 'paid', 'Ghi chú', { sendEmail: true, quote })
  expect(r1.quote?.finalTotal).toBe(150_000)
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ status: 'paid', note: 'Ghi chú', sendEmail: true, quote })

  const r2 = await updateQuote('P3D-1', { total: 160_000, grams: 55, hours: 2.5, materialColor: 'PETG - Đỏ', note: 'Sửa giá', sendEmail: true })
  expect(r2.emailSent).toBe(true)
  expect(r2.quote.finalTotal).toBe(160_000)
  expect(f.mock.calls[1][0]).toBe('/api/orders/P3D-1/quote')
  expect(f.mock.calls[1][1].method).toBe('PATCH')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ total: 160_000, grams: 55, hours: 2.5, materialColor: 'PETG - Đỏ', note: 'Sửa giá', sendEmail: true })
})

it('setStatus gửi hours/markPaid và trả order snapshot; setPayment gọi PATCH /payment', async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          event: { id: 3 },
          order: { status: 'printing', printStartedAt: '2026-11-24T02:00:00Z', paidAt: null, finalHours: 3.5 },
        }),
        { status: 200 },
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, paidAt: '2026-11-24T03:00:00Z' }), { status: 200 }),
    )
  vi.stubGlobal('fetch', f)

  const r1 = await setStatus('P3D-1', 'printing', undefined, { sendEmail: false, hours: 3.5 })
  expect(r1.order.finalHours).toBe(3.5)
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ status: 'printing', sendEmail: false, hours: 3.5 })

  const r2 = await setPayment('P3D-1', true)
  expect(r2.paidAt).toBe('2026-11-24T03:00:00Z')
  expect(f.mock.calls[1][0]).toBe('/api/orders/P3D-1/payment')
  expect(f.mock.calls[1][1].method).toBe('PATCH')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ paid: true })
})

it('requestCode POST /api/auth/request-code body {email}, trả message server', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, message: 'Đã gửi mã nếu email hợp lệ' }), { status: 200 }))
  vi.stubGlobal('fetch', f)
  await expect(requestCode('a@x.com')).resolves.toBe('Đã gửi mã nếu email hợp lệ')
  expect(f.mock.calls[0][0]).toBe('/api/auth/request-code')
  expect(f.mock.calls[0][1].method).toBe('POST')
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ email: 'a@x.com' })
})

it('requestCode 429 → ném đúng chữ server', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, error: 'Bạn đã yêu cầu quá nhiều mã, thử lại sau 10 phút' }), { status: 429 })))
  await expect(requestCode('a@x.com')).rejects.toThrow('Bạn đã yêu cầu quá nhiều mã, thử lại sau 10 phút')
})

it('verifyCode POST /api/auth/verify body {email, code}; 401 → ném chữ server (không phải SESSION_EXPIRED)', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, error: 'Mã không đúng hoặc đã hết hạn' }), { status: 401 }))
  vi.stubGlobal('fetch', f)
  await expect(verifyCode('a@x.com', '123456')).rejects.toThrow('Mã không đúng hoặc đã hết hạn')
  expect(f.mock.calls[0][0]).toBe('/api/auth/verify')
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ email: 'a@x.com', code: '123456' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, error: 'Thử quá nhiều lần' }), { status: 429 })))
  await expect(verifyCode('a@x.com', '1')).rejects.toThrow('Thử quá nhiều lần')
})

it('verifyCode thành công → resolve', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 })))
  await expect(verifyCode('a@x.com', '123456')).resolves.toBeUndefined()
})

it('logout POST /api/auth/logout', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
  vi.stubGlobal('fetch', f)
  await logout()
  expect(f.mock.calls[0][0]).toBe('/api/auth/logout')
  expect(f.mock.calls[0][1].method).toBe('POST')
})

it('checkSession: owner true → { owner: true }; { ok: true } → { owner: false }; 401 / lỗi mạng → null', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true,"owner":true}', { status: 200 })))
  await expect(checkSession()).resolves.toEqual({ owner: true })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 })))
  await expect(checkSession()).resolves.toEqual({ owner: false })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"ok":true,"owner":"yes"}', { status: 200 })))
  await expect(checkSession()).resolves.toEqual({ owner: false })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })))
  await expect(checkSession()).resolves.toBeNull()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')))
  await expect(checkSession()).resolves.toBeNull()
})
