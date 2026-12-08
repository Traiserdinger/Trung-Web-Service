import { useEffect, useState } from 'react'
import { describeAudit } from '../shared/audit.ts'
import { listAudit, type AuditRow } from './adminApi.ts'
import { vnDateTime } from './format.ts'
import { orderHref } from './route.ts'
import { useFail } from './session.ts'
import { PageHeader } from './ui/PageHeader.tsx'
import { alertCls, btnQuiet } from './ui/styles.ts'

// Giá trị detail thành chữ gọn: đối tượng lồng nhau in "khoá: giá trị, ..." thay vì JSON.
function valueText(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'có' : 'không'
  if (Array.isArray(v)) return v.map(valueText).join(', ')
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${valueText(x)}`).join(', ')
  return String(v)
}

const detailLines = (detail: Record<string, unknown>) => Object.entries(detail).map(([k, v]) => `${k}: ${valueText(v)}`)

const ORDER_LINK_ACTIONS = new Set(['order.status', 'order.quote', 'order.payment', 'order.schedule', 'order.calibration'])

function Summary({ e }: { e: AuditRow }) {
  const text = describeAudit(e)
  // Chỉ đơn còn tồn tại mới có link; xoá đơn thì không.
  if (!ORDER_LINK_ACTIONS.has(e.action)) return <>{text}</>
  const [head, tail] = text.split(e.target)
  return (
    <>
      {head}
      <a href={orderHref(e.target)} className="font-semibold text-solder underline-offset-2 hover:underline">
        {e.target}
      </a>
      {tail}
    </>
  )
}

export function HistoryPage() {
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ entries: AuditRow[]; pageSize: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const fail = useFail(setError)

  useEffect(() => {
    let alive = true
    listAudit(page)
      .then((d) => alive && (setData(d), setError('')))
      .catch((e: Error) => alive && fail(e))
    return () => {
      alive = false
    }
  }, [page, fail])

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="space-y-8">
      <PageHeader title="Lịch sử" lead={data ? `${data.total} thay đổi, mới nhất trước` : ' '} />
      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}
      <div>
        <div aria-hidden="true" className="hidden border-b border-mist pb-2.5 text-[13px] text-slate md:grid md:grid-cols-[150px_minmax(140px,0.8fr)_minmax(220px,1.6fr)_minmax(200px,1.4fr)] md:gap-x-6">
          <span>Thời điểm</span>
          <span>Người làm</span>
          <span>Thao tác</span>
          <span>Chi tiết</span>
        </div>
        <ul>
          {data?.entries.map((e) => (
            <li
              key={e.id}
              className="grid gap-x-6 gap-y-1 border-b border-mist py-4 md:grid-cols-[150px_minmax(140px,0.8fr)_minmax(220px,1.6fr)_minmax(200px,1.4fr)]"
            >
              <span className="tnum text-[14px] text-slate">{vnDateTime(e.at)}</span>
              <span className="min-w-0 text-[15px] break-words">{e.actor}</span>
              <span className="min-w-0 text-[15px]">
                <Summary e={e} />
                {e.notified === 0 && <span className="ml-2 rounded-full bg-alert-tint px-2 text-[13px] text-alert">chưa gửi mail cho chủ</span>}
              </span>
              <span className="min-w-0 text-[13px] break-words text-slate">
                {detailLines(e.detail).map((l) => (
                  <span key={l} className="block">
                    {l}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
        {data && data.entries.length === 0 && <p className="py-10 text-center text-[15px] text-slate">Chưa có thay đổi nào.</p>}
      </div>
      {pages > 1 && (
        <nav aria-label="Phân trang" className="flex items-center justify-end gap-3 text-[14px]">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={btnQuiet}>
            Trước
          </button>
          <span className="tnum text-slate">
            Trang {page}/{pages}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className={btnQuiet}>
            Sau
          </button>
        </nav>
      )}
    </div>
  )
}
