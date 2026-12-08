import { STATUSES } from '../../src/shared/orderStatus.ts'
import type { Env } from '../shared/env.ts'
import { json } from '../shared/http.ts'
import { getStats } from '../shared/orderRepo.ts'
import { getWeeklyStats } from '../shared/weeklyStats.ts'

// Trả null nếu không phải GET /api/stats hoặc GET /api/stats/weekly.
export async function handleStats(req: Request, env: Env, url: URL, now = new Date()): Promise<Response | null> {
  if (req.method !== 'GET') return null
  if (url.pathname === '/api/stats') {
    return json({ ok: true, ...(await getStats(env.DB, now, STATUSES)) })
  }
  if (url.pathname === '/api/stats/weekly') {
    const raw = url.searchParams.get('weeks')
    let weeksCount: 8 | 12 = 8
    if (raw !== null && raw !== '') {
      if (raw === '8') weeksCount = 8
      else if (raw === '12') weeksCount = 12
      else return json({ ok: false, error: 'Số tuần chỉ nhận 8 hoặc 12' }, 400)
    }
    const weeks = await getWeeklyStats(env.DB, now, weeksCount)
    return json({ ok: true, weeks })
  }
  return null
}
