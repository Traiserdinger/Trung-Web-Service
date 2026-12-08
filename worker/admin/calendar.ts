import type { Env } from '../shared/env.ts'
import { json } from '../shared/http.ts'
import { getCalendarMonth } from '../shared/orderRepo.ts'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const VN_OFFSET_MS = 7 * 3_600_000

// Tháng hiện tại theo giờ VN (YYYY-MM).
export function currentVnMonth(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 7)
}

// GET /api/calendar?month=YYYY-MM
export async function handleCalendar(req: Request, env: Env, url: URL, now = new Date()): Promise<Response | null> {
  if (url.pathname !== '/api/calendar' || req.method !== 'GET') return null
  const raw = url.searchParams.get('month')
  const month = raw === null || raw === '' ? currentVnMonth(now) : raw
  if (!MONTH_RE.test(month)) return json({ ok: false, error: 'Tháng không hợp lệ' }, 400)
  const data = await getCalendarMonth(env.DB, month)
  return json({ ok: true, ...data })
}
