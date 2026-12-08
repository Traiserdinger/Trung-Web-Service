import type { OrderStatus } from '../../shared/orderStatus.ts'

export const KANBAN_STATUSES: readonly OrderStatus[] = [
  'received',
  'paid',
  'confirmed',
  'printing',
  'printed',
  'shipping',
]

// Nhãn hạn giao theo ngày giờ Việt Nam (Asia/Ho_Chi_Minh, YYYY-MM-DD).

const VN_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const DAY_MS = 86_400_000
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export interface DeadlineInfo {
  label: string
  tone: 'neutral' | 'soon' | 'overdue'
}

/** Chuyển thời điểm hiện tại thành số ngày UTC tương ứng với ngày lịch tại Việt Nam. */
function vnTodayDay(now: Date): number {
  const parts = Object.fromEntries(VN_DATE_FMT.formatToParts(now).map((p) => [p.type, p.value]))
  return Math.floor(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / DAY_MS)
}

/** Tính nhãn hạn giao cho thẻ đơn; trả null nếu không có hạn, sai định dạng, hoặc đơn đã xong/huỷ. */
export function deadlineInfo(
  dueDate: string | null | undefined,
  status: string,
  now: Date = new Date(),
): DeadlineInfo | null {
  if (!dueDate || status === 'done' || status === 'cancelled') return null
  const m = DATE_RE.exec(dueDate.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const dueUtc = Date.UTC(year, month - 1, day)
  const check = new Date(dueUtc)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  const diffDays = Math.floor(dueUtc / DAY_MS) - vnTodayDay(now)
  if (diffDays < 0) return { label: `Trễ ${Math.abs(diffDays)} ngày`, tone: 'overdue' }
  if (diffDays === 0) return { label: 'Cần hôm nay', tone: 'soon' }
  if (diffDays === 1) return { label: 'Cần mai', tone: 'soon' }
  return { label: `Cần ${m[3]}/${m[2]}`, tone: 'neutral' }
}

const UNPAID_WARN_STATUSES = new Set(['printing', 'printed', 'shipping'])

/** Đơn đang in / đã in / đang giao nhưng chưa thu tiền. */
export function isUnpaidActive(order: { status: string; paidAt?: string | null }): boolean {
  return UNPAID_WARN_STATUSES.has(order.status) && !order.paidAt
}
