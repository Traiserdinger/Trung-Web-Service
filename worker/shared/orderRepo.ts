// Truy cập D1 cho đơn hàng, sự kiện trạng thái và màu in.

export interface OrderRow {
  code: string
  createdAt: string
  orderType: string
  consultReasons: string | null
  customerName: string
  customerPhone: string
  customerEmail: string | null
  customerNote: string | null
  settings: string | null
  dims: string | null
  surfaceArea: number | null
  volume: number | null
  scale: number | null
  estimate: string | null
  colorId: number | null
  colorName: string | null
  colorHex: string | null
  fileName: string | null
  fileSize: number | null
  fileDelivery: string | null
  fileStatus: string | null
  driveUrl: string | null
  fingerprint: string | null
  status: string
  statusUpdatedAt: string
  deliveryMethod: 'pickup' | 'staff' | 'spx'
  pickupStore: string | null
  deliveryAddress: string | null
  finalTotal?: number | null
  finalGrams?: number | null
  finalHours?: number | null
  finalMaterialColor?: string | null
  dueDate?: string | null
  printStartedAt?: string | null
  paidAt?: string | null
}

export interface StatusSnapshot {
  status: string
  printStartedAt: string | null
  paidAt: string | null
  finalHours: number | null
}

export interface FinalQuote {
  total: number
  grams: number
  hours: number
  materialColor: string
}

export interface ColorRow {
  id: number
  name: string
  hex: string
  active: number
}

export interface OrderEvent {
  id: number
  orderCode: string
  status: string
  note: string | null
  createdAt: string
  emailSent: number | null
}

export async function getColor(db: D1Database, id: number): Promise<ColorRow | null> {
  return db.prepare('SELECT id, name, hex, active FROM colors WHERE id = ?').bind(id).first<ColorRow>()
}

export async function listActiveColors(db: D1Database): Promise<{ id: number; name: string; hex: string }[]> {
  const { results } = await db
    .prepare('SELECT id, name, hex FROM colors WHERE active = 1 ORDER BY sort, id')
    .all<{ id: number; name: string; hex: string }>()
  return results
}

const ORDER_COLS = `code, created_at AS createdAt, order_type AS orderType, consult_reasons AS consultReasons,
  customer_name AS customerName, customer_phone AS customerPhone, customer_email AS customerEmail,
  customer_note AS customerNote, settings, dims, surface_area AS surfaceArea, volume, scale, estimate,
  color_id AS colorId, color_name AS colorName, color_hex AS colorHex, file_name AS fileName,
  file_size AS fileSize, file_delivery AS fileDelivery, file_status AS fileStatus, drive_url AS driveUrl,
  fingerprint, status, status_updated_at AS statusUpdatedAt, delivery_method AS deliveryMethod,
  pickup_store AS pickupStore, delivery_address AS deliveryAddress,
  final_total AS finalTotal, final_grams AS finalGrams, final_hours AS finalHours,
  final_material_color AS finalMaterialColor, due_date AS dueDate,
  print_started_at AS printStartedAt, paid_at AS paidAt`

export async function getOrder(db: D1Database, code: string): Promise<OrderRow | null> {
  return db.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE code = ?`).bind(code).first<OrderRow>()
}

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

// Trạng thái tổng hợp của đơn, chỉ tính file nguồn (file bàn in bỏ qua).
export function aggregateFileStatus(
  files: Pick<OrderFileRow, 'role' | 'fileStatus' | 'fileDelivery'>[],
): 'pending' | 'saved' | 'zalo' {
  const sources = files.filter((f) => f.role === 'source')
  if (sources.some((f) => f.fileDelivery === 'zalo')) return 'zalo'
  if (sources.some((f) => f.fileStatus !== 'saved')) return 'pending'
  return 'saved'
}

export async function insertOrder(
  db: D1Database,
  o: OrderRow,
  files: OrderFileRow[] = [],
  items: OrderItemRow[] = [],
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO orders (code, created_at, order_type, consult_reasons, customer_name, customer_phone,
          customer_email, customer_note, settings, dims, surface_area, volume, scale, estimate, color_id,
          color_name, color_hex, file_name, file_size, file_delivery, file_status, drive_url, fingerprint,
          status, status_updated_at, delivery_method, pickup_store, delivery_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        o.code, o.createdAt, o.orderType, o.consultReasons, o.customerName, o.customerPhone,
        o.customerEmail, o.customerNote, o.settings, o.dims, o.surfaceArea, o.volume, o.scale, o.estimate,
        o.colorId, o.colorName, o.colorHex, o.fileName, o.fileSize, o.fileDelivery, o.fileStatus,
        o.driveUrl, o.fingerprint, o.status, o.statusUpdatedAt, o.deliveryMethod, o.pickupStore, o.deliveryAddress,
      ),
    ...files.map((f) =>
      db
        .prepare(
          `INSERT INTO order_files (order_code, file_no, role, file_name, file_size, file_type, file_delivery,
            file_status, drive_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(o.code, f.fileNo, f.role, f.fileName, f.fileSize, f.fileType, f.fileDelivery, f.fileStatus, f.driveUrl),
    ),
    ...items.map((i) =>
      db
        .prepare(
          `INSERT INTO order_items (order_code, item_no, file_no, name, dims, volume, surface_area, scale, orient,
            infill_percent, wall_loops, support, quantity, placements, footprint)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          o.code, i.itemNo, i.fileNo, i.name, i.dims, i.volume, i.surfaceArea, i.scale, i.orient,
          i.infillPercent, i.wallLoops, i.support, i.quantity, i.placements, i.footprint,
        ),
    ),
    db
      .prepare(
        'INSERT INTO order_events (order_code, status, note, created_at, email_sent) VALUES (?, ?, NULL, ?, NULL)',
      )
      .bind(o.code, o.status, o.statusUpdatedAt),
  ])
}

export async function listOrderFiles(db: D1Database, code: string): Promise<OrderFileRow[]> {
  const { results } = await db
    .prepare(
      `SELECT order_code AS orderCode, file_no AS fileNo, role, file_name AS fileName, file_size AS fileSize,
        file_type AS fileType, file_delivery AS fileDelivery, file_status AS fileStatus, drive_url AS driveUrl
       FROM order_files WHERE order_code = ? ORDER BY file_no`,
    )
    .bind(code)
    .all<OrderFileRow>()
  return results
}

export async function listOrderItems(db: D1Database, code: string): Promise<OrderItemRow[]> {
  const { results } = await db
    .prepare(
      `SELECT order_code AS orderCode, item_no AS itemNo, file_no AS fileNo, name, dims, volume,
        surface_area AS surfaceArea, scale, orient, infill_percent AS infillPercent, wall_loops AS wallLoops,
        support, quantity, placements, footprint
       FROM order_items WHERE order_code = ? ORDER BY item_no`,
    )
    .bind(code)
    .all<OrderItemRow>()
  return results
}

// Đơn do Worker bản cũ ghi lúc chuyển đổi giữa hai bản phát hành chưa có dòng file/món (migration chạy
// trước khi Worker mới thay thế). Bổ sung theo từng đơn, cùng phép chuyển như migration 0003/0004:
// 1 file nguồn + 1 món. Đơn đã có dòng thì bỏ qua nên gọi lại bao nhiêu lần cũng an toàn.
export async function ensureOrderChildren(db: D1Database, code: string): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO order_files
          (order_code, file_no, role, file_name, file_size, file_type, file_delivery, file_status, drive_url)
         SELECT code, 1, 'source', COALESCE(file_name, 'model.stl'), COALESCE(file_size, 0), 'stl',
          COALESCE(file_delivery, 'upload'), COALESCE(file_status, 'pending'), drive_url
         FROM orders
         WHERE code = ? AND NOT EXISTS (SELECT 1 FROM order_files f WHERE f.order_code = orders.code)`,
      )
      .bind(code),
    db
      .prepare(
        `INSERT INTO order_items
          (order_code, item_no, file_no, name, dims, volume, surface_area, scale, orient,
           infill_percent, wall_loops, support, quantity, placements, footprint)
         SELECT code, 1, 1, COALESCE(file_name, 'model.stl'), COALESCE(dims, 'null'), COALESCE(volume, 0),
          COALESCE(surface_area, 0), COALESCE(scale, 1), NULL,
          COALESCE(CASE WHEN json_valid(settings) THEN json_extract(settings, '$.infillPercent') END, 20),
          COALESCE(CASE WHEN json_valid(settings) THEN json_extract(settings, '$.wallLoops') END, 2),
          COALESCE(CASE WHEN json_valid(settings) THEN json_extract(settings, '$.support') END, 0),
          COALESCE(CASE WHEN json_valid(settings) THEN json_extract(settings, '$.quantity') END, 1),
          NULL, NULL
         FROM orders
         WHERE code = ? AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_code = orders.code)`,
      )
      .bind(code),
  ])
}

// Đánh dấu một file đã lưu Drive, đặt URL thư mục và tính lại trạng thái tổng hợp của đơn.
// Cả hai câu lệnh chạy trong một batch và câu thứ hai tính trạng thái từ order_files ngay trong SQL,
// nên hai lần gọi gần như cùng lúc không thể để orders.file_status cũ (định nghĩa mẫu: aggregateFileStatus).
// true nếu có file đang chờ được cập nhật.
export async function setFileSaved(
  db: D1Database,
  code: string,
  fileNo: number,
  fileUrl: string,
  folderUrl: string,
): Promise<boolean> {
  const [r] = await db.batch([
    db
      .prepare(
        "UPDATE order_files SET file_status = 'saved', drive_url = ? WHERE order_code = ? AND file_no = ? AND file_status = 'pending'",
      )
      .bind(fileUrl, code, fileNo),
    db
      .prepare(
        `UPDATE orders SET drive_url = ?3, file_status = CASE
           WHEN EXISTS (SELECT 1 FROM order_files WHERE order_code = ?1 AND role = 'source' AND file_delivery = 'zalo') THEN 'zalo'
           WHEN EXISTS (SELECT 1 FROM order_files WHERE order_code = ?1 AND role = 'source' AND file_status != 'saved') THEN 'pending'
           ELSE 'saved' END
         WHERE code = ?1 AND EXISTS (SELECT 1 FROM order_files WHERE order_code = ?1 AND file_no = ?2 AND file_status = 'saved')`,
      )
      .bind(code, fileNo, folderUrl),
  ])
  return (r.meta.changes ?? 0) > 0
}

export async function listEvents(db: D1Database, code: string): Promise<OrderEvent[]> {
  const { results } = await db
    .prepare(
      `SELECT id, order_code AS orderCode, status, note, created_at AS createdAt, email_sent AS emailSent
       FROM order_events WHERE order_code = ? ORDER BY id`,
    )
    .bind(code)
    .all<OrderEvent>()
  return results
}

export interface OrderListItem {
  code: string
  createdAt: string
  orderType: string
  customerName: string
  customerPhone: string
  colorName: string | null
  colorHex: string | null
  fileStatus: string | null
  status: string
  statusUpdatedAt: string
  finalTotal: number | null
  estimateTotal: number | null
  finalHours: number | null
  dueDate: string | null
  printStartedAt: string | null
  paidAt: string | null
}

export const PAGE_SIZE = 30
export const ACTIVE_ORDERS_LIMIT = 200

const LIST_COLS = `code, created_at AS createdAt, order_type AS orderType, customer_name AS customerName,
  customer_phone AS customerPhone, color_name AS colorName, color_hex AS colorHex,
  file_status AS fileStatus, status, status_updated_at AS statusUpdatedAt,
  final_total AS finalTotal,
  CASE WHEN json_valid(estimate) AND json_type(estimate, '$.total') IN ('integer', 'real')
    THEN CAST(ROUND(json_extract(estimate, '$.total')) AS INTEGER) ELSE NULL END AS estimateTotal,
  final_hours AS finalHours, due_date AS dueDate,
  print_started_at AS printStartedAt, paid_at AS paidAt`

// Thoát ký tự đại diện của LIKE (dùng với ESCAPE '\').
const likeOf = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

function appendSearchFilter(q: string | undefined, phone: string | null | undefined, where: string[], args: unknown[]) {
  if (!q) return
  const like = likeOf(q)
  const terms = ['code', 'customer_phone', 'customer_name'].map((c) => `${c} LIKE ? ESCAPE '\\'`)
  args.push(like, like, like)
  if (phone) {
    terms.push('customer_phone = ?')
    args.push(phone)
  }
  where.push(`(${terms.join(' OR ')})`)
}

export async function listOrders(
  db: D1Database,
  f: { status?: string; q?: string; phone?: string | null; page: number },
): Promise<{ orders: OrderListItem[]; total: number }> {
  const where: string[] = []
  const args: unknown[] = []
  if (f.status === 'active') {
    where.push("status NOT IN ('done', 'cancelled')")
  } else if (f.status) {
    where.push('status = ?')
    args.push(f.status)
  }
  appendSearchFilter(f.q, f.phone, where, args)
  const sql = where.length ? ` WHERE ${where.join(' AND ')}` : ''
  const bindArgs = args
  const total = await db.prepare(`SELECT COUNT(*) AS n FROM orders${sql}`).bind(...bindArgs).first<{ n: number }>()
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLS}
       FROM orders${sql} ORDER BY created_at DESC, code DESC LIMIT ${PAGE_SIZE} OFFSET ${(f.page - 1) * PAGE_SIZE}`,
    )
    .bind(...bindArgs)
    .all<OrderListItem>()
  return { orders: results, total: total?.n ?? 0 }
}

// Danh sách đơn đang chạy (chưa hoàn tất / chưa huỷ) cho Kanban, tối đa ACTIVE_ORDERS_LIMIT đơn.
export async function listActiveOrders(
  db: D1Database,
  f: { q?: string; phone?: string | null } = {},
): Promise<{ orders: OrderListItem[]; truncated: boolean }> {
  const where: string[] = ["status NOT IN ('done', 'cancelled')"]
  const args: unknown[] = []
  appendSearchFilter(f.q, f.phone, where, args)
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLS}
       FROM orders WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC, code DESC LIMIT ${ACTIVE_ORDERS_LIMIT + 1}`,
    )
    .bind(...args)
    .all<OrderListItem>()
  if (results.length > ACTIVE_ORDERS_LIMIT) {
    return { orders: results.slice(0, ACTIVE_ORDERS_LIMIT), truncated: true }
  }
  return { orders: results, truncated: false }
}

// Đổi trạng thái và ghi event trong một batch; áp quy tắc print_started_at / paid_at
// (vế phải của SET đọc giá trị cũ của dòng) và lưu quote / final_hours nếu có.
export async function changeStatus(
  db: D1Database,
  code: string,
  status: string,
  note: string | null,
  at: string,
  quote?: FinalQuote,
  extra?: { hours?: number; markPaid?: boolean },
): Promise<{ event: OrderEvent; order: StatusSnapshot }> {
  const markPaid = extra?.markPaid && (status === 'shipping' || status === 'done') ? 1 : 0
  const hours = quote ? quote.hours : (extra?.hours ?? null)
  const quoteSql = quote ? ', final_total = ?6, final_grams = ?7, final_material_color = ?8' : ''
  const sql = `UPDATE orders
    SET status = ?1,
        status_updated_at = ?2,
        print_started_at = CASE
          WHEN ?1 = 'printing' AND status <> 'printing' THEN ?2
          WHEN ?1 IN ('printing', 'printed', 'shipping', 'done') THEN print_started_at
          ELSE NULL END,
        paid_at = CASE
          WHEN ?1 IN ('received', 'paid', 'cancelled') THEN NULL
          WHEN ?1 = 'confirmed' OR ?3 = 1 THEN COALESCE(paid_at, ?2)
          ELSE paid_at END,
        final_hours = COALESCE(?4, final_hours)${quoteSql}
    WHERE code = ?5
    RETURNING status, print_started_at AS printStartedAt, paid_at AS paidAt, final_hours AS finalHours`
  const args = quote
    ? [status, at, markPaid, hours, code, quote.total, quote.grams, quote.materialColor]
    : [status, at, markPaid, hours, code]
  const res = await db.batch([
    db.prepare(sql).bind(...args),
    db
      .prepare('INSERT INTO order_events (order_code, status, note, created_at, email_sent) VALUES (?, ?, ?, ?, NULL)')
      .bind(code, status, note, at),
  ])
  const snap = res[0].results?.[0] as StatusSnapshot | undefined
  const order: StatusSnapshot = snap ?? { status, printStartedAt: null, paidAt: null, finalHours: hours }
  const event: OrderEvent = {
    id: res[1].meta.last_row_id, orderCode: code, status, note, createdAt: at, emailSent: null,
  }
  return { event, order }
}

// Đánh dấu đã/chưa thu tiền độc lập với trạng thái; trả null nếu không có đơn.
export async function setOrderPaid(
  db: D1Database,
  code: string,
  paid: boolean,
  at: string,
): Promise<{ before: string | null; after: string | null } | null> {
  const cur = await db
    .prepare('SELECT paid_at AS paidAt FROM orders WHERE code = ?')
    .bind(code)
    .first<{ paidAt: string | null }>()
  if (!cur) return null
  const updated = await db
    .prepare(
      `UPDATE orders
       SET paid_at = CASE WHEN ?1 = 1 THEN COALESCE(paid_at, ?2) ELSE NULL END
       WHERE code = ?3
       RETURNING paid_at AS paidAt`,
    )
    .bind(paid ? 1 : 0, at, code)
    .first<{ paidAt: string | null }>()
  if (!updated) return null
  return { before: cur.paidAt, after: updated.paidAt }
}

// Cập nhật 4 cột thông số chốt thực tế của đơn.
export async function updateOrderQuote(db: D1Database, code: string, quote: FinalQuote): Promise<void> {
  await db
    .prepare(
      'UPDATE orders SET final_total = ?, final_grams = ?, final_hours = ?, final_material_color = ? WHERE code = ?',
    )
    .bind(quote.total, quote.grams, quote.hours, quote.materialColor, code)
    .run()
}

// Cập nhật ngày khách cần (due_date); trả null nếu không có đơn.
export async function updateOrderDueDate(
  db: D1Database,
  code: string,
  dueDate: string | null,
): Promise<{ before: string | null; after: string | null } | null> {
  const cur = await db
    .prepare('SELECT due_date AS dueDate FROM orders WHERE code = ?')
    .bind(code)
    .first<{ dueDate: string | null }>()
  if (!cur) return null
  const updated = await db
    .prepare('UPDATE orders SET due_date = ?1 WHERE code = ?2 RETURNING due_date AS dueDate')
    .bind(dueDate, code)
    .first<{ dueDate: string | null }>()
  if (!updated) return null
  return { before: cur.dueDate, after: updated.dueDate }
}

export interface CalendarOrderItem {
  code: string
  customerName: string
  colorName: string | null
  colorHex: string | null
  status: string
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

const CALENDAR_COLS = `code, customer_name AS customerName, color_name AS colorName, color_hex AS colorHex,
  status, final_hours AS finalHours, due_date AS dueDate,
  print_started_at AS printStartedAt, paid_at AS paidAt`

// Dữ liệu lịch in theo tháng (YYYY-MM) theo giờ VN (+7h, không DST).
export async function getCalendarMonth(db: D1Database, month: string): Promise<CalendarMonth> {
  const [printingRes, dueRes] = await Promise.all([
    db
      .prepare(
        `SELECT ${CALENDAR_COLS}, date(print_started_at, '+7 hours') AS vnDate
         FROM orders
         WHERE print_started_at IS NOT NULL
           AND status != 'cancelled'
           AND substr(date(print_started_at, '+7 hours'), 1, 7) = ?
         ORDER BY print_started_at ASC, code ASC`,
      )
      .bind(month)
      .all<CalendarOrderItem & { vnDate: string }>(),
    db
      .prepare(
        `SELECT ${CALENDAR_COLS}
         FROM orders
         WHERE due_date IS NOT NULL
           AND status != 'cancelled'
           AND substr(due_date, 1, 7) = ?
         ORDER BY due_date ASC, created_at ASC, code ASC`,
      )
      .bind(month)
      .all<CalendarOrderItem>(),
  ])

  const days: Record<string, CalendarDay> = {}
  const ensureDay = (ymd: string): CalendarDay => {
    let d = days[ymd]
    if (!d) {
      d = { printHours: 0, printing: [], due: [] }
      days[ymd] = d
    }
    return d
  }

  for (const row of printingRes.results) {
    const { vnDate, ...item } = row
    const d = ensureDay(vnDate)
    d.printing.push(item)
    d.printHours += item.finalHours ?? 0
  }
  for (const d of Object.values(days)) {
    d.printHours = Math.round(d.printHours * 100) / 100
  }
  for (const item of dueRes.results) {
    if (!item.dueDate) continue
    ensureDay(item.dueDate).due.push(item)
  }

  return { month, days }
}

export async function setEventEmailSent(db: D1Database, eventId: number, sent: boolean): Promise<void> {
  await db.prepare('UPDATE order_events SET email_sent = ? WHERE id = ?').bind(sent ? 1 : 0, eventId).run()
}

// Xoá đơn cùng các dòng con; `extra` (vd. ghi lịch sử) chạy sau các lệnh xoá trong cùng batch.
export async function deleteOrder(
  db: D1Database,
  code: string,
  extra: D1PreparedStatement[] = [],
): Promise<D1Result[]> {
  return db.batch([
    db.prepare('DELETE FROM order_events WHERE order_code = ?').bind(code),
    db.prepare('DELETE FROM order_files WHERE order_code = ?').bind(code),
    db.prepare('DELETE FROM order_items WHERE order_code = ?').bind(code),
    db.prepare('DELETE FROM orders WHERE code = ?').bind(code),
    ...extra,
  ])
}

export interface AdminColor {
  id: number
  name: string
  hex: string
  sort: number
  active: number
}

export async function listAllColors(db: D1Database): Promise<AdminColor[]> {
  const { results } = await db
    .prepare('SELECT id, name, hex, sort, active FROM colors ORDER BY sort, id')
    .all<AdminColor>()
  return results
}

export async function insertColor(db: D1Database, name: string, hex: string): Promise<AdminColor> {
  const max = await db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM colors').first<{ m: number }>()
  const sort = (max?.m ?? 0) + 1
  const r = await db
    .prepare('INSERT INTO colors (name, hex, sort, active) VALUES (?, ?, ?, 1)')
    .bind(name, hex, sort)
    .run()
  return { id: r.meta.last_row_id, name, hex, sort, active: 1 }
}

// Chỉ cập nhật bảng colors: đơn cũ giữ nguyên ảnh chụp color_name/color_hex.
export async function updateColor(
  db: D1Database,
  id: number,
  p: { name?: string; hex?: string; active?: number; sort?: number },
): Promise<AdminColor | null> {
  const sets: string[] = []
  const args: unknown[] = []
  for (const k of ['name', 'hex', 'active', 'sort'] as const) {
    if (p[k] !== undefined) {
      sets.push(`${k} = ?`)
      args.push(p[k])
    }
  }
  if (sets.length) await db.prepare(`UPDATE colors SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run()
  return db.prepare('SELECT id, name, hex, sort, active FROM colors WHERE id = ?').bind(id).first<AdminColor>()
}

export async function getAdminColor(db: D1Database, id: number): Promise<AdminColor | null> {
  return db.prepare('SELECT id, name, hex, sort, active FROM colors WHERE id = ?').bind(id).first<AdminColor>()
}

// Đổi `sort` của hai màu: đọc hai màu rồi ghi cả hai trong một db.batch (nguyên tử).
// Trả hai màu sau khi đổi; null nếu thiếu một trong hai màu (khi đó không đổi gì).
export async function swapColorSort(
  db: D1Database,
  a: number,
  b: number,
): Promise<{ a: AdminColor; b: AdminColor } | null> {
  const [ca, cb] = await Promise.all([getAdminColor(db, a), getAdminColor(db, b)])
  if (!ca || !cb) return null
  const set = (sort: number, id: number) => db.prepare('UPDATE colors SET sort = ? WHERE id = ?').bind(sort, id)
  await db.batch([set(cb.sort, a), set(ca.sort, b)])
  return { a: { ...ca, sort: cb.sort }, b: { ...cb, sort: ca.sort } }
}

export interface OrderStats {
  byStatus: Record<string, number>
  last7Days: number
  estimate30Days: number
  pendingFiles: number
  attention: OrderListItem[]
  unpaidDone: OrderListItem[]
}

const ATTENTION_MAX = 8
const DAY = 86_400_000

// Số liệu trang Tổng quan. Đơn huỷ không tính vào tạm tính và việc cần làm.
export async function getStats(db: D1Database, now: Date, statuses: readonly string[]): Promise<OrderStats> {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString()
  const [grouped, recent, sum, pending, pendList, staleList, unpaidDoneList] = await Promise.all([
    db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all<{ status: string; n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM orders WHERE created_at >= ?').bind(before(7 * DAY)).first<{ n: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(
           CASE
             WHEN final_total IS NOT NULL THEN final_total
             WHEN json_valid(estimate) AND json_type(estimate, '$.total') IN ('integer', 'real')
               THEN json_extract(estimate, '$.total')
             ELSE 0
           END
         ), 0) AS n FROM orders
         WHERE status != 'cancelled' AND created_at >= ?`,
      )
      .bind(before(30 * DAY))
      .first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE file_status = 'pending' AND status != 'cancelled'")
      .first<{ n: number }>(),
    db
      .prepare(
        `SELECT ${LIST_COLS} FROM orders WHERE file_status = 'pending' AND status != 'cancelled'
         ORDER BY created_at DESC, code DESC LIMIT ${ATTENTION_MAX}`,
      )
      .all<OrderListItem>(),
    db
      .prepare(
        `SELECT ${LIST_COLS} FROM orders
         WHERE status = 'received' AND created_at < ? AND (file_status IS NULL OR file_status != 'pending')
         ORDER BY created_at DESC, code DESC LIMIT ${ATTENTION_MAX}`,
      )
      .bind(before(DAY))
      .all<OrderListItem>(),
    db
      .prepare(
        `SELECT ${LIST_COLS} FROM orders WHERE status = 'done' AND paid_at IS NULL
         ORDER BY status_updated_at DESC, code DESC LIMIT ${ATTENTION_MAX}`,
      )
      .all<OrderListItem>(),
  ])
  const byStatus = Object.fromEntries(statuses.map((s) => [s, 0]))
  for (const r of grouped.results) if (r.status in byStatus) byStatus[r.status] = r.n
  return {
    byStatus,
    last7Days: recent?.n ?? 0,
    estimate30Days: Math.round(sum?.n ?? 0),
    pendingFiles: pending?.n ?? 0,
    attention: [...pendList.results, ...staleList.results].slice(0, ATTENTION_MAX),
    unpaidDone: unpaidDoneList.results,
  }
}
