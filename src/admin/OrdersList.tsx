import { useEffect, useState } from 'react'
import { STATUS_LABEL, STATUSES } from '../shared/orderStatus.ts'
import { listActiveOrders, listOrders, type OrderListItem, type OrdersPage } from './adminApi.ts'
import { vnShort } from './format.ts'
import { deadlineInfo, KANBAN_STATUSES } from './orders/deadline.ts'
import { KanbanBoard } from './orders/KanbanBoard.tsx'
import { useFail } from './session.ts'
import { useStats } from './statsContext.ts'
import { OrderLine, OrderLineHead } from './ui/OrderLine.tsx'
import { PageHeader } from './ui/PageHeader.tsx'
import { SearchBox } from './ui/SearchBox.tsx'
import { alertCls, btnQuiet } from './ui/styles.ts'

interface Props {
  initialStatus?: string
  initialQuery?: string
}

type ViewMode = 'kanban' | 'list'

function defaultView(initialStatus: string): ViewMode {
  if (initialStatus) return 'list'
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 768px)').matches ? 'kanban' : 'list'
  }
  return 'kanban'
}

function applyQuickFilters(
  orders: OrderListItem[],
  opts: { deadlineOnly: boolean; pendingFileOnly: boolean },
): OrderListItem[] {
  return orders.filter((o) => {
    if (opts.pendingFileOnly && o.fileStatus !== 'pending') return false
    if (opts.deadlineOnly) {
      const info = deadlineInfo(o.dueDate, o.status)
      if (!info || info.tone === 'neutral') return false
    }
    return true
  })
}

export function OrdersList({ initialStatus = '', initialQuery = '' }: Props) {
  const [view, setView] = useState<ViewMode>(() => defaultView(initialStatus))
  const [status, setStatus] = useState(initialStatus)
  const [input, setInput] = useState(initialQuery)
  const [q, setQ] = useState(initialQuery)
  const [page, setPage] = useState(1)
  const [deadlineOnly, setDeadlineOnly] = useState(false)
  const [pendingFileOnly, setPendingFileOnly] = useState(false)
  const [data, setData] = useState<OrdersPage | null>(null)
  const [activeData, setActiveData] = useState<{ orders: OrderListItem[]; truncated: boolean } | null>(null)
  const [error, setError] = useState('')
  const fail = useFail(setError)
  const byStatus = useStats()?.stats?.byStatus
  // Chip lọc nhanh chỉ có nghĩa với đơn đang chạy: khi bật ở chế độ Danh sách thì lấy toàn bộ đơn
  // đang chạy (như Kanban) để lọc, thay vì chỉ lọc 30 đơn của trang hiện tại.
  const quickFilterOn = deadlineOnly || pendingFileOnly
  const useActiveSource = view === 'kanban' || quickFilterOn

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(input.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [input])

  useEffect(() => {
    let alive = true
    if (useActiveSource) {
      listActiveOrders(q)
        .then((d) => alive && (setActiveData(d), setError('')))
        .catch((e: Error) => alive && fail(e))
    } else {
      listOrders({ status, q, page })
        .then((d) => alive && (setData(d), setError('')))
        .catch((e: Error) => alive && fail(e))
    }
    return () => {
      alive = false
    }
  }, [useActiveSource, status, q, page, fail])

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const pick = (s: string) => {
    setStatus(s)
    setPage(1)
  }

  const all = byStatus ? Object.values(byStatus).reduce((a, b) => a + b, 0) : undefined
  const activeCount = byStatus
    ? KANBAN_STATUSES.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0)
    : undefined
  const tabs = [
    { id: '', label: 'Tất cả', n: all },
    { id: 'active', label: 'Đang chạy', n: activeCount },
    ...STATUSES.map((s) => ({ id: s, label: STATUS_LABEL[s], n: byStatus?.[s] })),
  ]

  const filterOpts = { deadlineOnly, pendingFileOnly }
  const filteredActive = activeData ? applyQuickFilters(activeData.orders, filterOpts) : []
  const listFromActive = view === 'list' && quickFilterOn
  const statusFilter = status && status !== 'active' ? status : ''
  const filteredList = listFromActive
    ? activeData
      ? filteredActive.filter((o) => !statusFilter || o.status === statusFilter)
      : []
    : data
      ? data.orders
      : []
  const listLoaded = listFromActive ? activeData !== null : data !== null

  const lead =
    view === 'kanban'
      ? activeData
        ? `${filteredActive.length} đơn đang chạy${q ? ` khớp với "${q}"` : ''}`
        : ' '
      : listFromActive
        ? activeData
          ? `${filteredList.length} đơn khớp bộ lọc${q ? ` và "${q}"` : ''}`
          : ' '
        : data
          ? `${data.total} đơn${q ? ` khớp với "${q}"` : ''}`
          : ' '

  return (
    <div className="space-y-6">
      <PageHeader
        title="Đơn hàng"
        lead={lead}
        aside={<SearchBox value={input} onChange={setInput} />}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Chế độ xem"
          className="inline-flex rounded-[10px] border border-mist bg-fog/60 p-1"
        >
          {(
            [
              { id: 'kanban', label: 'Kanban' },
              { id: 'list', label: 'Danh sách' },
            ] as const
          ).map((m) => {
            const active = view === m.id
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => setView(m.id)}
                className={`rounded-[8px] px-3.5 py-1.5 text-[14px] font-medium transition-colors ${
                  active ? 'bg-paper text-ink shadow-xs' : 'text-slate hover:text-ink'
                }`}
              >
                {m.label}
              </button>
            )
          })}
        </div>

        <div role="group" aria-label="Lọc nhanh" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={deadlineOnly}
            onClick={() => setDeadlineOnly((v) => !v)}
            className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${
              deadlineOnly
                ? 'border-caution bg-caution-tint text-caution'
                : 'border-mist bg-paper text-slate hover:border-ink/40 hover:text-ink'
            }`}
          >
            Sắp / Quá hạn
          </button>
          <button
            type="button"
            aria-pressed={pendingFileOnly}
            onClick={() => setPendingFileOnly((v) => !v)}
            className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${
              pendingFileOnly
                ? 'border-caution bg-caution-tint text-caution'
                : 'border-mist bg-paper text-slate hover:border-ink/40 hover:text-ink'
            }`}
          >
            Chưa có file
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}

      {view === 'kanban' ? (
        <div className="space-y-4">
          {activeData?.truncated && (
            <p
              role="status"
              className="rounded-[10px] bg-caution-tint px-4 py-2.5 text-[14px] text-caution"
            >
              Đang hiển thị 200 đơn gần nhất — dùng ô tìm kiếm hoặc chuyển sang Danh sách để xem đầy đủ.
            </p>
          )}
          {activeData && <KanbanBoard orders={filteredActive} />}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="scroll-quiet -mx-4 overflow-x-auto border-b border-mist px-4 sm:mx-0 sm:px-0">
            <div className="flex min-w-max gap-1" role="group" aria-label="Lọc theo trạng thái">
              {tabs.map((t) => {
                const active = status === t.id
                return (
                  <button
                    key={t.id || 'all'}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pick(t.id)}
                    className={`relative -mb-px flex items-center gap-1.5 border-b-2 px-2.5 pt-2 pb-3 text-[15px] whitespace-nowrap transition-colors ${
                      active ? 'border-solder font-semibold text-ink' : 'border-transparent text-slate hover:text-ink'
                    }`}
                  >
                    {t.label}
                    {t.n !== undefined && (
                      <span
                        className={`tnum rounded-full px-2 text-[13px] font-medium ${
                          active
                            ? 'bg-solder-tint text-solder'
                            : t.id === 'cancelled' && t.n > 0
                              ? 'bg-alert-tint text-alert'
                              : 'bg-fog text-slate'
                        }`}
                      >
                        <span className="sr-only">, </span>
                        {t.n}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <OrderLineHead />
            <ul>
              {filteredList.map((o) => (
                <li key={o.code}>
                  <OrderLine o={o} meta={vnShort(o.createdAt)} />
                </li>
              ))}
            </ul>
            {listFromActive && activeData?.truncated && (
              <p role="status" className="rounded-[10px] bg-caution-tint px-4 py-2.5 text-[14px] text-caution">
                Chỉ lọc trong 200 đơn đang chạy gần nhất — dùng ô tìm kiếm để thu hẹp.
              </p>
            )}
            {listLoaded && filteredList.length === 0 && (
              <p className="py-10 text-center text-[15px] text-slate">Không có đơn nào.</p>
            )}
          </div>

          {!listFromActive && pages > 1 && (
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
      )}
    </div>
  )
}
