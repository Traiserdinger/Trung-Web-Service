import { contactConfig } from '../../src/config/contactConfig.ts'
import { STATUS_LABEL, STATUSES, type OrderStatus } from '../../src/shared/orderStatus.ts'
import { normalizeVnPhone } from '../../src/utils/orderPayload.ts'
import { callAppsScript } from '../shared/appsScript.ts'
import { setOrderCalibrationExcluded } from '../shared/calibrationRepo.ts'
import type { Env } from '../shared/env.ts'
import { json, readJson } from '../shared/http.ts'
import {
  changeStatus, deleteOrder, ensureOrderChildren, getOrder, listActiveOrders, listEvents, listOrderFiles,
  listOrderItems, listOrders, PAGE_SIZE, setEventEmailSent, setOrderPaid, updateOrderDueDate, updateOrderQuote,
  type FinalQuote, type OrderRow,
} from '../shared/orderRepo.ts'
import { vnTime } from '../shared/vnTime.ts'
import type { AuditEntry } from '../../src/shared/audit.ts'
import { auditInsert, notifyOwner, recordAudit } from './audit.ts'
import { paymentEmail } from './paymentEmail.ts'

const NOTE_MAX = 500
const QUOTE_TOTAL_MIN = 1000
const QUOTE_TOTAL_MAX = 1_000_000_000
const QUOTE_GRAMS_MAX = 100_000
const QUOTE_HOURS_MAX = 10_000
const QUOTE_MATERIAL_MAX = 120

// Kiểm tra 4 thông số chốt thực tế của đơn.
function parseQuote(raw: unknown): { ok: true; quote: FinalQuote } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Thông số giá chốt không hợp lệ' }
  }
  const r = raw as Record<string, unknown>
  if (typeof r.total !== 'number' || !Number.isInteger(r.total) || r.total < QUOTE_TOTAL_MIN || r.total > QUOTE_TOTAL_MAX) {
    return { ok: false, error: 'Thành tiền phải là số nguyên từ 1.000 đến 1.000.000.000đ' }
  }
  if (typeof r.grams !== 'number' || !Number.isFinite(r.grams) || r.grams <= 0 || r.grams > QUOTE_GRAMS_MAX) {
    return { ok: false, error: 'Khối lượng nhựa phải lớn hơn 0 và không quá 100.000g' }
  }
  if (typeof r.hours !== 'number' || !Number.isFinite(r.hours) || r.hours <= 0 || r.hours > QUOTE_HOURS_MAX) {
    return { ok: false, error: 'Thời gian in phải lớn hơn 0 và không quá 10.000 giờ' }
  }
  const materialColor = typeof r.materialColor === 'string' ? r.materialColor.trim() : ''
  if (materialColor.length < 1 || materialColor.length > QUOTE_MATERIAL_MAX) {
    return { ok: false, error: 'Vật liệu và màu phải từ 1 đến 120 ký tự' }
  }
  return { ok: true, quote: { total: r.total, grams: r.grams, hours: r.hours, materialColor } }
}

const quoteResponse = (q: FinalQuote) => ({
  finalTotal: q.total,
  finalGrams: q.grams,
  finalHours: q.hours,
  finalMaterialColor: q.materialColor,
})

function orderQuote(order: OrderRow): FinalQuote | null {
  if (
    order.finalTotal != null &&
    order.finalGrams != null &&
    order.finalHours != null &&
    order.finalMaterialColor != null
  ) {
    return {
      total: order.finalTotal,
      grams: order.finalGrams,
      hours: order.finalHours,
      materialColor: order.finalMaterialColor,
    }
  }
  return null
}

// Tổng tạm tính trong cột estimate (JSON); null nếu không có hoặc hỏng.
function estimateTotal(estimate: string | null): number | null {
  if (!estimate) return null
  try {
    const total = (JSON.parse(estimate) as { total?: unknown } | null)?.total
    return typeof total === 'number' && Number.isFinite(total) ? total : null
  } catch {
    return null
  }
}

function statusEmail(order: OrderRow, status: OrderStatus, note: string | null, at: string, siteUrl: string) {
  const lines = [
    `Chào ${order.customerName},`,
    '',
    `Đơn ${order.code} của bạn vừa chuyển sang trạng thái: ${STATUS_LABEL[status]}`,
    `Thời điểm: ${vnTime(at)}`,
  ]
  if (note) lines.push(`Ghi chú: ${note}`)
  lines.push('', `Xem tiến độ đơn: ${siteUrl.replace(/\/+$/, '')}/tra-cuu?ma=${order.code}`, '', `Liên hệ Zalo ${contactConfig.phone}`)
  return {
    to: order.customerEmail,
    subject: `[In 3D Trung] Đơn ${order.code}: ${STATUS_LABEL[status]}`,
    text: lines.join('\n'),
  }
}

async function handleStatus(
  req: Request,
  env: Env,
  code: string,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = await readJson<{
    status?: unknown
    note?: unknown
    sendEmail?: unknown
    quote?: unknown
    hours?: unknown
    markPaid?: unknown
  }>(req)
  if (!body || !STATUSES.includes(body.status as OrderStatus)) return json({ ok: false, error: 'Trạng thái không hợp lệ' }, 400)
  const status = body.status as OrderStatus
  const sendEmail = body.sendEmail !== false
  let quote: FinalQuote | undefined
  if (body.quote !== undefined) {
    const parsed = parseQuote(body.quote)
    if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400)
    quote = parsed.quote
  }
  let hours: number | undefined
  if (body.hours !== undefined) {
    if (typeof body.hours !== 'number' || !Number.isFinite(body.hours) || body.hours <= 0 || body.hours > QUOTE_HOURS_MAX) {
      return json({ ok: false, error: 'Thời gian in phải lớn hơn 0 và không quá 10.000 giờ' }, 400)
    }
    hours = body.hours
  }
  let markPaid: boolean | undefined
  if (body.markPaid !== undefined) {
    if (typeof body.markPaid !== 'boolean') {
      return json({ ok: false, error: 'Giá trị đánh dấu đã thu tiền không hợp lệ' }, 400)
    }
    if (body.markPaid && status !== 'shipping' && status !== 'done') {
      return json({ ok: false, error: 'Chỉ đánh dấu đã thu tiền khi chuyển sang Đang giao hàng hoặc Hoàn tất' }, 400)
    }
    markPaid = body.markPaid
  }
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, NOTE_MAX) : null
  const order = await getOrder(env.DB, code)
  if (!order) return json({ ok: false }, 404)
  if (status === 'printing' && (quote?.hours ?? hours ?? order.finalHours ?? 0) <= 0) {
    return json({ ok: false, error: 'Cần nhập số giờ in' }, 400)
  }

  // Ghi DB trước, gọi Apps Script sau: mail lỗi không làm mất thay đổi.
  const extra = hours !== undefined || markPaid !== undefined ? { hours, markPaid } : undefined
  const { event, order: updatedOrder } = await changeStatus(
    env.DB, code, status, note, new Date().toISOString(), quote, extra,
  )
  let customerEmailed = false
  if (sendEmail && order.customerEmail?.trim()) {
    const effectiveQuote = quote ?? orderQuote(order)
    const mail =
      status === 'paid' && effectiveQuote
        ? paymentEmail(order, effectiveQuote, note, env.PUBLIC_SITE_URL)
        : statusEmail(order, status, note, event.createdAt, env.PUBLIC_SITE_URL)
    try {
      customerEmailed = await callAppsScript(env, 'notifyStatus', mail)
    } catch {
      customerEmailed = false
    }
    await setEventEmailSent(env.DB, event.id, customerEmailed)
    event.emailSent = customerEmailed ? 1 : 0
  }
  // Ghi lịch sử sau mail cho khách (để biết customerEmailed); mail cho chủ gửi nền, không ảnh hưởng phản hồi.
  await recordAudit(
    env,
    {
      actor,
      action: 'order.status',
      target: code,
      detail: {
        from: order.status,
        to: status,
        note,
        sendEmail,
        customerEmailed,
        ...(quote ? { quote } : {}),
        ...(hours !== undefined ? { hours } : {}),
        ...(markPaid ? { markPaid: true } : {}),
      },
    },
    origin,
    ctx,
  )
  return json({ ok: true, event, order: updatedOrder, ...(quote ? { quote: quoteResponse(quote) } : {}) })
}

// Cập nhật 4 thông số chốt thực tế của đơn (không đổi trạng thái, không tạo order_events).
async function handleQuote(
  req: Request,
  env: Env,
  code: string,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(req)
  const parsed = parseQuote(body)
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400)
  const { quote } = parsed
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, NOTE_MAX) : null
  const sendEmail = body?.sendEmail === true
  const order = await getOrder(env.DB, code)
  if (!order) return json({ ok: false }, 404)

  // Ghi DB trước, gửi mail sau: lỗi gửi mail không làm mất dữ liệu giá chốt.
  await updateOrderQuote(env.DB, code, quote)
  let customerEmailed = false
  if (sendEmail && order.customerEmail?.trim()) {
    try {
      customerEmailed = await callAppsScript(env, 'notifyStatus', paymentEmail(order, quote, note, env.PUBLIC_SITE_URL))
    } catch {
      customerEmailed = false
    }
  }
  await recordAudit(
    env,
    {
      actor,
      action: 'order.quote',
      target: code,
      detail: {
        before: {
          total: order.finalTotal ?? null,
          grams: order.finalGrams ?? null,
          hours: order.finalHours ?? null,
          materialColor: order.finalMaterialColor ?? null,
        },
        after: quote,
        sendEmail,
        customerEmailed,
      },
    },
    origin,
    ctx,
  )
  return json({ ok: true, quote: quoteResponse(quote), emailSent: customerEmailed })
}

const MANUAL_PAID_STATUSES = new Set<string>(['printing', 'printed', 'shipping', 'done'])

// Đánh dấu đã/chưa thu tiền độc lập với trạng thái đơn (chỉ cho đánh dấu khi đơn từ Đang in 3D trở đi).
async function handlePayment(
  req: Request,
  env: Env,
  code: string,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = await readJson<{ paid?: unknown }>(req)
  if (!body || typeof body.paid !== 'boolean') {
    return json({ ok: false, error: 'Giá trị đã thu tiền không hợp lệ' }, 400)
  }
  const order = await getOrder(env.DB, code)
  if (!order) return json({ ok: false }, 404)
  if (order.status === 'cancelled') return json({ ok: false, error: 'Đơn đã huỷ' }, 400)
  if (body.paid && !MANUAL_PAID_STATUSES.has(order.status)) {
    return json(
      { ok: false, error: 'Chỉ đánh dấu đã thu tiền cho đơn đang in, đã in, đang giao hoặc hoàn tất' },
      400,
    )
  }
  const res = await setOrderPaid(env.DB, code, body.paid, new Date().toISOString())
  if (!res) return json({ ok: false }, 404)
  await recordAudit(
    env,
    {
      actor,
      action: 'order.payment',
      target: code,
      detail: { paid: body.paid, before: res.before, after: res.after },
    },
    origin,
    ctx,
  )
  return json({ ok: true, paidAt: res.after })
}

// Kiểm tra ngày YYYY-MM-DD có thật trên lịch.
function isValidDateYmd(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

// Cập nhật ngày khách cần (due_date); cho phép sửa bất cứ lúc nào kể cả xoá bằng null.
async function handleSchedule(
  req: Request,
  env: Env,
  code: string,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = await readJson<{ dueDate?: unknown }>(req)
  if (!body || (body.dueDate !== null && !isValidDateYmd(body.dueDate))) {
    return json({ ok: false, error: 'Ngày hạn giao không hợp lệ' }, 400)
  }
  const res = await updateOrderDueDate(env.DB, code, body.dueDate)
  if (!res) return json({ ok: false }, 404)
  await recordAudit(
    env,
    {
      actor,
      action: 'order.schedule',
      target: code,
      detail: { before: res.before, after: res.after },
    },
    origin,
    ctx,
  )
  return json({ ok: true, dueDate: res.after })
}

// Bật/tắt loại đơn khỏi tập mẫu hiệu chỉnh báo giá.
async function handleOrderCalibration(
  req: Request,
  env: Env,
  code: string,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const body = await readJson<{ excluded?: unknown }>(req)
  if (!body || typeof body.excluded !== 'boolean') {
    return json({ ok: false, error: 'Giá trị loại khỏi mẫu không hợp lệ' }, 400)
  }
  const res = await setOrderCalibrationExcluded(env.DB, code, body.excluded)
  if (!res) return json({ ok: false }, 404)
  await recordAudit(
    env,
    {
      actor,
      action: 'order.calibration',
      target: code,
      detail: { excluded: body.excluded, before: res.before, after: res.after },
    },
    origin,
    ctx,
  )
  return json({ ok: true, excluded: res.after })
}

// Xoá đơn và ghi lịch sử (ảnh chụp đơn) trong cùng một batch, rồi báo chủ ở nền (ctx.waitUntil).
async function handleDelete(
  env: Env,
  order: OrderRow,
  actor: string,
  origin: string,
  ctx: ExecutionContext,
): Promise<Response> {
  const at = new Date().toISOString()
  const entry: AuditEntry = {
    actor,
    action: 'order.delete',
    target: order.code,
    detail: {
      code: order.code, customerName: order.customerName, customerPhone: order.customerPhone,
      status: order.status, total: order.finalTotal ?? estimateTotal(order.estimate), createdAt: order.createdAt,
    },
  }
  const results = await deleteOrder(env.DB, order.code, [auditInsert(env.DB, entry, at)])
  const id = (results.at(-1)?.results?.[0] as { id?: number } | undefined)?.id
  if (typeof id === 'number') ctx.waitUntil(notifyOwner(env, id, entry, at, origin))
  else console.error('Ghi lịch sử xoá đơn không trả về id')
  return json({ ok: true })
}

// Trả null nếu đường dẫn không thuộc nhóm đơn hàng.
// actor: email admin đang đăng nhập (ghi vào lịch sử thay đổi); ctx: để gửi mail cho chủ ở nền.
export async function handleOrders(
  req: Request,
  env: Env,
  url: URL,
  actor: string,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { pathname } = url
  if (pathname === '/api/orders' && req.method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
    const phone = q ? normalizeVnPhone(q) : null
    if (url.searchParams.get('active') === '1') {
      const r = await listActiveOrders(env.DB, { q, phone })
      return json({ ok: true, ...r })
    }
    const status = url.searchParams.get('status') ?? ''
    const page = Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1)
    if (status && status !== 'active' && !STATUSES.includes(status as OrderStatus)) {
      return json({ ok: false, error: 'Trạng thái không hợp lệ' }, 400)
    }
    const r = await listOrders(env.DB, { status, q, phone, page })
    return json({ ok: true, ...r, page, pageSize: PAGE_SIZE })
  }
  const m = /^\/api\/orders\/([^/]+)(\/(?:status|quote|payment|schedule|calibration))?$/.exec(pathname)
  if (!m) return null
  const code = decodeURIComponent(m[1])
  if (m[2] === '/status') return req.method === 'POST' ? handleStatus(req, env, code, actor, url.origin, ctx) : null
  if (m[2] === '/quote') return req.method === 'PATCH' ? handleQuote(req, env, code, actor, url.origin, ctx) : null
  if (m[2] === '/payment') return req.method === 'PATCH' ? handlePayment(req, env, code, actor, url.origin, ctx) : null
  if (m[2] === '/schedule') return req.method === 'PATCH' ? handleSchedule(req, env, code, actor, url.origin, ctx) : null
  if (m[2] === '/calibration') return req.method === 'PATCH' ? handleOrderCalibration(req, env, code, actor, url.origin, ctx) : null
  if (req.method === 'GET') {
    const order = await getOrder(env.DB, code)
    if (!order) return json({ ok: false }, 404)
    await ensureOrderChildren(env.DB, code)
    const [events, files, items] = await Promise.all([
      listEvents(env.DB, code), listOrderFiles(env.DB, code), listOrderItems(env.DB, code),
    ])
    return json({ ok: true, order, events, files, items })
  }
  if (req.method === 'DELETE') {
    const b = await readJson<{ confirm?: unknown }>(req)
    if (!b || b.confirm !== code) return json({ ok: false, error: 'Nhập đúng mã đơn để xác nhận xoá' }, 400)
    const order = await getOrder(env.DB, code)
    if (!order) return json({ ok: false }, 404)
    return handleDelete(env, order, actor, url.origin, ctx)
  }
  return null
}
