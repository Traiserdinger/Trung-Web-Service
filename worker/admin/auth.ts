import type { Env } from '../shared/env.ts'
import { callAppsScript } from '../shared/appsScript.ts'
import { hmacHex, safeEqual } from '../shared/hmac.ts'
import { json, readJson } from '../shared/http.ts'
import { hit, isFull } from '../shared/rateLimit.ts'

const CODE_TTL_SEC = 600
const MAX_ATTEMPTS = 5
const SESSION_TTL_SEC = 604_800
const COOKIE = '__Host-admin_session'
const COOKIE_ATTRS = 'HttpOnly; Secure; SameSite=Strict; Path=/'

// Secret đã cắt khoảng trắng; dùng ở mọi nơi để cổng và cookie luôn khớp.
export const sessionSecret = (env: Env): string => env.ADMIN_SESSION_SECRET?.trim() ?? ''

// Danh sách email quản trị (chữ thường, đã trim, bỏ rỗng, giữ thứ tự).
export function adminEmails(env: Env): string[] {
  return (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
}

// Email đầu tiên là chủ; '' nếu chưa cấu hình.
export const ownerEmail = (env: Env): string => adminEmails(env)[0] ?? ''

// Chuẩn hoá email người dùng nhập; giá trị không phải chuỗi thành ''.
const normEmail = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '')

const enc = new TextEncoder()
const b64url = (s: string): string =>
  btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Giải base64url nghiêm ngặt: sai ký tự, sai độ dài hoặc UTF-8 hỏng → null, không ném.
function fromB64url(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) return null
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
    const out = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    // Chỉ nhận dạng mã hoá chuẩn duy nhất.
    return b64url(out) === s ? out : null
  } catch {
    return null
  }
}

// Giá trị cookie: {base64url(email)}.{exp}.{sig}, sig ký `session|{email}|{exp}`.
export async function makeSessionCookie(secret: string, email: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + SESSION_TTL_SEC
  const sig = await hmacHex(secret, `session|${email}|${exp}`)
  return `${COOKIE}=${b64url(email)}.${exp}.${sig}; ${COOKIE_ATTRS}; Max-Age=${SESSION_TTL_SEC}`
}

// Trả email của phiên nếu chữ ký đúng, chưa hết hạn và email còn trong `allowed`; ngược lại null.
// Cookie định dạng cũ ({exp}.{sig}) không còn hợp lệ.
export async function verifySession(
  secret: string,
  allowed: string[],
  cookieHeader: string | null,
  now = Date.now(),
): Promise<string | null> {
  try {
    if (!secret || allowed.length === 0 || !cookieHeader) return null
    let value: string | null = null
    for (const part of cookieHeader.split(';')) {
      const eq = part.indexOf('=')
      if (eq > 0 && part.slice(0, eq).trim() === COOKIE) {
        value = part.slice(eq + 1).trim()
        break
      }
    }
    if (!value) return null
    const parts = value.split('.')
    if (parts.length !== 3) return null
    const [emailPart, expStr, sig] = parts
    const email = fromB64url(emailPart)
    if (!email) return null
    const exp = Number(expStr)
    if (!Number.isInteger(exp) || String(exp) !== expStr) return null
    const nowSec = Math.floor(now / 1000)
    if (nowSec > exp || exp > nowSec + SESSION_TTL_SEC) return null
    const expected = await hmacHex(secret, `session|${email}|${exp}`)
    if (!safeEqual(expected, sig)) return null
    return allowed.includes(email) ? email : null
  } catch {
    return null
  }
}

function newCode(): string {
  const buf = new Uint32Array(1)
  // Loại bỏ phần dư để 6 chữ số phân bố đều (rejection sampling).
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % 1_000_000)
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return String(buf[0] % 1_000_000).padStart(6, '0')
}

const codeHash = (secret: string, code: string) => hmacHex(secret, `code|${code}`)
const BAD_CODE = { ok: false, error: 'Mã không đúng hoặc đã hết hạn' }
const SENT = { ok: true, message: 'Đã gửi mã nếu email hợp lệ' }

async function requestCode(req: Request, env: Env, now: number, ctx?: ExecutionContext): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown'
  const tooManyToday = () =>
    json({ ok: false, error: 'Đã gửi quá nhiều mã hôm nay, vui lòng thử lại sau' }, 429)
  // Trần ngày đã đầy thì không tốn lượt IP.
  if (await isFull(env.DB, 'admin-code-day', 20, 86_400, now)) return tooManyToday()
  if (!(await hit(env.DB, 'admin-code-ip:' + ip, 3, CODE_TTL_SEC, now))) {
    return json({ ok: false, error: 'Bạn đã yêu cầu quá nhiều mã, thử lại sau 10 phút' }, 429)
  }
  if (!(await hit(env.DB, 'admin-code-day', 20, 86_400, now))) return tooManyToday()
  // Kiểm tra email SAU rate limit: email lạ vẫn tốn lượt và nhận cùng thông báo chung.
  const body = await readJson<{ email?: unknown }>(req, 1000)
  const email = normEmail(body?.email)
  if (!adminEmails(env).includes(email)) return json(SENT)
  const code = newCode()
  // Mã mới chỉ huỷ mã cũ của cùng email: admin khác đang chờ mã vẫn dùng được.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_codes WHERE email = ?').bind(email),
    env.DB.prepare('INSERT INTO admin_codes (code_hash, expires_at, email) VALUES (?, ?, ?)').bind(
      await codeHash(sessionSecret(env), code),
      Math.floor(now / 1000) + CODE_TTL_SEC,
      email,
    ),
  ])
  // Lỗi gửi mail bị nuốt: không lộ việc gửi mail lỗi.
  const mail = callAppsScript(env, 'notifyStatus', {
    to: email,
    subject: `[In 3D Trung] Mã đăng nhập quản trị: ${code}`,
    text: `${code}\nMã có hiệu lực trong 10 phút.\nNếu không phải bạn, bỏ qua email này.`,
  }).then(
    () => {},
    () => {},
  )
  // Gửi mail nền sau khi trả lời (waitUntil) để thời gian phản hồi không lộ email có trong danh sách hay không.
  if (ctx) ctx.waitUntil(mail)
  else await mail
  return json(SENT)
}

async function verifyCode(req: Request, env: Env, now: number): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown'
  if (!(await hit(env.DB, 'admin-verify:' + ip, 10, CODE_TTL_SEC, now))) {
    return json({ ok: false, error: 'Bạn thử quá nhiều lần, thử lại sau 10 phút' }, 429)
  }
  // Kiểm tra trần ngày trước mọi so khớp email/mã, để email không phải admin cũng nhận đúng 429 như admin (không lộ ai là admin).
  if (await isFull(env.DB, 'admin-verify-fail-day', 30, 86_400, now)) {
    return json({ ok: false, error: 'Đã nhập sai quá nhiều lần hôm nay, vui lòng thử lại sau' }, 429)
  }
  const body = await readJson<{ email?: unknown; code?: unknown }>(req, 1000)
  const email = normEmail(body?.email)
  const code = typeof body?.code === 'string' ? body.code.replace(/\s+/g, '') : ''
  if (!/^\d{6}$/.test(code) || !adminEmails(env).includes(email)) return json(BAD_CODE, 401)

  // Chiếm một lượt thử nguyên tử (chỉ mã của email này) trước khi so sánh: request song song không vượt trần 5 lần.
  const row = await env.DB
    .prepare(
      `UPDATE admin_codes SET attempts = attempts + 1
       WHERE id = (SELECT id FROM admin_codes WHERE email = ? AND expires_at > ? AND attempts < ? ORDER BY id DESC LIMIT 1)
       RETURNING id, code_hash, attempts`,
    )
    .bind(email, Math.floor(now / 1000), MAX_ATTEMPTS)
    .first<{ id: number; code_hash: string; attempts: number }>()
  if (!row) return json(BAD_CODE, 401)

  const secret = sessionSecret(env)
  if (safeEqual(await codeHash(secret, code), row.code_hash)) {
    // Xoá nguyên tử: chỉ một request thắng khi hai request cùng dùng một mã.
    const del = await env.DB.prepare('DELETE FROM admin_codes WHERE id = ?').bind(row.id).run()
    if (del.meta.changes !== 1) return json(BAD_CODE, 401)
    const res = json({ ok: true })
    res.headers.append('Set-Cookie', await makeSessionCookie(secret, email, now))
    return res
  }
  await hit(env.DB, 'admin-verify-fail-day', 30, 86_400, now)
  if (row.attempts >= MAX_ATTEMPTS) await env.DB.prepare('DELETE FROM admin_codes WHERE id = ?').bind(row.id).run()
  return json(BAD_CODE, 401)
}

// Xử lý request-code / verify / logout; đường dẫn khác trả null.
// Có ctx thì mail chứa mã được gửi nền sau khi trả lời; không có (test gọi trực tiếp) thì chờ gửi xong.
export async function handleAuth(
  req: Request,
  env: Env,
  url: URL,
  now = Date.now(),
  ctx?: ExecutionContext,
): Promise<Response | null> {
  if (req.method !== 'POST') return null
  switch (url.pathname) {
    case '/api/auth/request-code':
      return requestCode(req, env, now, ctx)
    case '/api/auth/verify':
      return verifyCode(req, env, now)
    case '/api/auth/logout': {
      const res = json({ ok: true })
      res.headers.append('Set-Cookie', `${COOKIE}=; ${COOKIE_ATTRS}; Max-Age=0`)
      return res
    }
    default:
      return null
  }
}
