import { useCallback, useEffect, useState } from 'react'
import {
  CALIBRATION_MIN_SAMPLES,
  type CalibrationMaterial,
  type CalibrationSampleRow,
} from '../../shared/calibration.ts'
import {
  applyCalibration,
  getCalibration,
  resetCalibration,
  setOrderCalibration,
  type CalibrationReport,
} from '../adminApi.ts'
import { vnNum } from '../format.ts'
import { orderHref } from '../route.ts'
import { useFail } from '../session.ts'
import { alertCls, btnQuiet, btnSolder, sectionTitle } from '../ui/styles.ts'

const MATERIAL_TABS: ReadonlyArray<{ id: CalibrationMaterial; label: string }> = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PLA', label: 'PLA' },
  { id: 'PETG', label: 'PETG' },
]

function sampleStatus(s: CalibrationSampleRow): { label: string; cls: string } {
  if (s.excluded) {
    return { label: 'Đã loại', cls: 'bg-fog text-slate' }
  }
  if (s.outlier) {
    return { label: 'Ngoại lệ', cls: 'bg-alert-tint text-alert' }
  }
  return { label: 'Hợp lệ', cls: 'bg-solder-tint text-solder' }
}

export function CalibrationCard() {
  const [tab, setTab] = useState<CalibrationMaterial>('ALL')
  const [report, setReport] = useState<CalibrationReport | null>(null)
  const [showSamples, setShowSamples] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fail = useFail(setError)

  const reload = useCallback(async () => {
    const data = await getCalibration()
    setError('')
    setReport(data)
  }, [])

  useEffect(() => {
    let alive = true
    getCalibration()
      .then((d) => {
        if (!alive) return
        setError('')
        setReport(d)
      })
      .catch((e: Error) => alive && fail(e))
    return () => {
      alive = false
    }
  }, [fail])

  const g = report ? report.groups[tab] : null
  const groupSamples = report
    ? tab === 'ALL'
      ? report.samples
      : report.samples.filter((s) => s.material === tab)
    : []

  async function handleApply() {
    if (!g || !g.proposed || !g.canApply || busy) return
    setBusy(true)
    setError('')
    try {
      await applyCalibration({
        material: tab,
        gramsFactor: g.proposed.grams,
        hoursFactor: g.proposed.hours,
        sampleCount: g.validCount,
      })
      await reload()
    } catch (e) {
      fail(e as Error)
    } finally {
      setBusy(false)
    }
  }

  async function handleReset() {
    if (!report || !g || !g.ownSetting || busy) return
    const inheritAll = tab !== 'ALL' && report.groups.ALL.ownSetting !== null
    const confirmMsg = inheritAll
      ? `Bỏ hệ số riêng của ${tab} để dùng theo Tất cả?`
      : `Đặt lại hệ số hiệu chỉnh ${tab === 'ALL' ? 'Tất cả' : tab} về mặc định (1,00×)?`
    if (!window.confirm(confirmMsg)) return
    setBusy(true)
    setError('')
    try {
      await resetCalibration(tab)
      await reload()
    } catch (e) {
      fail(e as Error)
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleExclude(s: CalibrationSampleRow) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await setOrderCalibration(s.code, !s.excluded)
      await reload()
    } catch (e) {
      fail(e as Error)
    } finally {
      setBusy(false)
    }
  }

  const skippedParts: string[] = []
  if (g) {
    if (g.outlierCount > 0) skippedParts.push(`${g.outlierCount} ngoại lệ`)
    if (g.excludedCount > 0) skippedParts.push(`${g.excludedCount} đã loại`)
  }

  const resetLabel =
    report && tab !== 'ALL' && report.groups.ALL.ownSetting !== null
      ? 'Dùng theo Tất cả'
      : 'Về mặc định (1,00×)'

  return (
    <section aria-labelledby="calibration-title" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="calibration-title" className={sectionTitle}>
            Hiệu chỉnh báo giá
          </h2>
          <p className="text-[14px] text-slate">
            Tự đối chiếu dự đoán web với thực tế Bambu Studio trên các đơn đã chốt.
          </p>
        </div>
        <div
          className="inline-flex rounded-[10px] border border-mist bg-paper p-1"
          role="group"
          aria-label="Chọn nhóm nhựa hiệu chỉnh"
        >
          {MATERIAL_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={[
                'rounded-[7px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                tab === t.id ? 'bg-ink text-on-ink' : 'text-slate hover:text-ink',
              ].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}

      {!report || !g ? (
        !error && (
          <div role="status" className="h-[200px] animate-pulse rounded-[16px] bg-fog motion-reduce:animate-none">
            <span className="sr-only">Đang tải dữ liệu hiệu chỉnh báo giá</span>
          </div>
        )
      ) : (
        <div className="space-y-5 rounded-[16px] border border-mist bg-paper p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate">
                <span>Đang áp dụng trên trang báo giá</span>
                {g.inheritedFrom === 'ALL' && (
                  <span className="rounded-full bg-fog px-2.5 py-0.5 text-[12px] font-medium text-slate">
                    kế thừa từ Tất cả
                  </span>
                )}
              </div>
              <p className="tnum font-display text-[17px] font-bold text-ink">
                Gram ×{vnNum(g.effective.grams, 2)} · Giờ in ×{vnNum(g.effective.hours, 2)}
              </p>
            </div>

            <div className="space-y-1">
              <div className="text-[13px] text-slate">Mẫu hợp lệ</div>
              <p className="tnum text-[15px] font-semibold text-ink">
                {g.validCount} đơn hợp lệ / {g.totalCount} đơn chốt
                {skippedParts.length > 0 && (
                  <span className="ml-2 text-[13px] font-normal text-slate">({skippedParts.join(', ')})</span>
                )}
              </p>
            </div>
          </div>

          <div className="space-y-2 rounded-[12px] bg-fog/70 px-4 py-3.5 text-[14px]">
            {g.validCount >= CALIBRATION_MIN_SAMPLES && g.proposed && g.currentMape && g.proposedMape ? (
              <>
                <p className="tnum font-semibold text-ink">
                  Đề xuất mới: Gram ×{vnNum(g.proposed.grams, 2)} · Giờ in ×{vnNum(g.proposed.hours, 2)}
                </p>
                <div className="tnum flex flex-wrap gap-x-6 gap-y-1 text-slate">
                  <span>
                    Gram: lệch {vnNum(g.currentMape.grams, 1)}% → {vnNum(g.proposedMape.grams, 1)}%
                  </span>
                  <span>
                    Giờ in: lệch {vnNum(g.currentMape.hours, 1)}% → {vnNum(g.proposedMape.hours, 1)}%
                  </span>
                </div>
              </>
            ) : (
              <>
                <p className="text-slate">
                  Cần tối thiểu {CALIBRATION_MIN_SAMPLES} đơn đã chốt hợp lệ (hiện có {g.validCount}/
                  {CALIBRATION_MIN_SAMPLES}) để đề xuất hệ số.
                </p>
                {g.currentMape && (
                  <div className="tnum flex flex-wrap gap-x-6 gap-y-1 text-slate">
                    <span>Gram: lệch {vnNum(g.currentMape.grams, 1)}%</span>
                    <span>Giờ in: lệch {vnNum(g.currentMape.hours, 1)}%</span>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={btnSolder}
              disabled={!g.canApply || busy}
              onClick={handleApply}
            >
              Áp dụng lên trang báo giá
            </button>
            {g.ownSetting !== null && (
              <button
                type="button"
                className={btnQuiet}
                disabled={busy}
                onClick={handleReset}
              >
                {resetLabel}
              </button>
            )}
            <button
              type="button"
              className={btnQuiet}
              aria-expanded={showSamples}
              onClick={() => setShowSamples((v) => !v)}
            >
              {showSamples ? 'Ẩn danh sách đơn mẫu' : `Xem danh sách đơn mẫu (${groupSamples.length})`}
            </button>
          </div>

          {showSamples && (
            <div className="border-t border-mist pt-4">
              {groupSamples.length === 0 ? (
                <p className="text-[14px] text-slate">Chưa có đơn đã chốt nào trong nhóm này.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="tnum w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-mist text-[12px] font-medium text-slate">
                        <th className="py-2 pr-4">Mã đơn</th>
                        <th className="py-2 pr-4">Nhựa</th>
                        <th className="py-2 pr-4">Gram (web → thực tế)</th>
                        <th className="py-2 pr-4">Giờ (web → thực tế)</th>
                        <th className="py-2 pr-4">Trạng thái</th>
                        <th className="py-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-mist/60">
                      {groupSamples.map((s) => {
                        const st = sampleStatus(s)
                        return (
                          <tr key={s.code}>
                            <td className="py-2.5 pr-4 whitespace-nowrap">
                              <a
                                href={orderHref(s.code)}
                                className="font-mono font-medium text-solder hover:underline"
                              >
                                {s.code}
                              </a>
                            </td>
                            <td className="py-2.5 pr-4 whitespace-nowrap text-ink">{s.material ?? '—'}</td>
                            <td className="py-2.5 pr-4 whitespace-nowrap text-ink">
                              {vnNum(s.rawGrams, 1)}g → {vnNum(s.finalGrams, 1)}g
                            </td>
                            <td className="py-2.5 pr-4 whitespace-nowrap text-ink">
                              {vnNum(s.rawHours, 1)}h → {vnNum(s.finalHours, 1)}h
                            </td>
                            <td className="py-2.5 pr-4 whitespace-nowrap">
                              <span className={`inline-block rounded-full px-2.5 py-0.5 text-[12px] font-medium ${st.cls}`}>
                                {st.label}
                              </span>
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleExclude(s)}
                                className="rounded-[8px] border border-mist bg-paper px-2.5 py-1 text-[12px] font-medium text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {s.excluded ? 'Đưa lại' : 'Loại khỏi mẫu'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
