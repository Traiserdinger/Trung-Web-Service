import { STATUS_LABEL, type OrderStatus } from '../../shared/orderStatus.ts'
import { formatVnd } from '../../utils/format.ts'
import type { OrderListItem } from '../adminApi.ts'
import { vnNum } from '../format.ts'
import { orderHref } from '../route.ts'
import { ColorDot, DeadlineBadge, FileBadge, StatusDot, UnpaidBadge } from '../ui/Badges.tsx'
import { HScroll } from '../ui/HScroll.tsx'
import { deadlineInfo, isUnpaidActive, KANBAN_STATUSES } from './deadline.ts'

export function KanbanBoard({ orders }: { orders: OrderListItem[] }) {
  const grouped = new Map<OrderStatus, OrderListItem[]>(KANBAN_STATUSES.map((s) => [s, []]))
  for (const o of orders) {
    grouped.get(o.status)?.push(o)
  }

  return (
    <HScroll className="-mx-4 sm:mx-0" innerClassName="flex gap-3.5 px-4 sm:px-0" stepPx={520}>
      {KANBAN_STATUSES.map((status) => {
        const list = grouped.get(status) ?? []
        return (
          <section
            key={status}
            aria-label={STATUS_LABEL[status]}
            className="flex w-[256px] min-w-[244px] shrink-0 flex-col rounded-[12px] border border-mist/80 bg-fog/50 p-3"
          >
            <header className="mb-3 flex items-center justify-between gap-2 px-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <StatusDot status={status} className="h-2 w-2" />
                <h2 className="truncate text-[14px] font-semibold text-ink">{STATUS_LABEL[status]}</h2>
              </div>
              <span className="tnum shrink-0 rounded-full bg-paper px-2 py-0.5 text-[12px] font-medium text-slate ring-1 ring-inset ring-mist/80">
                {list.length}
              </span>
            </header>

            {list.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-slate/80">Trống</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {list.map((o) => {
                  const price = o.finalTotal ?? o.estimateTotal ?? null
                  const deadline = deadlineInfo(o.dueDate, o.status)
                  const unpaid = isUnpaidActive(o)
                  const pendingFile = o.fileStatus === 'pending'
                  const hasBadges = Boolean(deadline || unpaid || pendingFile)
                  return (
                    <li key={o.code}>
                      <a
                        href={orderHref(o.code)}
                        className="block rounded-[10px] border border-mist/90 bg-paper p-3 shadow-raised transition-colors hover:border-ink/35 hover:bg-paper focus-visible:border-solder focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-solder/25"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="tnum truncate text-[14px] font-semibold text-ink">{o.code}</span>
                          {o.finalHours != null && o.finalHours > 0 && (
                            <span className="tnum shrink-0 rounded-full bg-fog px-2 py-0.5 text-[12px] font-medium text-slate">
                              ⏱ {vnNum(o.finalHours, 2)}h
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-[14px] text-ink">{o.customerName}</p>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate">
                          <ColorDot hex={o.colorHex} className="h-3 w-3" />
                          <span className="truncate">{o.colorName ?? 'Chưa chọn'}</span>
                          {price != null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tnum shrink-0 font-medium text-ink">{formatVnd(price)}</span>
                            </>
                          )}
                        </div>
                        {hasBadges && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {deadline && <DeadlineBadge info={deadline} />}
                            {pendingFile && <FileBadge />}
                            {unpaid && <UnpaidBadge />}
                          </div>
                        )}
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </HScroll>
  )
}
