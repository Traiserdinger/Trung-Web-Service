import type { Env } from '../shared/env.ts'
import { json } from '../shared/http.ts'
import { adminEmails, handleAuth, ownerEmail, sessionSecret, verifySession } from './auth.ts'
import { handleAudit } from './audit.ts'
import { handleCalendar } from './calendar.ts'
import { handleCalibration } from './calibration.ts'
import { handleColors } from './colors.ts'
import { handleOrders } from './orders.ts'
import { handleSpools } from './spools.ts'
import { handleStats } from './stats.ts'

export function createAdminHandler() {
  return {
    async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const url = new URL(req.url)
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)

      // Đóng kín: thiếu cấu hình thì từ chối mọi /api, kể cả /api/auth/*.
      const secret = sessionSecret(env)
      const emails = adminEmails(env)
      if (!secret || emails.length === 0) return json({ ok: false }, 401)

      if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) return json({ ok: false }, 403)

      const authed = await handleAuth(req, env, url, Date.now(), ctx)
      if (authed) return authed

      // actor: email của admin đang đăng nhập (đã chắc chắn còn trong ADMIN_EMAILS).
      const actor = await verifySession(secret, emails, req.headers.get('Cookie'))
      if (!actor) return json({ ok: false }, 401)
      if (url.pathname === '/api/auth/me' && req.method === 'GET') {
        // Admin phụ nhận đúng { ok: true }, không có khoá owner.
        return json(actor === ownerEmail(env) ? { ok: true, owner: true } : { ok: true })
      }

      return (
        (await handleOrders(req, env, url, actor, ctx)) ??
        (await handleCalendar(req, env, url)) ??
        (await handleStats(req, env, url)) ??
        (await handleColors(req, env, url, actor, ctx)) ??
        (await handleSpools(req, env, url, actor, ctx)) ??
        (await handleCalibration(req, env, url, actor, ctx)) ??
        (await handleAudit(req, env, url, actor)) ??
        json({ ok: false }, 404)
      )
    },
  }
}

export default createAdminHandler()
