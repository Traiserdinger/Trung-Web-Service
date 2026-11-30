// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCtx, makeEnv } from '../test/env.ts'
import { createAdminHandler } from './index.ts'
import { hmacHex } from '../shared/hmac.ts'
import { handleAuth, makeSessionCookie, verifySession } from './auth.ts'

const ORIGIN = 'https://admin.example.com'
const NOW = 1_800_000_000_000
const OK_MSG = 'Đã gửi mã nếu email hợp lệ'

const authEnv = (over = {}) =>
  makeEnv({
    ADMIN_EMAILS: 'a@x.com, b@y.com',
    ADMIN_SESSION_SECRET: 's',
    APPS_SCRIPT_URL: 'https://script/exec',
    ...over,
  })
type TestEnv = ReturnType<typeof authEnv>

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

function req(path: string, body?: unknown, ip = '1.1.1.1', method = 'POST') {
  return new Request(ORIGIN + path, {
    method,
    headers: { Origin: ORIGIN, 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
async function auth(env: TestEnv, path: string, body?: unknown, now = NOW, ip = '1.1.1.1') {
  const r = req(path, body, ip)
  const res = await handleAuth(r, env, new URL(r.url), now)
  if (!res) throw new Error('route not handled')
  return { res, body: (await res.clone().json()) as Record<string, unknown> }
}
const lastEnvelope = (i = fetchMock.mock.calls.length - 1) => {
  const sent = JSON.parse(fetchMock.mock.calls[i][1].body)
  const data = typeof sent.data === 'string' ? JSON.parse(sent.data) : sent.data
  return { action: sent.action as string, data: data as { to: string; subject: string; text: string } }
}
const A = 'a@x.com'
const B = 'b@y.com'
async function requestCode(env: TestEnv, now = NOW, email = A) {
  await auth(env, '/api/auth/request-code', { email }, now)
  const { data } = lastEnvelope()
  return /(\d{6})$/.exec(data.subject)![1]
}
const count = async (env: TestEnv) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_codes').first<{ n: number }>())!.n

describe('request-code', () => {
  it('gửi notifyStatus tới email đã nhập, 1 dòng trong bảng có email', async () => {
    const env = authEnv()
    const { res, body } = await auth(env, '/api/auth/request-code', { email: A })
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true, message: OK_MSG })
    const { action, data } = lastEnvelope()
    expect(action).toBe('notifyStatus')
    expect(data.to).toBe('a@x.com')
    expect(data.subject).toMatch(/^\[In 3D Trung\] Mã đăng nhập quản trị: \d{6}$/)
    const code = /(\d{6})$/.exec(data.subject)![1]
    expect(data.text).toBe(`${code}\nMã có hiệu lực trong 10 phút.\nNếu không phải bạn, bỏ qua email này.`)
    expect(await count(env)).toBe(1)
    const row = await env.DB.prepare('SELECT code_hash FROM admin_codes').first<{ code_hash: string }>()
    expect(row!.code_hash).not.toContain(code)
  })
  it('lần thứ 4 cùng IP trong 600 s → 429; IP khác vẫn được', async () => {
    const env = authEnv()
    for (let i = 0; i < 3; i++) expect((await auth(env, '/api/auth/request-code', { email: A })).res.status).toBe(200)
    const r = await auth(env, '/api/auth/request-code', { email: A })
    expect(r.res.status).toBe(429)
    expect(r.body).toEqual({ ok: false, error: 'Bạn đã yêu cầu quá nhiều mã, thử lại sau 10 phút' })
    expect((await auth(env, '/api/auth/request-code', { email: A }, NOW, '2.2.2.2')).res.status).toBe(200)
  })
  it('yêu cầu thứ 21 trong một ngày → 429', async () => {
    const env = authEnv()
    for (let i = 0; i < 20; i++) {
      expect((await auth(env, '/api/auth/request-code', { email: A }, NOW, `9.9.9.${i}`)).res.status).toBe(200)
    }
    const r = await auth(env, '/api/auth/request-code', { email: A }, NOW, '9.9.9.99')
    expect(r.res.status).toBe(429)
    expect(r.body).toEqual({ ok: false, error: 'Đã gửi quá nhiều mã hôm nay, vui lòng thử lại sau' })
  })
  it('trần ngày đã đầy → không tốn lượt IP', async () => {
    const env = authEnv()
    for (let i = 0; i < 20; i++) await env.DB.prepare('INSERT INTO rate_hits (key, at) VALUES (?, ?)').bind('admin-code-day', NOW).run()
    expect((await auth(env, '/api/auth/request-code', { email: A }, NOW, '5.5.5.5')).res.status).toBe(429)
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE key = 'admin-code-ip:5.5.5.5'").first<{ n: number }>()
    expect(n!.n).toBe(0)
    expect(await count(env)).toBe(0)
  })
  it("email '  B@Y.com ' → chuẩn hoá, mail gửi tới 'b@y.com'", async () => {
    const env = authEnv()
    const { res, body } = await auth(env, '/api/auth/request-code', { email: '  B@Y.com ' })
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true, message: OK_MSG })
    expect(lastEnvelope().data.to).toBe(B)
    const row = await env.DB.prepare('SELECT email FROM admin_codes').first<{ email: string }>()
    expect(row!.email).toBe(B)
  })
  it('email lạ / thiếu / sai kiểu → cùng message, không gửi mail, không tạo mã, vẫn tốn lượt IP', async () => {
    const env = authEnv()
    const bodies = [{ email: 'evil@z.com' }, {}, { email: 123 }]
    for (const b of bodies) {
      const { res, body } = await auth(env, '/api/auth/request-code', b)
      expect(res.status).toBe(200)
      expect(body).toEqual({ ok: true, message: OK_MSG })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await count(env)).toBe(0)
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE key = 'admin-code-ip:1.1.1.1'").first<{ n: number }>()
    expect(n!.n).toBe(3)
    const day = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE key = 'admin-code-day'").first<{ n: number }>()
    expect(day!.n).toBe(3)
    // Lượt IP đã hết: email hợp lệ cũng bị chặn như mọi lần.
    expect((await auth(env, '/api/auth/request-code', { email: A })).res.status).toBe(429)
  })
  it('Apps Script lỗi → vẫn 200 cùng message', async () => {
    fetchMock.mockRejectedValue(new Error('boom'))
    const { res, body } = await auth(authEnv(), '/api/auth/request-code', { email: A })
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true, message: OK_MSG })
  })
})

describe('verify', () => {
  it('gửi mã 2 lần → mã thứ nhất 401, mã thứ hai đăng nhập được', async () => {
    const env = authEnv()
    const c1 = await requestCode(env)
    const c2 = await requestCode(env)
    expect(await count(env)).toBe(1)
    if (c1 !== c2) expect((await auth(env, '/api/auth/verify', { email: A, code: c1 })).res.status).toBe(401)
    expect((await auth(env, '/api/auth/verify', { email: A, code: c2 })).res.status).toBe(200)
  })
  it('hai email xin mã lần lượt → mã của email thứ nhất vẫn đăng nhập được', async () => {
    const env = authEnv()
    const ca = await requestCode(env, NOW, A)
    const cb = await requestCode(env, NOW, B)
    expect(await count(env)).toBe(2)
    expect((await auth(env, '/api/auth/verify', { email: A, code: ca })).res.status).toBe(200)
    expect((await auth(env, '/api/auth/verify', { email: B, code: cb })).res.status).toBe(200)
  })
  it('verify email A với mã của B → 401', async () => {
    const env = authEnv()
    const ca = await requestCode(env, NOW, A)
    const cb = await requestCode(env, NOW, B)
    if (ca !== cb) {
      const r = await auth(env, '/api/auth/verify', { email: A, code: cb })
      expect(r.res.status).toBe(401)
      expect(r.body).toEqual({ ok: false, error: 'Mã không đúng hoặc đã hết hạn' })
    }
    // Mã của B vẫn còn (lượt sai chỉ tính cho mã của A).
    expect((await auth(env, '/api/auth/verify', { email: B, code: cb })).res.status).toBe(200)
  })
  it('verify email lạ → 401, mã của email thật vẫn còn', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    const r = await auth(env, '/api/auth/verify', { email: 'evil@z.com', code })
    expect(r.res.status).toBe(401)
    expect(r.body).toEqual({ ok: false, error: 'Mã không đúng hoặc đã hết hạn' })
    expect((await auth(env, '/api/auth/verify', { email: A, code })).res.status).toBe(200)
  })
  it("verify thành công với ' B@y.COM ' → cookie mà verifySession trả 'b@y.com'", async () => {
    const env = authEnv()
    const code = await requestCode(env, NOW, B)
    const { res } = await auth(env, '/api/auth/verify', { email: ' B@y.COM ', code })
    expect(res.status).toBe(200)
    const cookie = /__Host-admin_session=[^;]*/.exec(res.headers.get('set-cookie')!)![0]
    expect(await verifySession('s', [A, B], cookie, NOW)).toBe(B)
  })
  it('mã chờ cũ không có email (trước migration) → không dùng được', async () => {
    const env = authEnv()
    const code = '123456'
    await env.DB.prepare('INSERT INTO admin_codes (code_hash, expires_at) VALUES (?, ?)')
      .bind(await hmacHex('s', `code|${code}`), Math.floor(NOW / 1000) + 600).run()
    expect((await auth(env, '/api/auth/verify', { email: A, code })).res.status).toBe(401)
  })
  it('đúng → 200 + cookie đúng thuộc tính; dùng lại → 401', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    const { res, body } = await auth(env, '/api/auth/verify', { email: A, code })
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true })
    const sc = res.headers.get('set-cookie')!
    expect(sc).toMatch(/^__Host-admin_session=[A-Za-z0-9_-]+\.\d+\.[0-9a-f]{64}; /)
    for (const a of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=604800']) expect(sc).toContain(a)
    const again = await auth(env, '/api/auth/verify', { email: A, code })
    expect(again.res.status).toBe(401)
    expect(again.body).toEqual({ ok: false, error: 'Mã không đúng hoặc đã hết hạn' })
  })
  it("'123 456' dạng có khoảng trắng của mã đúng → 200", async () => {
    const env = authEnv()
    const code = await requestCode(env)
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`
    expect((await auth(env, '/api/auth/verify', { email: A, code: spaced })).res.status).toBe(200)
  })
  it('5 lần sai → lần thứ 6 với mã đúng vẫn 401', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) expect((await auth(env, '/api/auth/verify', { email: A, code: wrong })).res.status).toBe(401)
    expect(await count(env)).toBe(0)
    expect((await auth(env, '/api/auth/verify', { email: A, code })).res.status).toBe(401)
  })
  it('20 lần đoán sai song song rồi mã đúng → 401, mã đã huỷ', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    const wrong = code === '000000' ? '111111' : '000000'
    // Mỗi IP một lượt để không chạm giới hạn 10 lần/IP.
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) => auth(env, '/api/auth/verify', { email: A, code: wrong }, NOW, `7.7.7.${i}`)),
    )
    expect(rs.every((r) => r.res.status === 401)).toBe(true)
    expect((await auth(env, '/api/auth/verify', { email: A, code }, NOW, '8.8.8.8')).res.status).toBe(401)
    const row = await env.DB.prepare('SELECT attempts FROM admin_codes').first<{ attempts: number }>()
    expect(row === null || row.attempts >= 5).toBe(true)
  })
  it('mã quá 600 s → 401', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    expect((await auth(env, '/api/auth/verify', { email: A, code }, NOW + 601_000)).res.status).toBe(401)
  })
  it('body rác / thiếu code → 401, không ném', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    for (const b of [{}, { code }, { email: A }, { email: A, code: 123456 }, { email: A, code: 'abcdef' }, { email: A, code: '12345' }]) {
      expect((await auth(env, '/api/auth/verify', b)).res.status).toBe(401)
    }
  })
  it('đủ 30 lần sai trong ngày → 429, không so sánh (mã đúng cũng bị chặn)', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    for (let i = 0; i < 30; i++) await env.DB.prepare('INSERT INTO rate_hits (key, at) VALUES (?, ?)').bind('admin-verify-fail-day', NOW).run()
    const r = await auth(env, '/api/auth/verify', { email: A, code })
    expect(r.res.status).toBe(429)
    expect(r.body).toEqual({ ok: false, error: 'Đã nhập sai quá nhiều lần hôm nay, vui lòng thử lại sau' })
    expect(r.res.headers.get('set-cookie')).toBeNull()
  })
  it('trần ngày đầy → email không phải admin nhận đúng 429 như admin (không lộ ai là admin)', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    for (let i = 0; i < 30; i++) await env.DB.prepare('INSERT INTO rate_hits (key, at) VALUES (?, ?)').bind('admin-verify-fail-day', NOW).run()
    const admin = await auth(env, '/api/auth/verify', { email: A, code })
    const other = await auth(env, '/api/auth/verify', { email: 'nguoila@x.com', code })
    expect(admin.res.status).toBe(429)
    expect(other.res.status).toBe(429)
    expect(other.body).toEqual(admin.body)
  })
  it('mỗi lần nhập sai ghi một lượt vào admin-verify-fail-day', async () => {
    const env = authEnv()
    const code = await requestCode(env)
    await auth(env, '/api/auth/verify', { email: A, code: code === '000000' ? '111111' : '000000' })
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE key = 'admin-verify-fail-day'").first<{ n: number }>()
    expect(n!.n).toBe(1)
  })
  it('lần thứ 11 cùng IP trong 600 s → 429', async () => {
    const env = authEnv()
    for (let i = 0; i < 10; i++) await auth(env, '/api/auth/verify', { email: A, code: '000000' })
    const r = await auth(env, '/api/auth/verify', { email: A, code: '000000' })
    expect(r.res.status).toBe(429)
    expect(r.body).toEqual({ ok: false, error: 'Bạn thử quá nhiều lần, thử lại sau 10 phút' })
    expect((await auth(env, '/api/auth/verify', { email: A, code: '000000' }, NOW, '2.2.2.2')).res.status).toBe(401)
  })
})

describe('logout', () => {
  it('Set-Cookie Max-Age=0', async () => {
    const { res, body } = await auth(authEnv(), '/api/auth/logout', {})
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true })
    expect(res.headers.get('set-cookie')).toBe('__Host-admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0')
  })
})

describe('verifySession', () => {
  const val = (setCookie: string) => /__Host-admin_session=[^;]*/.exec(setCookie)![0]
  const ALLOWED = [A, B]
  it('cookie đúng → trả email; nhiều cookie, có khoảng trắng → trả email', async () => {
    const c = val(await makeSessionCookie('s', A, NOW))
    expect(await verifySession('s', ALLOWED, c, NOW)).toBe(A)
    expect(await verifySession('s', ALLOWED, `foo=1;  ${c} ; bar=2`, NOW)).toBe(A)
    const cb = val(await makeSessionCookie('s', B, NOW))
    expect(await verifySession('s', ALLOWED, cb, NOW)).toBe(B)
  })
  it('cookie chứa email dạng base64url', async () => {
    const c = val(await makeSessionCookie('s', B, NOW))
    const [b64] = c.slice('__Host-admin_session='.length).split('.')
    expect(b64).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(atob(b64.replace(/-/g, '+').replace(/_/g, '/'))).toBe(B)
  })
  it('sai sig / hết hạn / secret khác / rác → null', async () => {
    const c = val(await makeSessionCookie('s', A, NOW))
    const flipped = c.slice(0, -1) + (c.endsWith('0') ? '1' : '0')
    expect(await verifySession('s', ALLOWED, flipped, NOW)).toBeNull()
    expect(await verifySession('s', ALLOWED, c, NOW + 604_801_000)).toBeNull()
    expect(await verifySession('t', ALLOWED, c, NOW)).toBeNull()
    expect(await verifySession('', ALLOWED, c, NOW)).toBeNull()
    expect(await verifySession('s', [], c, NOW)).toBeNull()
    const far = val(await makeSessionCookie('s', A, NOW + 10_000_000))
    expect(await verifySession('s', ALLOWED, far, NOW)).toBeNull()
    for (const h of [
      '__Host-admin_session=abc', '__Host-admin_session=', '', null, ';;;', '__Host-admin_session=1.2.3',
      '__Host-admin_session=x.y', '__Host-admin_session=...', '__Host-admin_session=%%%.1.2', '__Host-admin_session=YQ.1.2.3',
      '__Host-admin_session=YWJj=.1.2', '__Host-admin_session=Y.1.2', '__Host-admin_session=_w.1.2',
    ]) {
      expect(await verifySession('s', ALLOWED, h, NOW)).toBeNull()
    }
  })
  it('email không còn trong allowed → null (bỏ khỏi ADMIN_EMAILS là mất phiên)', async () => {
    const c = val(await makeSessionCookie('s', B, NOW))
    expect(await verifySession('s', [A], c, NOW)).toBeNull()
  })
  it('sửa phần email trong cookie → null', async () => {
    const c = val(await makeSessionCookie('s', A, NOW))
    const [, exp, sig] = c.slice('__Host-admin_session='.length).split('.')
    const forged = `__Host-admin_session=${btoa(B).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.${exp}.${sig}`
    expect(await verifySession('s', ALLOWED, forged, NOW)).toBeNull()
  })
  it('cookie định dạng cũ {exp}.{sig} → null', async () => {
    const exp = Math.floor(NOW / 1000) + 3600
    const sig = await hmacHex('s', `session|${A}|${exp}`)
    expect(await verifySession('s', ALLOWED, `__Host-admin_session=${exp}.${sig}`, NOW)).toBeNull()
  })
})

describe('cổng trong handler', () => {
  const handler = createAdminHandler()
  it('secret có xuống dòng cuối → đăng nhập và /api/auth/me vẫn 200', async () => {
    const env = authEnv({ ADMIN_SESSION_SECRET: 's\n' })
    const rc = fakeCtx()
    await handler.fetch(req('/api/auth/request-code', { email: A }), env, rc)
    await rc.flush()
    const code = /(\d{6})$/.exec(lastEnvelope().data.subject)![1]
    const v = await handler.fetch(req('/api/auth/verify', { email: A, code }), env, fakeCtx())
    expect(v.status).toBe(200)
    const cookie = /__Host-admin_session=[^;]*/.exec(v.headers.get('set-cookie')!)![0]
    const me = await handler.fetch(new Request(ORIGIN + '/api/auth/me', { headers: { cookie } }), env, fakeCtx())
    expect(me.status).toBe(200)
  })
  it('qua handler: mail gửi nền (waitUntil), phản hồi không chờ Apps Script', async () => {
    let release!: () => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = () => r(new Response('{"ok":true}')))))
    const env = authEnv()
    const ctx = fakeCtx()
    const res = await handler.fetch(req('/api/auth/request-code', { email: A }), env, ctx)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, message: OK_MSG })
    expect(await count(env)).toBe(1)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    release()
    await ctx.flush()
    expect(lastEnvelope().data.to).toBe(A)
  })
  it('thiếu ADMIN_SESSION_SECRET → request-code 401', async () => {
    const env = authEnv({ ADMIN_SESSION_SECRET: '' })
    const res = await handler.fetch(req('/api/auth/request-code', { email: A }), env, fakeCtx())
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('POST /api/auth/verify thiếu Origin → 403', async () => {
    const r = new Request(ORIGIN + '/api/auth/verify', { method: 'POST', body: '{"email":"a@x.com","code":"123456"}' })
    expect((await handler.fetch(r, authEnv(), fakeCtx())).status).toBe(403)
  })
  it('đăng nhập đầy đủ qua handler rồi gọi /api/auth/me', async () => {
    const env = authEnv()
    const rc = fakeCtx()
    await handler.fetch(req('/api/auth/request-code', { email: A }), env, rc)
    await rc.flush()
    const code = /(\d{6})$/.exec(lastEnvelope().data.subject)![1]
    const v = await handler.fetch(req('/api/auth/verify', { email: A, code }), env, fakeCtx())
    expect(v.status).toBe(200)
    const cookie = /__Host-admin_session=[^;]*/.exec(v.headers.get('set-cookie')!)![0]
    const me = await handler.fetch(
      new Request(ORIGIN + '/api/auth/me', { headers: { cookie: cookie } }),
      env,
      fakeCtx(),
    )
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ ok: true, owner: true })
  })
  it('admin phụ đăng nhập qua handler → /api/auth/me đúng { ok: true }', async () => {
    const env = authEnv()
    const rc = fakeCtx()
    await handler.fetch(req('/api/auth/request-code', { email: B }), env, rc)
    await rc.flush()
    expect(lastEnvelope().data.to).toBe(B)
    const code = /(\d{6})$/.exec(lastEnvelope().data.subject)![1]
    const v = await handler.fetch(req('/api/auth/verify', { email: B, code }), env, fakeCtx())
    expect(v.status).toBe(200)
    const cookie = /__Host-admin_session=[^;]*/.exec(v.headers.get('set-cookie')!)![0]
    const me = await handler.fetch(new Request(ORIGIN + '/api/auth/me', { headers: { cookie } }), env, fakeCtx())
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ ok: true })
  })
})
