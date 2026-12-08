import type { Env } from '../shared/env.ts'
import { json, readJson } from '../shared/http.ts'
import { getAdminColor } from '../shared/orderRepo.ts'
import { deleteSpool, getSpool, insertSpool, listSpools, sumSpoolsInMonth, type SpoolRow } from '../shared/spoolRepo.ts'
import { recordAudit } from './audit.ts'

const HEX_RE = /^#[0-9a-f]{6}$/i
const VN_OFFSET_MS = 7 * 3_600_000
const WEIGHT_MAX = 50_000
const PRICE_MAX = 100_000_000
const NOTE_MAX = 200

function currentVnDate(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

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

const snap = (s: SpoolRow) => ({
  id: s.id,
  purchasedAt: s.purchasedAt,
  colorId: s.colorId,
  colorName: s.colorName,
  colorHex: s.colorHex,
  material: s.material,
  weightGrams: s.weightGrams,
  priceVnd: s.priceVnd,
  note: s.note,
  createdAt: s.createdAt,
})

// Quản lý sổ nhập cuộn nhựa: GET / POST /api/spools, DELETE /api/spools/:id.
export async function handleSpools(
  req: Request,
  env: Env,
  url: URL,
  actor: string,
  ctx: ExecutionContext,
  now = new Date(),
): Promise<Response | null> {
  const { pathname, origin } = url

  if (pathname === '/api/spools') {
    if (req.method === 'GET') {
      const month = currentVnDate(now).slice(0, 7)
      const [spools, monthTotalVnd] = await Promise.all([listSpools(env.DB), sumSpoolsInMonth(env.DB, month)])
      return json({ ok: true, spools, monthTotalVnd })
    }

    if (req.method === 'POST') {
      const b = await readJson<{
        colorId?: unknown
        colorName?: unknown
        colorHex?: unknown
        material?: unknown
        weightGrams?: unknown
        priceVnd?: unknown
        purchasedAt?: unknown
        note?: unknown
      }>(req)
      if (!b || typeof b !== 'object' || Array.isArray(b)) {
        return json({ ok: false, error: 'Dữ liệu nhập cuộn nhựa không hợp lệ' }, 400)
      }

      let colorId: number | null = null
      if (b.colorId !== undefined && b.colorId !== null) {
        if (typeof b.colorId !== 'number' || !Number.isInteger(b.colorId) || b.colorId <= 0) {
          return json({ ok: false, error: 'Mã màu không hợp lệ' }, 400)
        }
        colorId = b.colorId
      }

      let colorName = typeof b.colorName === 'string' ? b.colorName.trim() : ''
      let colorHex: string | null = null
      if (b.colorHex !== undefined && b.colorHex !== null && b.colorHex !== '') {
        if (typeof b.colorHex !== 'string' || !HEX_RE.test(b.colorHex)) {
          return json({ ok: false, error: 'Mã màu hex phải có dạng #rrggbb' }, 400)
        }
        colorHex = b.colorHex
      }

      if (colorId !== null) {
        const found = await getAdminColor(env.DB, colorId)
        if (found) {
          if (!colorName) colorName = found.name
          if (!colorHex) colorHex = found.hex
        }
      }

      if (colorName.length < 1 || colorName.length > 60) {
        return json({ ok: false, error: 'Tên màu phải từ 1 đến 60 ký tự' }, 400)
      }

      let material = 'PLA'
      if (b.material !== undefined && b.material !== null) {
        if (typeof b.material !== 'string' || b.material.trim().length < 1 || b.material.trim().length > 30) {
          return json({ ok: false, error: 'Loại nhựa phải từ 1 đến 30 ký tự' }, 400)
        }
        material = b.material.trim()
      }

      let weightGrams = 1000
      if (b.weightGrams !== undefined && b.weightGrams !== null) {
        if (typeof b.weightGrams !== 'number' || !Number.isFinite(b.weightGrams) || b.weightGrams <= 0 || b.weightGrams > WEIGHT_MAX) {
          return json({ ok: false, error: 'Khối lượng phải lớn hơn 0 và không quá 50.000g' }, 400)
        }
        weightGrams = b.weightGrams
      }

      if (typeof b.priceVnd !== 'number' || !Number.isInteger(b.priceVnd) || b.priceVnd <= 0 || b.priceVnd > PRICE_MAX) {
        return json({ ok: false, error: 'Giá mua phải là số nguyên lớn hơn 0 và không quá 100.000.000đ' }, 400)
      }

      let purchasedAt = currentVnDate(now)
      if (b.purchasedAt !== undefined && b.purchasedAt !== null && b.purchasedAt !== '') {
        if (!isValidDateYmd(b.purchasedAt)) {
          return json({ ok: false, error: 'Ngày nhập không hợp lệ (YYYY-MM-DD)' }, 400)
        }
        purchasedAt = b.purchasedAt
      }

      let note: string | null = null
      if (b.note !== undefined && b.note !== null) {
        if (typeof b.note !== 'string') {
          return json({ ok: false, error: 'Ghi chú không hợp lệ' }, 400)
        }
        const trimmed = b.note.trim()
        if (trimmed.length > NOTE_MAX) {
          return json({ ok: false, error: `Ghi chú không quá ${NOTE_MAX} ký tự` }, 400)
        }
        note = trimmed || null
      }

      const spool = await insertSpool(env.DB, {
        purchasedAt,
        colorId,
        colorName,
        colorHex,
        material,
        weightGrams,
        priceVnd: b.priceVnd,
        note,
        createdAt: now.toISOString(),
      })

      await recordAudit(
        env,
        { actor, action: 'spool.create', target: String(spool.id), detail: snap(spool) },
        origin,
        ctx,
        now,
      )
      return json({ ok: true, spool }, 201)
    }

    return null
  }

  const m = /^\/api\/spools\/([^/]+)$/.exec(pathname)
  if (m && req.method === 'DELETE') {
    if (!/^\d+$/.test(m[1])) return json({ ok: false, error: 'Mã cuộn nhựa không hợp lệ' }, 400)
    const id = Number(m[1])
    if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: 'Mã cuộn nhựa không hợp lệ' }, 400)
    const existing = await getSpool(env.DB, id)
    if (!existing) return json({ ok: false }, 404)
    await deleteSpool(env.DB, id)
    await recordAudit(
      env,
      { actor, action: 'spool.delete', target: String(id), detail: snap(existing) },
      origin,
      ctx,
      now,
    )
    return json({ ok: true })
  }

  return null
}
