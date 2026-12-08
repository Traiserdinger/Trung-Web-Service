import { useState } from 'react'
import type { OrderStatus } from '../../shared/orderStatus.ts'
import type { OrderRow } from '../adminApi.ts'
import { vnShort } from '../format.ts'
import { btnQuiet, btnSolder, sectionTitle } from '../ui/styles.ts'

const CAN_MARK_PAID = new Set<OrderStatus>(['printing', 'printed', 'shipping', 'done'])

export function PaymentBlock({
  order,
  onChange,
}: {
  order: OrderRow
  onChange: (paid: boolean) => Promise<boolean>
}) {
  const [busy, setBusy] = useState(false)
  const isPaid = Boolean(order.paidAt)
  const canEdit = isPaid ? order.status !== 'cancelled' : CAN_MARK_PAID.has(order.status)

  async function toggle(paid: boolean) {
    if (!paid && !window.confirm('Bỏ đánh dấu đã thu tiền cho đơn này?')) return
    setBusy(true)
    try {
      await onChange(paid)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={sectionTitle}>Thanh toán</h2>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-y border-mist py-3">
        <p className="tnum flex items-center gap-2 text-[15px]">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${isPaid ? 'bg-solder' : 'bg-enig'}`}
          />
          {isPaid ? `Đã thu tiền lúc ${vnShort(order.paidAt!)}` : 'Chưa thu tiền'}
        </p>
        {canEdit && (
          <button
            type="button"
            disabled={busy}
            onClick={() => toggle(!isPaid)}
            className={isPaid ? `${btnQuiet} px-3 py-1.5 text-[13px]` : `${btnSolder} px-3.5 py-1.5 text-[13px]`}
          >
            {busy ? 'Đang lưu…' : isPaid ? 'Bỏ đánh dấu' : 'Đánh dấu đã thu tiền'}
          </button>
        )}
      </div>
    </section>
  )
}
