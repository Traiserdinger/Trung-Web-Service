import { useEffect, useState } from 'react'
import {
  getCalendar,
  listActiveOrders,
  setSchedule,
  type CalendarDay,
  type CalendarMonth,
  type OrderListItem,
} from './adminApi.ts'
import { vnNum } from './format.ts'
import { orderHref } from './route.ts'
import { useFail } from './session.ts'
import { ColorDot, StatusPill } from './ui/Badges.tsx'
import { PageHeader } from './ui/PageHeader.tsx'
import { alertCls, btnQuiet, btnSolder, inputCls } from './ui/styles.ts'

const VN_OFFSET_MS = 7 * 3_600_000
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const
const EMPTY_DAY: CalendarDay = { printHours: 0, printing: [], due: [] }

function vnTodayYmd(now = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function monthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `Tháng ${m}, ${y}`
}

function formatYmdVn(ymd: string): string {
  const [y, m, d] = ymd.split('-')
  return `${d}/${m}/${y}`
}

function shortCode(code: string): string {
  return code.length > 10 ? `${code.slice(0, 4)}..${code.slice(-4)}` : code
}

function buildMonthCells(ym: string): (string | null)[] {
  const [y, m] = ym.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const startOffset = (first.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = Array(startOffset).fill(null)
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${ym}-${String(d).padStart(2, '0')}`)
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

type LoadTone = 'low' | 'medium' | 'high'

function loadTone(hours: number): LoadTone {
  if (hours <= 12) return 'low'
  if (hours <= 18) return 'medium'
  return 'high'
}

const LOAD_BAR_CLS: Record<LoadTone, string> = {
  low: 'bg-solder',
  medium: 'bg-caution',
  high: 'bg-alert',
}

const LOAD_PILL_CLS: Record<LoadTone, string> = {
  low: 'bg-solder-tint text-solder',
  medium: 'bg-caution-tint text-caution',
  high: 'bg-alert-tint text-alert',
}

export function CalendarPage() {
  const today = vnTodayYmd()
  const todayMonth = today.slice(0, 7)

  const [month, setMonth] = useState(todayMonth)
  const [selectedDate, setSelectedDate] = useState(today)
  const [data, setData] = useState<CalendarMonth | null>(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const fail = useFail(setError)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [activeOrders, setActiveOrders] = useState<OrderListItem[] | null>(null)
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [pickedCode, setPickedCode] = useState('')
  const [savingDeadline, setSavingDeadline] = useState(false)

  useEffect(() => {
    let alive = true
    getCalendar(month)
      .then((res) => {
        if (!alive) return
        setData(res)
        setError('')
      })
      .catch((err: Error) => alive && fail(err))
    return () => {
      alive = false
    }
  }, [month, reloadKey, fail])

  function goMonth(next: string) {
    setMonth(next)
    setSelectedDate(next === todayMonth ? today : `${next}-01`)
    setPickerOpen(false)
  }

  async function openPicker() {
    setPickerOpen(true)
    setError('')
    setLoadingOrders(true)
    try {
      const r = await listActiveOrders()
      setActiveOrders(r.orders)
      setPickedCode(r.orders[0]?.code ?? '')
    } catch (err) {
      fail(err)
      setPickerOpen(false)
    } finally {
      setLoadingOrders(false)
    }
  }

  async function attachDeadline(e: React.FormEvent) {
    e.preventDefault()
    if (!pickedCode) return
    setSavingDeadline(true)
    setError('')
    try {
      await setSchedule(pickedCode, selectedDate)
      setPickerOpen(false)
      setReloadKey((k) => k + 1)
    } catch (err) {
      fail(err)
    } finally {
      setSavingDeadline(false)
    }
  }

  const cells = buildMonthCells(month)
  const selectedDay = data?.days[selectedDate] ?? EMPTY_DAY
  const selectedPct = Math.round((selectedDay.printHours / 24) * 100)
  const selectedBarWidth = Math.min(100, (selectedDay.printHours / 24) * 100)
  const selectedTone = loadTone(selectedDay.printHours)

  return (
    <div className="space-y-8">
      <PageHeader
        title="Lịch in"
        lead={monthTitle(month)}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => goMonth(shiftMonth(month, -1))} className={btnQuiet}>
              ‹ Tháng trước
            </button>
            <button type="button" onClick={() => goMonth(todayMonth)} className={btnQuiet}>
              Hôm nay
            </button>
            <button type="button" onClick={() => goMonth(shiftMonth(month, 1))} className={btnQuiet}>
              Tháng sau ›
            </button>
          </div>
        }
      />

      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Lưới lịch tháng">
          <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-[13px] font-semibold text-slate sm:gap-2">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {cells.map((ymd, i) => {
              if (!ymd) return <div key={`empty-${i}`} className="min-h-[84px] rounded-[12px] bg-fog/40 sm:min-h-[104px]" />
              const day = data?.days[ymd]
              const hours = day?.printHours ?? 0
              const due = day?.due ?? []
              const tone = loadTone(hours)
              const isToday = ymd === today
              const isSelected = ymd === selectedDate
              const dayNum = Number(ymd.slice(8, 10))
              return (
                <button
                  key={ymd}
                  type="button"
                  aria-label={`Ngày ${formatYmdVn(ymd)}`}
                  aria-pressed={isSelected}
                  data-date={ymd}
                  data-load-tone={hours > 0 ? tone : undefined}
                  onClick={() => {
                    setSelectedDate(ymd)
                    setPickerOpen(false)
                  }}
                  className={`flex min-h-[84px] flex-col items-stretch rounded-[12px] p-2 text-left transition-colors sm:min-h-[104px] ${
                    isSelected
                      ? 'bg-solder-tint/40 ring-2 ring-solder'
                      : isToday
                        ? 'bg-paper ring-1 ring-solder/60 hover:bg-fog/60'
                        : 'bg-paper ring-1 ring-mist hover:ring-ink/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`tnum text-[13px] font-semibold ${
                        isToday ? 'text-solder' : 'text-ink'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {hours > 0 && (
                      <span
                        className={`tnum rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${LOAD_PILL_CLS[tone]}`}
                      >
                        {vnNum(hours, 1)}h
                      </span>
                    )}
                  </div>
                  {hours > 0 && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-fog">
                      <div
                        className={`h-full rounded-full ${LOAD_BAR_CLS[tone]}`}
                        style={{ width: `${Math.min(100, (hours / 24) * 100)}%` }}
                      />
                    </div>
                  )}
                  {due.length > 0 && (
                    <div className="mt-1.5 space-y-0.5">
                      {due.slice(0, 2).map((o) => (
                        <span
                          key={o.code}
                          className="tnum block truncate rounded bg-fog px-1 py-0.5 text-[11px] text-ink"
                        >
                          🎯 {shortCode(o.code)}
                        </span>
                      ))}
                      {due.length > 2 && (
                        <span className="block text-[11px] text-slate">+{due.length - 2} khác</span>
                      )}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </section>

        <aside
          aria-label="Chi tiết ngày đang chọn"
          className="space-y-6 rounded-[16px] bg-paper p-5 shadow-raised ring-1 ring-mist lg:sticky lg:top-6 lg:self-start"
        >
          <header className="border-b border-mist pb-3">
            <p className="text-[12px] font-medium uppercase tracking-wide text-slate">Ngày đang chọn</p>
            <h2 className="tnum mt-0.5 font-display text-[22px] font-bold tracking-[-0.02em]">
              {formatYmdVn(selectedDate)}
            </h2>
          </header>

          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-ink">Tải máy trong ngày</h3>
              <span className="tnum text-[14px] font-semibold">
                {vnNum(selectedDay.printHours, 1)}h / 24h{' '}
                <span className="text-slate">({selectedPct}%)</span>
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-fog">
              <div
                data-load-tone={selectedDay.printHours > 0 ? selectedTone : undefined}
                className={`h-full rounded-full transition-all ${
                  selectedDay.printHours > 0 ? LOAD_BAR_CLS[selectedTone] : 'bg-mist'
                }`}
                style={{ width: `${selectedBarWidth}%` }}
              />
            </div>
            {selectedDay.printing.length > 0 ? (
              <ul className="space-y-2 pt-1">
                {selectedDay.printing.map((o) => (
                  <li key={o.code} className="rounded-[10px] bg-studio p-2.5 ring-1 ring-mist">
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={orderHref(o.code)}
                        className="tnum text-[14px] font-semibold text-solder underline-offset-2 hover:underline"
                      >
                        {o.code}
                      </a>
                      <span className="tnum text-[13px] font-medium text-ink">
                        {vnNum(o.finalHours ?? 0, 1)}h
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[13px] text-slate">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                        <ColorDot hex={o.colorHex} className="h-3 w-3" />
                        <span className="truncate">{o.customerName}</span>
                      </span>
                      <StatusPill status={o.status} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[14px] text-slate">Chưa có đơn bắt đầu in ngày này.</p>
            )}
          </section>

          <section className="space-y-3 border-t border-mist pt-5">
            <h3 className="text-[14px] font-semibold text-ink">Đơn cần giao (Deadline)</h3>
            {selectedDay.due.length > 0 ? (
              <ul className="space-y-2">
                {selectedDay.due.map((o) => (
                  <li key={o.code} className="rounded-[10px] bg-studio p-2.5 ring-1 ring-mist">
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={orderHref(o.code)}
                        className="tnum text-[14px] font-semibold text-solder underline-offset-2 hover:underline"
                      >
                        {o.code}
                      </a>
                      <StatusPill status={o.status} />
                    </div>
                    <p className="mt-1 truncate text-[13px] text-slate">{o.customerName}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[14px] text-slate">Không có đơn cần giao ngày này.</p>
            )}

            {!pickerOpen ? (
              <button type="button" onClick={openPicker} className={`${btnQuiet} w-full`}>
                + Gắn deadline cho đơn
              </button>
            ) : (
              <form onSubmit={attachDeadline} className="space-y-3 rounded-[12px] bg-studio p-3 ring-1 ring-mist">
                <label className="block">
                  <span className="text-[13px] font-semibold">Chọn đơn đang chạy</span>
                  {loadingOrders ? (
                    <p className="mt-1 text-[13px] text-slate">Đang tải danh sách đơn…</p>
                  ) : activeOrders && activeOrders.length > 0 ? (
                    <select
                      aria-label="Chọn đơn hàng"
                      value={pickedCode}
                      onChange={(e) => setPickedCode(e.target.value)}
                      className={`${inputCls} mt-1 py-2 text-[14px]`}
                    >
                      {activeOrders.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.code} · {o.customerName}
                          {o.dueDate ? ` (hạn cũ: ${formatYmdVn(o.dueDate)})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="mt-1 text-[13px] text-slate">Không có đơn đang chạy.</p>
                  )}
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingDeadline || loadingOrders || !pickedCode}
                    className={`${btnSolder} flex-1 px-3 py-1.5 text-[13px]`}
                  >
                    {savingDeadline ? 'Đang lưu…' : 'Lưu deadline'}
                  </button>
                  <button
                    type="button"
                    disabled={savingDeadline}
                    onClick={() => setPickerOpen(false)}
                    className={`${btnQuiet} px-3 py-1.5 text-[13px]`}
                  >
                    Huỷ
                  </button>
                </div>
              </form>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
