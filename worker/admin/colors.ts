import type { Env } from '../shared/env.ts'
import { json, readJson } from '../shared/http.ts'
import { getAdminColor, insertColor, listAllColors, swapColorSort, updateColor, type AdminColor } from '../shared/orderRepo.ts'
import { recordAudit } from './audit.ts'

const HEX_RE = /^#[0-9a-f]{6}$/i
const validName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 30
const validId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0

// Phần màu ghi vào lịch sử (trước/sau).
const snap = (c: AdminColor) => ({ name: c.name, hex: c.hex, active: c.active, sort: c.sort })

// Trả null nếu đường dẫn không thuộc nhóm màu. Không có route xoá màu.
// actor: email admin đang đăng nhập (ghi vào lịch sử thay đổi); ctx: để gửi mail cho chủ ở nền.
export async function handleColors(
  req: Request,
  env: Env,
  url: URL,
  actor: string,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { pathname, origin } = url
  if (pathname === '/api/colors') {
    if (req.method === 'GET') return json({ ok: true, colors: await listAllColors(env.DB) })
    if (req.method === 'POST') {
      const b = await readJson<{ name?: unknown; hex?: unknown }>(req)
      if (!b || !validName(b.name) || typeof b.hex !== 'string' || !HEX_RE.test(b.hex)) {
        return json({ ok: false, error: 'Tên 1-30 ký tự và mã màu dạng #rrggbb' }, 400)
      }
      const color = await insertColor(env.DB, b.name.trim(), b.hex)
      await recordAudit(
        env,
        { actor, action: 'color.create', target: String(color.id), detail: { name: color.name, hex: color.hex } },
        origin,
        ctx,
      )
      return json({ ok: true, color })
    }
    return null
  }
  // Đổi chỗ hai màu: một batch, một dòng lịch sử, một mail.
  if (pathname === '/api/colors/swap' && req.method === 'POST') {
    const b = await readJson<{ a?: unknown; b?: unknown }>(req)
    if (!b || !validId(b.a) || !validId(b.b) || b.a === b.b) return json({ ok: false }, 400)
    const r = await swapColorSort(env.DB, b.a, b.b)
    if (!r) return json({ ok: false }, 404)
    const side = (c: AdminColor, other: AdminColor) => ({ id: c.id, name: c.name, sortBefore: other.sort, sortAfter: c.sort })
    await recordAudit(
      env,
      { actor, action: 'color.reorder', target: `${r.a.id},${r.b.id}`, detail: { a: side(r.a, r.b), b: side(r.b, r.a) } },
      origin,
      ctx,
    )
    return json({ ok: true, a: r.a, b: r.b })
  }
  const m = /^\/api\/colors\/(\d+)$/.exec(pathname)
  if (m && req.method === 'PATCH') {
    const b = await readJson<{ name?: unknown; hex?: unknown; active?: unknown; sort?: unknown }>(req)
    if (!b || typeof b !== 'object') return json({ ok: false }, 400)
    const patch: { name?: string; hex?: string; active?: number; sort?: number } = {}
    if (b.name !== undefined) {
      if (!validName(b.name)) return json({ ok: false, error: 'Tên 1-30 ký tự' }, 400)
      patch.name = b.name.trim()
    }
    if (b.hex !== undefined) {
      if (typeof b.hex !== 'string' || !HEX_RE.test(b.hex)) return json({ ok: false, error: 'Mã màu dạng #rrggbb' }, 400)
      patch.hex = b.hex
    }
    if (b.active !== undefined) {
      if (b.active !== 0 && b.active !== 1 && typeof b.active !== 'boolean') return json({ ok: false }, 400)
      patch.active = b.active ? 1 : 0
    }
    if (b.sort !== undefined) {
      if (typeof b.sort !== 'number' || !Number.isInteger(b.sort)) return json({ ok: false }, 400)
      patch.sort = b.sort
    }
    const id = Number(m[1])
    const before = await getAdminColor(env.DB, id)
    if (!before) return json({ ok: false }, 404)
    const color = await updateColor(env.DB, id, patch)
    if (!color) return json({ ok: false }, 404)
    const detail = { before: snap(before), after: snap(color) }
    // PATCH không đổi gì thì không ghi lịch sử.
    if (JSON.stringify(detail.before) !== JSON.stringify(detail.after)) {
      await recordAudit(env, { actor, action: 'color.update', target: String(id), detail }, origin, ctx)
    }
    return json({ ok: true, color })
  }
  return null
}
