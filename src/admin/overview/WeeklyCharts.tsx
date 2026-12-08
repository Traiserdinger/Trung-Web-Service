import { useEffect, useState } from 'react'
import { formatVnd } from '../../utils/format.ts'
import { getWeeklyStats, type WeeklyPoint } from '../adminApi.ts'
import { vnNum } from '../format.ts'
import { useFail } from '../session.ts'
import { alertCls, sectionTitle } from '../ui/styles.ts'

function shortDm(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  return m ? `${m[3]}/${m[2]}` : ymd
}

function niceMax(rawMax: number): number {
  if (rawMax <= 0) return 1
  const mag = 10 ** Math.floor(Math.log10(rawMax))
  const norm = rawMax / mag
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10
  return step * mag
}

function compactVnd(n: number): string {
  if (n === 0) return '0'
  if (n >= 1_000_000) return `${vnNum(n / 1_000_000, 1)}tr`
  if (n >= 1_000) return `${vnNum(n / 1_000, 0)}k`
  return String(Math.round(n))
}

function compactUnit(n: number, unit: string): string {
  if (n === 0) return '0'
  if (n >= 1_000) return `${vnNum(n / 1_000, 1)}k${unit}`
  return `${vnNum(n, n < 10 ? 1 : 0)}${unit}`
}

interface BarChartProps {
  ariaLabel: string
  weeks: WeeklyPoint[]
  valueOf: (w: WeeklyPoint) => number
  colorVar: string
  formatTick: (n: number) => string
  activeIdx: number | null
  onSelect: (idx: number | null) => void
}

function SingleBarSvg({ ariaLabel, weeks, valueOf, colorVar, formatTick, activeIdx, onSelect }: BarChartProps) {
  const W = 440
  const H = 185
  const padL = 48
  const padR = 12
  const padT = 14
  const padB = 30
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const maxVal = niceMax(Math.max(...weeks.map(valueOf), 0))
  const ticks = [0, maxVal / 3, (maxVal * 2) / 3, maxVal]
  const slotW = plotW / Math.max(weeks.length, 1)
  const barW = Math.min(28, Math.max(8, slotW * 0.56))

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full select-none"
      onMouseLeave={() => onSelect(null)}
    >
      {ticks.map((t, i) => {
        const y = padT + plotH - (t / maxVal) * plotH
        return (
          <g key={i}>
            <line
              x1={padL}
              x2={W - padR}
              y1={y}
              y2={y}
              stroke="var(--color-mist)"
              strokeDasharray={i === 0 ? undefined : '3 3'}
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={y + 4}
              textAnchor="end"
              fill="var(--color-slate)"
              fontSize="11"
              className="tnum"
            >
              {formatTick(t)}
            </text>
          </g>
        )
      })}

      {weeks.map((w, i) => {
        const val = valueOf(w)
        const h = val > 0 ? Math.max(2, (val / maxVal) * plotH) : 0
        const cx = padL + slotW * i + slotW / 2
        const x = cx - barW / 2
        const y = padT + plotH - h
        const isActive = activeIdx === i
        const showLabel = weeks.length <= 8 || i % 2 === 0 || i === weeks.length - 1
        return (
          <g
            key={w.weekStart}
            className="cursor-pointer"
            onMouseEnter={() => onSelect(i)}
            onClick={() => onSelect(isActive ? null : i)}
          >
            {isActive && (
              <rect
                x={padL + slotW * i + 2}
                y={padT}
                width={Math.max(4, slotW - 4)}
                height={plotH}
                rx="4"
                fill="var(--color-fog)"
              />
            )}
            <rect
              x={padL + slotW * i}
              y={padT}
              width={slotW}
              height={plotH + padB}
              fill="transparent"
            />
            {h > 0 && (
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx="3"
                fill={colorVar}
                opacity={activeIdx === null || isActive ? 1 : 0.45}
              />
            )}
            {showLabel && (
              <text
                x={cx}
                y={H - 8}
                textAnchor="middle"
                fill={isActive ? 'var(--color-ink)' : 'var(--color-slate)'}
                fontSize="11"
                fontWeight={isActive ? '600' : '400'}
                className="tnum"
              >
                {shortDm(w.weekStart)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

interface GroupedBarProps {
  weeks: WeeklyPoint[]
  activeIdx: number | null
  onSelect: (idx: number | null) => void
}

function RevenueSpoolSvg({ weeks, activeIdx, onSelect }: GroupedBarProps) {
  const W = 720
  const H = 220
  const padL = 56
  const padR = 14
  const padT = 16
  const padB = 32
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const maxVal = niceMax(Math.max(...weeks.flatMap((w) => [w.revenueVnd, w.spoolCostVnd]), 0))
  const ticks = [0, maxVal / 3, (maxVal * 2) / 3, maxVal]
  const slotW = plotW / Math.max(weeks.length, 1)
  const gap = 3
  const barW = Math.min(22, Math.max(7, (slotW * 0.68 - gap) / 2))

  return (
    <svg
      role="img"
      aria-label="Biểu đồ tiền đã thu và tiền nhập nhựa theo tuần"
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full select-none"
      onMouseLeave={() => onSelect(null)}
    >
      {ticks.map((t, i) => {
        const y = padT + plotH - (t / maxVal) * plotH
        return (
          <g key={i}>
            <line
              x1={padL}
              x2={W - padR}
              y1={y}
              y2={y}
              stroke="var(--color-mist)"
              strokeDasharray={i === 0 ? undefined : '3 3'}
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={y + 4}
              textAnchor="end"
              fill="var(--color-slate)"
              fontSize="11"
              className="tnum"
            >
              {compactVnd(t)}
            </text>
          </g>
        )
      })}

      {weeks.map((w, i) => {
        const cx = padL + slotW * i + slotW / 2
        const revH = w.revenueVnd > 0 ? Math.max(2, (w.revenueVnd / maxVal) * plotH) : 0
        const spoolH = w.spoolCostVnd > 0 ? Math.max(2, (w.spoolCostVnd / maxVal) * plotH) : 0
        const revX = cx - gap / 2 - barW
        const spoolX = cx + gap / 2
        const isActive = activeIdx === i
        const opacity = activeIdx === null || isActive ? 1 : 0.45

        return (
          <g
            key={w.weekStart}
            className="cursor-pointer"
            onMouseEnter={() => onSelect(i)}
            onClick={() => onSelect(isActive ? null : i)}
          >
            {isActive && (
              <rect
                x={padL + slotW * i + 2}
                y={padT}
                width={Math.max(4, slotW - 4)}
                height={plotH}
                rx="4"
                fill="var(--color-fog)"
              />
            )}
            <rect
              x={padL + slotW * i}
              y={padT}
              width={slotW}
              height={plotH + padB}
              fill="transparent"
            />
            {revH > 0 && (
              <rect
                x={revX}
                y={padT + plotH - revH}
                width={barW}
                height={revH}
                rx="3"
                fill="var(--color-solder)"
                opacity={opacity}
              />
            )}
            {spoolH > 0 && (
              <rect
                x={spoolX}
                y={padT + plotH - spoolH}
                width={barW}
                height={spoolH}
                rx="3"
                fill="var(--color-enig)"
                opacity={opacity}
              />
            )}
            <text
              x={cx}
              y={H - 10}
              textAnchor="middle"
              fill={isActive ? 'var(--color-ink)' : 'var(--color-slate)'}
              fontSize="11"
              fontWeight={isActive ? '600' : '400'}
              className="tnum"
            >
              {shortDm(w.weekStart)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function WeeklyCharts() {
  const [weeksCount, setWeeksCount] = useState<8 | 12>(8)
  const [weeks, setWeeks] = useState<WeeklyPoint[] | null>(null)
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const [error, setError] = useState('')
  const fail = useFail(setError)

  useEffect(() => {
    let alive = true
    getWeeklyStats(weeksCount)
      .then((d) => {
        if (!alive) return
        setError('')
        setWeeks(d.weeks)
      })
      .catch((e: Error) => alive && fail(e))
    return () => {
      alive = false
    }
  }, [weeksCount, fail])

  function selectWeeks(n: 8 | 12) {
    if (n === weeksCount) return
    setError('')
    setActiveIdx(null)
    setWeeksCount(n)
  }

  const totalRevenue = weeks ? weeks.reduce((s, w) => s + w.revenueVnd, 0) : 0
  const totalSpool = weeks ? weeks.reduce((s, w) => s + w.spoolCostVnd, 0) : 0
  const netDiff = totalRevenue - totalSpool
  const totalGrams = weeks ? weeks.reduce((s, w) => s + w.gramsUsed, 0) : 0
  const totalHours = weeks ? weeks.reduce((s, w) => s + w.printHours, 0) : 0
  const totalDays = weeks ? weeks.reduce((s, w) => s + w.elapsedDays, 0) : 0
  const avgHoursPerDay = totalDays > 0 ? totalHours / totalDays : 0
  const activeWeek = weeks && activeIdx !== null ? weeks[activeIdx] ?? null : null

  return (
    <section aria-labelledby="weekly-stats-title" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="weekly-stats-title" className={sectionTitle}>
            Thống kê theo tuần
          </h2>
          <p className="text-[14px] text-slate">Thứ 2 → Chủ nhật theo giờ VN. Chạm hoặc di chuột vào cột để xem chi tiết.</p>
        </div>
        <div className="inline-flex rounded-[10px] border border-mist bg-paper p-1" role="group" aria-label="Chọn số tuần">
          {([8, 12] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={weeksCount === n}
              onClick={() => selectWeeks(n)}
              className={[
                'rounded-[7px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                weeksCount === n ? 'bg-ink text-on-ink' : 'text-slate hover:text-ink',
              ].join(' ')}
            >
              {n} tuần
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}

      {!weeks ? (
        !error && (
          <div role="status" className="h-[340px] animate-pulse rounded-[16px] bg-fog motion-reduce:animate-none">
            <span className="sr-only">Đang tải biểu đồ thống kê theo tuần</span>
          </div>
        )
      ) : (
        <div className="space-y-5">
          {activeWeek && (
            <div
              role="status"
              aria-live="polite"
              className="tnum flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-[12px] border border-solder/30 bg-solder-tint/50 px-4 py-2.5 text-[13px] text-ink"
            >
              <strong className="font-semibold">
                Tuần {shortDm(activeWeek.weekStart)} – {shortDm(activeWeek.weekEnd)}
              </strong>
              <span>
                Thu: <strong className="text-solder">{formatVnd(activeWeek.revenueVnd)}</strong> ({activeWeek.paidOrderCount} đơn)
              </span>
              <span>
                Nhựa: <strong className="text-enig-ink">{formatVnd(activeWeek.spoolCostVnd)}</strong>
              </span>
              <span>
                Gram: <strong>{vnNum(activeWeek.gramsUsed, 1)}g</strong>
              </span>
              <span>
                Giờ in: <strong>{vnNum(activeWeek.printHours, 1)}h</strong> (TB {vnNum(activeWeek.printHours / activeWeek.elapsedDays, 1)}h/ngày)
              </span>
            </div>
          )}

          {/* Biểu đồ 1: Tiền đã thu vs. Tiền nhập nhựa */}
          <div className="rounded-[16px] border border-mist bg-paper p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">
                  Tiền đã thu vs. Tiền nhập nhựa
                </h3>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-solder" />
                    Tiền đã thu
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-enig" />
                    Tiền nhập nhựa
                  </span>
                </div>
              </div>
              <dl className="tnum flex flex-wrap gap-x-6 gap-y-2 text-right">
                <div>
                  <dt className="text-[12px] text-slate">Tổng tiền thu</dt>
                  <dd className="font-display text-[17px] font-bold text-ink">{formatVnd(totalRevenue)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-slate">Tổng tiền nhựa</dt>
                  <dd className="font-display text-[17px] font-bold text-ink">{formatVnd(totalSpool)}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-slate">Chênh lệch (thu − nhựa)</dt>
                  <dd className={`font-display text-[17px] font-bold ${netDiff >= 0 ? 'text-solder' : 'text-alert'}`}>
                    {netDiff > 0 ? `+${formatVnd(netDiff)}` : formatVnd(netDiff)}
                  </dd>
                </div>
              </dl>
            </div>
            <RevenueSpoolSvg weeks={weeks} activeIdx={activeIdx} onSelect={setActiveIdx} />
          </div>

          {/* Biểu đồ 2 & 3: Gram nhựa đã dùng & Thời gian in */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-[16px] border border-mist bg-paper p-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">
                  Gram nhựa đã dùng / tuần
                </h3>
                <span className="tnum text-[14px] font-semibold text-teal">
                  Tổng: {vnNum(totalGrams, 1)}g
                </span>
              </div>
              <SingleBarSvg
                ariaLabel="Biểu đồ gram nhựa đã dùng theo tuần"
                weeks={weeks}
                valueOf={(w) => w.gramsUsed}
                colorVar="var(--color-teal)"
                formatTick={(n) => compactUnit(n, 'g')}
                activeIdx={activeIdx}
                onSelect={setActiveIdx}
              />
            </div>

            <div className="rounded-[16px] border border-mist bg-paper p-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-[17px] font-bold tracking-[-0.015em] text-ink">
                  Thời gian in / tuần
                </h3>
                <span className="tnum text-[14px] font-semibold text-violet">
                  Tổng: {vnNum(totalHours, 1)}h · TB {vnNum(avgHoursPerDay, 1)}h/ngày
                </span>
              </div>
              <SingleBarSvg
                ariaLabel="Biểu đồ thời gian in theo tuần"
                weeks={weeks}
                valueOf={(w) => w.printHours}
                colorVar="var(--color-violet)"
                formatTick={(n) => compactUnit(n, 'h')}
                activeIdx={activeIdx}
                onSelect={setActiveIdx}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
