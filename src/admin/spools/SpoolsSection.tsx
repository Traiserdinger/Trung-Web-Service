import { useEffect, useState } from 'react'
import { formatVnd } from '../../utils/format.ts'
import { createSpool, deleteSpool, listSpools, type AdminColor, type SpoolRow } from '../adminApi.ts'
import { parseVndTotal } from '../detail/quoteForm.ts'
import { vnNum } from '../format.ts'
import { useFail } from '../session.ts'
import { alertCls, btnPrimary, btnQuiet, inputCls, sectionTitle } from '../ui/styles.ts'

const OTHER_VALUE = '__other__'
const VN_OFFSET_MS = 7 * 3_600_000
const MATERIALS = ['PLA', 'PETG', 'ABS', 'TPU']

function todayVnYmd(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

function formatYmdVn(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd
}

function sortSpools(rows: SpoolRow[]): SpoolRow[] {
  return [...rows].sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt) || b.id - a.id)
}

export function SpoolsSection({ colors }: { colors: AdminColor[] }) {
  const [spools, setSpools] = useState<SpoolRow[]>([])
  const [monthTotalVnd, setMonthTotalVnd] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const fail = useFail(setError)

  const [colorChoice, setColorChoice] = useState<string>('')
  const [customColor, setCustomColor] = useState('')
  const [material, setMaterial] = useState('PLA')
  const [weight, setWeight] = useState('1000')
  const [price, setPrice] = useState('')
  const [purchasedAt, setPurchasedAt] = useState(() => todayVnYmd())
  const [note, setNote] = useState('')

  useEffect(() => {
    let alive = true
    listSpools()
      .then((d) => {
        if (!alive) return
        setSpools(d.spools)
        setMonthTotalVnd(d.monthTotalVnd)
      })
      .catch((e: Error) => alive && fail(e))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [fail])

  const effectiveChoice =
    colorChoice !== ''
      ? colorChoice
      : colors.length > 0
        ? String(colors[0].id)
        : OTHER_VALUE

  const isOther = effectiveChoice === OTHER_VALUE
  const selectedColor = isOther ? null : (colors.find((c) => String(c.id) === effectiveChoice) ?? null)

  const parsedPrice = parseVndTotal(price)
  const parsedWeight = Number(weight.trim().replace(',', '.'))
  const resolvedColorName = isOther ? customColor.trim() : (selectedColor?.name ?? '')
  const canSubmit =
    !busy &&
    resolvedColorName.length >= 1 &&
    resolvedColorName.length <= 60 &&
    material.trim().length >= 1 &&
    material.trim().length <= 30 &&
    Number.isFinite(parsedWeight) &&
    parsedWeight > 0 &&
    parsedWeight <= 50_000 &&
    parsedPrice !== null &&
    parsedPrice > 0 &&
    parsedPrice <= 100_000_000 &&
    /^\d{4}-\d{2}-\d{2}$/.test(purchasedAt)

  const currentMonth = todayVnYmd().slice(0, 7)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit || parsedPrice === null) return
    setError('')
    setBusy(true)
    try {
      const { spool } = await createSpool({
        colorId: selectedColor?.id ?? null,
        colorName: resolvedColorName,
        colorHex: selectedColor?.hex ?? null,
        material: material.trim(),
        weightGrams: parsedWeight,
        priceVnd: parsedPrice,
        purchasedAt,
        note: note.trim() || null,
      })
      setSpools((prev) => sortSpools([spool, ...prev]))
      if (spool.purchasedAt.startsWith(currentMonth)) {
        setMonthTotalVnd((prev) => prev + spool.priceVnd)
      }
      setPrice('')
      setNote('')
      if (isOther) setCustomColor('')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(s: SpoolRow) {
    if (!window.confirm('Xoá bản ghi nhập cuộn nhựa này?')) return
    setError('')
    setDeletingId(s.id)
    try {
      await deleteSpool(s.id)
      setSpools((prev) => prev.filter((x) => x.id !== s.id))
      if (s.purchasedAt.startsWith(currentMonth)) {
        setMonthTotalVnd((prev) => Math.max(0, prev - s.priceVnd))
      }
    } catch (err) {
      fail(err)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section aria-labelledby="spools-title" className="space-y-5 border-t border-mist pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="spools-title" className={sectionTitle}>
            Sổ nhập cuộn nhựa
          </h2>
          <p className="text-[14px] text-slate">Ghi nhận chi phí mua cuộn nhựa để đối chiếu với doanh thu theo tuần.</p>
        </div>
        <span className="tnum inline-flex items-center rounded-full border border-enig/35 bg-caution-tint px-3.5 py-1 text-[14px] font-semibold text-enig-ink">
          Tháng này: {formatVnd(monthTotalVnd)}
        </span>
      </div>

      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-[16px] border border-mist bg-paper p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block lg:col-span-2">
            <span className="text-[14px] font-semibold">Màu nhựa</span>
            <select
              aria-label="Màu cuộn nhựa"
              value={effectiveChoice}
              onChange={(e) => setColorChoice(e.target.value)}
              className={`${inputCls} mt-1.5`}
            >
              {colors.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
              <option value={OTHER_VALUE}>Màu khác…</option>
            </select>
          </label>

          {isOther && (
            <label className="block lg:col-span-2">
              <span className="text-[14px] font-semibold">Tên màu khác</span>
              <input
                aria-label="Tên màu khác"
                value={customColor}
                maxLength={60}
                onChange={(e) => setCustomColor(e.target.value)}
                placeholder="vd: Nhựa trong suốt"
                className={`${inputCls} mt-1.5`}
              />
            </label>
          )}

          <label className="block">
            <span className="text-[14px] font-semibold">Loại nhựa</span>
            <input
              aria-label="Loại nhựa"
              list="spool-material-list"
              value={material}
              maxLength={30}
              onChange={(e) => setMaterial(e.target.value)}
              className={`${inputCls} mt-1.5`}
            />
            <datalist id="spool-material-list">
              {MATERIALS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className="text-[14px] font-semibold">Khối lượng (g)</span>
            <input
              aria-label="Khối lượng (g)"
              type="number"
              min="1"
              max="50000"
              step="any"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className={`${inputCls} tnum mt-1.5`}
            />
          </label>

          <label className="block">
            <span className="text-[14px] font-semibold">Giá mua (VNĐ)</span>
            <input
              aria-label="Giá mua (VNĐ)"
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="280.000"
              className={`${inputCls} tnum mt-1.5`}
            />
          </label>

          <label className="block">
            <span className="text-[14px] font-semibold">Ngày nhập</span>
            <input
              aria-label="Ngày nhập"
              type="date"
              value={purchasedAt}
              onChange={(e) => setPurchasedAt(e.target.value)}
              className={`${inputCls} tnum mt-1.5`}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-0 flex-1 basis-56">
            <span className="text-[14px] font-semibold">Ghi chú</span>
            <input
              aria-label="Ghi chú cuộn nhựa"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="vd: eSUN Shopee"
              className={`${inputCls} mt-1.5`}
            />
          </label>
          <button type="submit" disabled={!canSubmit} className={`${btnPrimary} h-[46px]`}>
            {busy ? 'Đang lưu…' : 'Thêm cuộn'}
          </button>
        </div>
      </form>

      {loading ? (
        <div role="status" className="h-24 animate-pulse rounded-[12px] bg-fog motion-reduce:animate-none">
          <span className="sr-only">Đang tải sổ nhập cuộn nhựa</span>
        </div>
      ) : spools.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-mist px-5 py-6 text-center text-[14px] text-slate">
          Chưa có bản ghi nhập cuộn nhựa nào.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[12px] border border-mist bg-paper">
          <table className="w-full min-w-[600px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-mist bg-fog/60 text-[13px] font-semibold text-slate">
                <th className="px-4 py-3">Ngày nhập</th>
                <th className="px-4 py-3">Màu & loại nhựa</th>
                <th className="px-4 py-3 text-right">Khối lượng</th>
                <th className="px-4 py-3 text-right">Giá mua</th>
                <th className="px-4 py-3">Ghi chú</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mist">
              {spools.map((s) => (
                <tr key={s.id} className="hover:bg-fog/40">
                  <td className="tnum whitespace-nowrap px-4 py-3 text-slate">{formatYmdVn(s.purchasedAt)}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2 font-medium text-ink">
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 rounded-full border border-mist"
                        style={{ backgroundColor: s.colorHex || 'var(--color-fog)' }}
                      />
                      <span>{s.colorName}</span>
                      <span className="rounded bg-fog px-1.5 py-0.5 text-[12px] font-normal text-slate">{s.material}</span>
                    </span>
                  </td>
                  <td className="tnum whitespace-nowrap px-4 py-3 text-right text-ink">{vnNum(s.weightGrams, 1)}g</td>
                  <td className="tnum whitespace-nowrap px-4 py-3 text-right font-semibold text-ink">{formatVnd(s.priceVnd)}</td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-slate" title={s.note ?? undefined}>
                    {s.note || '—'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={deletingId === s.id}
                      onClick={() => void handleDelete(s)}
                      className={`${btnQuiet} px-3 py-1.5 text-[13px] text-alert hover:border-alert`}
                    >
                      Xoá
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
