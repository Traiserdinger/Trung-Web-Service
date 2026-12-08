// Thống kê theo tuần (Thứ 2 → Chủ nhật, giờ VN +7h) cho biểu đồ trang Tổng quan.

const DAY_MS = 86_400_000
const VN_OFFSET_MS = 7 * 3_600_000

export interface WeeklyPoint {
  weekStart: string      // YYYY-MM-DD (Thứ 2 giờ VN)
  weekEnd: string        // YYYY-MM-DD (Chủ nhật giờ VN)
  elapsedDays: number    // 7 cho tuần đã qua, 1..7 cho tuần hiện tại
  revenueVnd: number
  spoolCostVnd: number
  gramsUsed: number
  printHours: number
  paidOrderCount: number
}

function formatYmdUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function parseYmdUtcMs(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

export async function getWeeklyStats(
  db: D1Database,
  now: Date,
  weeksCount: 8 | 12,
): Promise<WeeklyPoint[]> {
  const vnNow = new Date(now.getTime() + VN_OFFSET_MS)
  const todayUtcMs = Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate())
  const daysSinceMonday = (vnNow.getUTCDay() + 6) % 7
  const currentMondayMs = todayUtcMs - daysSinceMonday * DAY_MS
  const firstMondayMs = currentMondayMs - (weeksCount - 1) * 7 * DAY_MS
  const lastSundayMs = currentMondayMs + 6 * DAY_MS

  const firstStart = formatYmdUtc(firstMondayMs)
  const lastEnd = formatYmdUtc(lastSundayMs)

  const weeks: WeeklyPoint[] = []
  for (let i = 0; i < weeksCount; i++) {
    const startMs = firstMondayMs + i * 7 * DAY_MS
    const endMs = startMs + 6 * DAY_MS
    weeks.push({
      weekStart: formatYmdUtc(startMs),
      weekEnd: formatYmdUtc(endMs),
      elapsedDays: i === weeksCount - 1 ? daysSinceMonday + 1 : 7,
      revenueVnd: 0,
      spoolCostVnd: 0,
      gramsUsed: 0,
      printHours: 0,
      paidOrderCount: 0,
    })
  }

  const bucketOf = (ymd: string | null): WeeklyPoint | null => {
    if (!ymd) return null
    const ms = parseYmdUtcMs(ymd)
    if (ms === null) return null
    const diffDays = Math.floor((ms - firstMondayMs) / DAY_MS)
    if (diffDays < 0 || diffDays >= weeksCount * 7) return null
    return weeks[Math.floor(diffDays / 7)]
  }

  const [paidRows, spoolRows, usageRows] = await Promise.all([
    db
      .prepare(
        `SELECT date(paid_at, '+7 hours') AS vnDate,
          CASE
            WHEN final_total IS NOT NULL THEN final_total
            WHEN json_valid(estimate) AND json_type(estimate, '$.total') IN ('integer', 'real')
              THEN json_extract(estimate, '$.total')
            ELSE 0
          END AS amount
         FROM orders
         WHERE paid_at IS NOT NULL
           AND status != 'cancelled'
           AND date(paid_at, '+7 hours') >= ?1
           AND date(paid_at, '+7 hours') <= ?2`,
      )
      .bind(firstStart, lastEnd)
      .all<{ vnDate: string | null; amount: number }>(),
    db
      .prepare(
        `SELECT purchased_at AS vnDate, price_vnd AS priceVnd
         FROM filament_spools
         WHERE purchased_at >= ?1 AND purchased_at <= ?2`,
      )
      .bind(firstStart, lastEnd)
      .all<{ vnDate: string; priceVnd: number }>(),
    db
      .prepare(
        `SELECT date(COALESCE(print_started_at, created_at), '+7 hours') AS vnDate,
          final_grams AS finalGrams,
          final_hours AS finalHours
         FROM orders
         WHERE status IN ('printing', 'printed', 'shipping', 'done')
           AND ((final_grams IS NOT NULL AND final_grams > 0) OR (final_hours IS NOT NULL AND final_hours > 0))
           AND date(COALESCE(print_started_at, created_at), '+7 hours') >= ?1
           AND date(COALESCE(print_started_at, created_at), '+7 hours') <= ?2`,
      )
      .bind(firstStart, lastEnd)
      .all<{ vnDate: string | null; finalGrams: number | null; finalHours: number | null }>(),
  ])

  for (const r of paidRows.results) {
    const b = bucketOf(r.vnDate)
    if (!b) continue
    b.revenueVnd += Number(r.amount) || 0
    b.paidOrderCount += 1
  }

  for (const r of spoolRows.results) {
    const b = bucketOf(r.vnDate)
    if (!b) continue
    b.spoolCostVnd += Number(r.priceVnd) || 0
  }

  for (const r of usageRows.results) {
    const b = bucketOf(r.vnDate)
    if (!b) continue
    if (typeof r.finalGrams === 'number' && r.finalGrams > 0) b.gramsUsed += r.finalGrams
    if (typeof r.finalHours === 'number' && r.finalHours > 0) b.printHours += r.finalHours
  }

  for (const w of weeks) {
    w.revenueVnd = Math.round(w.revenueVnd)
    w.spoolCostVnd = Math.round(w.spoolCostVnd)
    w.gramsUsed = Math.round(w.gramsUsed * 10) / 10
    w.printHours = Math.round(w.printHours * 10) / 10
  }

  return weeks
}
