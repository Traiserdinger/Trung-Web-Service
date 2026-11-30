import { contactConfig } from '../../src/config/contactConfig.ts'
import { STATUS_LABEL, STATUSES, type OrderStatus } from '../../src/shared/orderStatus.ts'
import { normalizeVnPhone } from '../../src/utils/orderPayload.ts'
import { callAppsScript } from '../shared/appsScript.ts'
import type { Env } from '../shared/env.ts'
import { json, readJson } from '../shared/http.ts'
import {
  changeStatus, deleteOrder, ensureOrderChildren, getOrder, listEvents, listOrderFiles, listOrderItems, listOrders, PAGE_SIZE, setEventEmailSent, type OrderRow,
} from '../shared/orderRepo.ts'
import { vnTime } from '../shared/vnTime.ts'
import type { AuditEntry } from '../../src/shared/audit.ts'
import { auditInsert, notifyOwner, recordAudit } from './audit.ts'

const NOTE_MAX = 500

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
  const body = await readJson<{ status?: unknown; note?: unknown }>(req)
  if (!body || !STATUSES.includes(body.status as OrderStatus)) return json({ ok: false, error: 'Trạng thái không hợp lệ' }, 400)
  const status = body.status as OrderStatus
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, NOTE_MAX) : null
  const order = await getOrder(env.DB, code)
  if (!order) return json({ ok: false }, 404)

  // Ghi DB trước, gọi Apps Script sau: mail lỗi không làm mất thay đổi.
  const event = await changeStatus(env.DB, code, status, note, new Date().toISOString())
  let customerEmailed = false
  if (order.customerEmail) {
    try {
      customerEmailed = await callAppsScript(env, 'notifyStatus', statusEmail(order, status, note, event.createdAt, env.PUBLIC_SITE_URL))
    } catch {
      customerEmailed = false
    }
    await setEventEmailSent(env.DB, event.id, customerEmailed)
    event.emailSent = customerEmailed ? 1 : 0
  }
  // Ghi lịch sử sau mail cho khách (để biết customerEmailed); mail cho chủ gửi nền, không ảnh hưởng phản hồi.
  await recordAudit(
    env,
    { actor, action: 'order.status', target: code, detail: { from: order.status, to: status, note, customerEmailed } },
    origin,
    ctx,
  )
  return json({ ok: true, event })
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
      status: order.status, total: estimateTotal(order.estimate), createdAt: order.createdAt,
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
    const status = url.searchParams.get('status') ?? ''
    const page = Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1)
    if (status && !STATUSES.includes(status as OrderStatus)) return json({ ok: false, error: 'Trạng thái không hợp lệ' }, 400)
    const r = await listOrders(env.DB, { status, q, phone: q ? normalizeVnPhone(q) : null, page })
    return json({ ok: true, ...r, page, pageSize: PAGE_SIZE })
  }
  const m = /^\/api\/orders\/([^/]+)(\/status)?$/.exec(pathname)
  if (!m) return null
  const code = decodeURIComponent(m[1])
  if (m[2]) return req.method === 'POST' ? handleStatus(req, env, code, actor, url.origin, ctx) : null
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
