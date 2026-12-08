import type { OrderStatus } from '../shared/orderStatus.ts'
import type { AuditAction } from '../shared/audit.ts'
import type {
  CalibrationGroupSummary,
  CalibrationMaterial,
  CalibrationSampleRow,
  CalibrationSetting,
} from '../shared/calibration.ts'

export type {
  CalibrationGroupSummary,
  CalibrationMaterial,
  CalibrationSampleRow,
  CalibrationSetting,
}

// Khớp worker/shared/orderRepo.ts; placements/footprint là chuỗi JSON.
export interface OrderFileRow {
  orderCode: string
  fileNo: number
  role: 'source' | 'plate'
  fileName: string
  fileSize: number
  fileType: 'stl' | '3mf'
  fileDelivery: 'upload' | 'zalo'
  fileStatus: 'pending' | 'saved' | 'zalo'
  driveUrl: string | null
}

export interface OrderItemRow {
  orderCode: string
  itemNo: number
  fileNo: number
  name: string
  dims: string
  volume: number
  surfaceArea: number
  scale: number
  orient: string | null
  infillPercent: number
  wallLoops: number
  support: number
  quantity: number
  placements: string | null
  footprint: string | null
}

export const SESSION_EXPIRED = 'Phiên đăng nhập hết hạn, vui lòng đăng nhập lại'

export interface OrderListItem {
  code: string
  createdAt: string
  orderType: string
  customerName: string
  customerPhone: string
  colorName: string | null
  colorHex: string | null
  fileStatus: string | null
  status: OrderStatus
  statusUpdatedAt: string
  finalTotal?: number | null
  estimateTotal?: number | null
  finalHours?: number | null
  dueDate?: string | null
  printStartedAt?: string | null
  paidAt?: string | null
}

export interface FinalQuoteInput {
  total: number
  grams: number
  hours: number
  materialColor: string
}

export interface FinalQuoteSnapshot {
  finalTotal: number
  finalGrams: number
  finalHours: number
  finalMaterialColor: string
}

export interface OrderRow extends Omit<OrderListItem, 'orderType'> {
  orderType: string
  consultReasons: string | null
  customerEmail: string | null
  customerNote: string | null
  settings: string | null
  dims: string | null
  surfaceArea: number | null
  volume: number | null
  scale: number | null
  estimate: string | null
  colorId: number | null
  fileName: string | null
  fileSize: number | null
  fileDelivery: string | null
  driveUrl: string | null
  fingerprint: string | null
  deliveryMethod: string
  pickupStore: string | null
  deliveryAddress: string | null
  finalTotal?: number | null
  finalGrams?: number | null
  finalHours?: number | null
  finalMaterialColor?: string | null
  printStartedAt?: string | null
  paidAt?: string | null
  dueDate?: string | null
}

export interface StatusSnapshot {
  status: OrderStatus
  printStartedAt: string | null
  paidAt: string | null
  finalHours: number | null
}

export interface OrderEvent {
  id: number
  orderCode: string
  status: OrderStatus
  note: string | null
  createdAt: string
  emailSent: number | null
}

export interface AdminColor {
  id: number
  name: string
  hex: string
  sort: number
  active: number
}

export interface OrdersPage {
  orders: OrderListItem[]
  total: number
  page: number
  pageSize: number
}

async function call<T>(path: string, init?: { method: string; body?: unknown }, auth = false): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method: init?.method ?? 'GET',
      credentials: 'same-origin',
      headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new Error('Không kết nối được máy chủ, kiểm tra mạng và thử lại')
  }
  // Với /api/auth/*, 401 là lỗi nghiệp vụ (sai mã), giữ nguyên chữ của server.
  if (!auth && (res.status === 401 || res.redirected || res.type === 'opaqueredirect')) throw new Error(SESSION_EXPIRED)
  let data: { ok?: boolean; error?: string } & Record<string, unknown> = {}
  try {
    data = await res.json()
  } catch {
    // phản hồi không phải JSON: rơi xuống thông báo chung
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || `Lỗi ${res.status}`)
  return data as T
}

export async function listOrders(f: { status: string; q: string; page: number }): Promise<OrdersPage> {
  const p = new URLSearchParams()
  if (f.status) p.set('status', f.status)
  if (f.q) p.set('q', f.q)
  p.set('page', String(f.page))
  return call<OrdersPage>(`/api/orders?${p}`)
}

export async function listActiveOrders(q = ''): Promise<{ orders: OrderListItem[]; truncated: boolean }> {
  const p = new URLSearchParams({ active: '1' })
  if (q) p.set('q', q)
  return call<{ orders: OrderListItem[]; truncated: boolean }>(`/api/orders?${p}`)
}

export const getOrder = (code: string) =>
  call<{ order: OrderRow; events: OrderEvent[]; files: OrderFileRow[]; items: OrderItemRow[] }>(`/api/orders/${encodeURIComponent(code)}`)

export const setStatus = (
  code: string,
  status: OrderStatus,
  note?: string,
  opts?: { sendEmail?: boolean; quote?: FinalQuoteInput; hours?: number; markPaid?: boolean },
) =>
  call<{ event: OrderEvent; order: StatusSnapshot; quote?: FinalQuoteSnapshot }>(
    `/api/orders/${encodeURIComponent(code)}/status`,
    {
      method: 'POST',
      body: {
        status,
        note,
        sendEmail: opts?.sendEmail,
        quote: opts?.quote,
        hours: opts?.hours,
        markPaid: opts?.markPaid,
      },
    },
  )

export const setPayment = (code: string, paid: boolean) =>
  call<{ paidAt: string | null }>(`/api/orders/${encodeURIComponent(code)}/payment`, {
    method: 'PATCH',
    body: { paid },
  })

export const setSchedule = (code: string, dueDate: string | null) =>
  call<{ dueDate: string | null }>(`/api/orders/${encodeURIComponent(code)}/schedule`, {
    method: 'PATCH',
    body: { dueDate },
  })

export interface CalendarOrderItem {
  code: string
  customerName: string
  colorName: string | null
  colorHex: string | null
  status: OrderStatus
  finalHours: number | null
  dueDate: string | null
  printStartedAt: string | null
  paidAt: string | null
}

export interface CalendarDay {
  printHours: number
  printing: CalendarOrderItem[]
  due: CalendarOrderItem[]
}

export interface CalendarMonth {
  month: string
  days: Record<string, CalendarDay>
}

export const getCalendar = (month: string) =>
  call<CalendarMonth>(`/api/calendar?month=${encodeURIComponent(month)}`)

export const updateQuote = (code: string, body: FinalQuoteInput & { note?: string; sendEmail?: boolean }) =>
  call<{ quote: FinalQuoteSnapshot; emailSent: boolean }>(`/api/orders/${encodeURIComponent(code)}/quote`, {
    method: 'PATCH',
    body,
  })

export const deleteOrder = (code: string) =>
  call<{ ok: true }>(`/api/orders/${encodeURIComponent(code)}`, { method: 'DELETE', body: { confirm: code } })

export const listColors = () => call<{ colors: AdminColor[] }>('/api/colors')

export const createColor = (name: string, hex: string) =>
  call<{ color: AdminColor }>('/api/colors', { method: 'POST', body: { name, hex } })

export const patchColor = (id: number, patch: Partial<Pick<AdminColor, 'name' | 'hex' | 'sort'>> & { active?: boolean }) =>
  call<{ color: AdminColor }>(`/api/colors/${id}`, { method: 'PATCH', body: patch })

// Đổi thứ tự hai màu trong một lần gọi; trả hai màu sau khi đổi.
export const swapColors = (a: number, b: number) =>
  call<{ a: AdminColor; b: AdminColor }>('/api/colors/swap', { method: 'POST', body: { a, b } })

export const requestCode = async (email: string) =>
  (await call<{ message: string }>('/api/auth/request-code', { method: 'POST', body: { email } }, true)).message

export const verifyCode = async (email: string, code: string) => {
  await call<{ ok: true }>('/api/auth/verify', { method: 'POST', body: { email, code } }, true)
}

export const logout = async () => {
  await call<{ ok: true }>('/api/auth/logout', { method: 'POST', body: {} }, true)
}

// null: chưa đăng nhập (hoặc lỗi mạng); owner chỉ true khi server trả đúng owner: true.
export async function checkSession(): Promise<{ owner: boolean } | null> {
  try {
    const r = await call<{ ok: true; owner?: unknown }>('/api/auth/me', undefined, true)
    return { owner: r.owner === true }
  } catch {
    return null
  }
}

export interface Stats {
  byStatus: Record<OrderStatus, number>
  last7Days: number
  estimate30Days: number
  pendingFiles: number
  attention: OrderListItem[]
  unpaidDone: OrderListItem[]
}

export const getStats = () => call<Stats>('/api/stats')

export interface WeeklyPoint {
  weekStart: string
  weekEnd: string
  elapsedDays: number
  revenueVnd: number
  spoolCostVnd: number
  gramsUsed: number
  printHours: number
  paidOrderCount: number
}

export const getWeeklyStats = (weeks: 8 | 12 = 8) =>
  call<{ weeks: WeeklyPoint[] }>(`/api/stats/weekly?weeks=${weeks}`)

export interface SpoolRow {
  id: number
  purchasedAt: string
  colorId: number | null
  colorName: string
  colorHex: string | null
  material: string
  weightGrams: number
  priceVnd: number
  note: string | null
  createdAt: string
}

export interface CreateSpoolInput {
  colorId?: number | null
  colorName: string
  colorHex?: string | null
  material?: string
  weightGrams?: number
  priceVnd: number
  purchasedAt?: string
  note?: string | null
}

export const listSpools = () => call<{ spools: SpoolRow[]; monthTotalVnd: number }>('/api/spools')

export const createSpool = (input: CreateSpoolInput) =>
  call<{ spool: SpoolRow }>('/api/spools', { method: 'POST', body: input })

export const deleteSpool = (id: number) =>
  call<{ ok: true }>(`/api/spools/${id}`, { method: 'DELETE' })

// Một dòng lịch sử thay đổi (chỉ chủ xem được); detail đã được server parse.
export interface AuditRow {
  id: number
  at: string
  actor: string
  action: AuditAction
  target: string
  detail: Record<string, unknown>
  // null: chủ tự làm, không cần báo; 1: đã gửi mail; 0: chưa gửi được mail.
  notified: number | null
}

export const listAudit = (page: number) =>
  call<{ entries: AuditRow[]; page: number; pageSize: number; total: number }>(`/api/audit?page=${page}`)

export interface CalibrationReport {
  settings: CalibrationSetting[]
  groups: Record<CalibrationMaterial, CalibrationGroupSummary>
  samples: CalibrationSampleRow[]
}

export const getCalibration = () => call<CalibrationReport>('/api/calibration')

export const applyCalibration = (input: {
  material: CalibrationMaterial
  gramsFactor: number
  hoursFactor: number
  sampleCount: number
}) => call<{ setting: CalibrationSetting }>('/api/calibration/apply', { method: 'POST', body: input })

export const resetCalibration = async (material: CalibrationMaterial): Promise<void> => {
  await call<{ ok: true }>('/api/calibration/reset', { method: 'POST', body: { material } })
}

export const setOrderCalibration = (code: string, excluded: boolean) =>
  call<{ excluded: boolean }>(`/api/orders/${encodeURIComponent(code)}/calibration`, {
    method: 'PATCH',
    body: { excluded },
  })
