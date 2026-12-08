// Ghi lịch sử thay đổi của admin và báo cho chủ khi admin phụ làm.
// Mọi lỗi ở đây bị nuốt: phản hồi cho admin không bao giờ đổi vì lịch sử hay mail.
import { describeAudit, type AuditEntry } from '../../src/shared/audit.ts'
import { callAppsScript } from '../shared/appsScript.ts'
import type { Env } from '../shared/env.ts'
import { json } from '../shared/http.ts'
import { vnTime } from '../shared/vnTime.ts'
import { ownerEmail } from './auth.ts'

// Câu lệnh ghi một dòng lịch sử (notified NULL); dùng riêng hoặc trong một db.batch.
export function auditInsert(db: D1Database, e: AuditEntry, at: string): D1PreparedStatement {
  return db
    .prepare('INSERT INTO admin_audit (at, actor, action, target, detail, notified) VALUES (?, ?, ?, ?, ?, NULL) RETURNING id')
    .bind(at, e.actor, e.action, e.target, JSON.stringify(e.detail))
}

// Mỗi khoá của detail một dòng; giá trị lồng nhau (trước/sau) in dạng JSON.
const detailLines = (detail: Record<string, unknown>): string[] =>
  Object.entries(detail).map(([k, v]) => `${k}: ${v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)}`)

function ownerMail(to: string, e: AuditEntry, at: string, origin: string) {
  const summary = describeAudit(e)
  const lines = [
    `Thời điểm: ${vnTime(at)}`,
    `Người làm: ${e.actor}`,
    `Thao tác: ${summary}`,
    '',
    'Chi tiết:',
    ...detailLines(e.detail),
  ]
  // Chỉ thao tác trên đơn còn tồn tại mới có link.
  if (
    e.action === 'order.status' ||
    e.action === 'order.quote' ||
    e.action === 'order.payment' ||
    e.action === 'order.schedule' ||
    e.action === 'order.calibration'
  ) {
    lines.push('', `Xem đơn: ${origin}/#/orders/${encodeURIComponent(e.target)}`)
  }
  return { to, subject: `[In 3D Trung] ${e.actor} đã ${summary}`, text: lines.join('\n') }
}

// Gửi mail cho chủ (nếu người làm không phải chủ) rồi ghi notified 1/0. Không bao giờ ném lỗi.
export async function notifyOwner(env: Env, id: number, e: AuditEntry, at: string, origin: string): Promise<void> {
  const owner = ownerEmail(env)
  if (e.actor === owner) return
  let sent = false
  try {
    sent = await callAppsScript(env, 'notifyStatus', ownerMail(owner, e, at, origin))
  } catch {
    sent = false
  }
  try {
    await env.DB.prepare('UPDATE admin_audit SET notified = ? WHERE id = ?').bind(sent ? 1 : 0, id).run()
  } catch {
    console.error('Không cập nhật được trạng thái gửi mail của lịch sử')
  }
}

// Ghi lịch sử (chờ xong, để dòng có trước khi trả lời) rồi báo chủ ở nền qua ctx.waitUntil,
// để thời gian phản hồi không phụ thuộc việc gửi mail. Không bao giờ ném lỗi.
export async function recordAudit(
  env: Env,
  e: AuditEntry,
  origin: string,
  ctx: ExecutionContext,
  now = new Date(),
): Promise<void> {
  const at = now.toISOString()
  let id: number | undefined
  try {
    id = (await auditInsert(env.DB, e, at).first<{ id: number }>())?.id
  } catch {
    console.error('Không ghi được lịch sử thay đổi')
    return
  }
  if (typeof id !== 'number') {
    console.error('Ghi lịch sử không trả về id')
    return
  }
  ctx.waitUntil(notifyOwner(env, id, e, at, origin))
}

const AUDIT_PAGE_SIZE = 50

interface AuditRow {
  id: number
  at: string
  actor: string
  action: string
  target: string
  detail: string
  notified: number | null
}

const parseDetail = (s: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(s)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

// GET /api/audit?page=N — chỉ chủ. Admin phụ nhận 404 giống hệt route không tồn tại;
// phương thức khác GET trả null để rơi xuống 404 cuối của index.ts.
export async function handleAudit(req: Request, env: Env, url: URL, actor: string): Promise<Response | null> {
  if (url.pathname !== '/api/audit' || req.method !== 'GET') return null
  if (actor !== ownerEmail(env)) return json({ ok: false }, 404)
  const parsed = Math.floor(Number(url.searchParams.get('page')))
  const page = Number.isSafeInteger(parsed) && parsed >= 1 && Number.isSafeInteger((parsed - 1) * AUDIT_PAGE_SIZE) ? parsed : 1
  const [rows, count] = await Promise.all([
    env.DB.prepare(
      'SELECT id, at, actor, action, target, detail, notified FROM admin_audit ORDER BY id DESC LIMIT ? OFFSET ?',
    )
      .bind(AUDIT_PAGE_SIZE, (page - 1) * AUDIT_PAGE_SIZE)
      .all<AuditRow>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM admin_audit').first<{ n: number }>(),
  ])
  const entries = rows.results.map((r) => ({ ...r, detail: parseDetail(r.detail) }))
  return json({ ok: true, entries, page, pageSize: AUDIT_PAGE_SIZE, total: count?.n ?? 0 })
}
