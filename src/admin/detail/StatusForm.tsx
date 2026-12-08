import { useState } from 'react'
import { STATUS_LABEL, STATUSES, type OrderStatus } from '../../shared/orderStatus.ts'
import { formatVnd } from '../../utils/format.ts'
import type { FinalQuoteInput, OrderRow } from '../adminApi.ts'
import { alertCls, btnSolder, inputCls, sectionTitle } from '../ui/styles.ts'
import { formatHoursInput, parseVnDecimal, parseVndTotal, prefillQuote, validateHours, validateQuote, type QuoteDraft } from './quoteForm.ts'

/** Nhóm 4 ô nhập thông số chốt dùng chung cho StatusForm và OrderFacts. */
export function QuoteFields({ draft, onChange }: { draft: QuoteDraft; onChange: (next: QuoteDraft) => void }) {
  const parsedTotal = parseVndTotal(draft.total)
  const parsedGrams = parseVnDecimal(draft.grams)
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="block">
          <span className="text-[13px] font-semibold">Tổng tiền (VNĐ)</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="vd: 150.000"
            value={draft.total}
            onChange={(e) => onChange({ ...draft, total: e.target.value })}
            className={`${inputCls} tnum mt-1`}
          />
        </label>
        {parsedTotal !== null && parsedTotal >= 1000 && (
          <p className="tnum mt-1 text-[12px] text-slate">= {formatVnd(parsedTotal)}</p>
        )}
      </div>
      <div>
        <label className="block">
          <span className="text-[13px] font-semibold">Số gram nhựa (g)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="vd: 42,5"
            value={draft.grams}
            onChange={(e) => onChange({ ...draft, grams: e.target.value })}
            className={`${inputCls} tnum mt-1`}
          />
        </label>
        {parsedGrams !== null && parsedGrams > 0 && (
          <p className="tnum mt-1 text-[12px] text-slate">= {parsedGrams.toLocaleString('vi-VN')}g</p>
        )}
      </div>
      <label className="block">
        <span className="text-[13px] font-semibold">Số giờ in (giờ)</span>
        <input
          type="text"
          inputMode="decimal"
          placeholder="vd: 2,5"
          value={draft.hours}
          onChange={(e) => onChange({ ...draft, hours: e.target.value })}
          className={`${inputCls} tnum mt-1`}
        />
      </label>
      <label className="block">
        <span className="text-[13px] font-semibold">Loại nhựa + màu</span>
        <input
          type="text"
          maxLength={120}
          value={draft.materialColor}
          onChange={(e) => onChange({ ...draft, materialColor: e.target.value })}
          className={`${inputCls} mt-1`}
        />
      </label>
    </div>
  )
}

interface Props {
  order: OrderRow
  /** Trả true nếu lưu được (để xoá ô ghi chú) */
  onSubmit: (
    status: OrderStatus,
    note: string,
    opts: { sendEmail: boolean; quote?: FinalQuoteInput; hours?: number; markPaid?: boolean },
  ) => Promise<boolean>
}

export function StatusForm({ order, onSubmit }: Props) {
  const hasEmail = Boolean(order.customerEmail?.trim())
  const hasExistingHours = order.finalHours != null && order.finalHours > 0
  const [status, setStatus] = useState<OrderStatus>(order.status)
  const [note, setNote] = useState('')
  const [sendEmail, setSendEmail] = useState(false)
  const [markPaid, setMarkPaid] = useState(false)
  const quoteKey = `${order.finalTotal ?? ''}|${order.finalGrams ?? ''}|${order.finalHours ?? ''}|${order.finalMaterialColor ?? ''}`
  const [prevQuoteKey, setPrevQuoteKey] = useState(quoteKey)
  const [quote, setQuote] = useState<QuoteDraft>(() => prefillQuote(order))
  const [printHours, setPrintHours] = useState(() => formatHoursInput(order.finalHours))
  const [hoursDirty, setHoursDirty] = useState(false)
  if (quoteKey !== prevQuoteKey) {
    setPrevQuoteKey(quoteKey)
    setQuote(prefillQuote(order))
    setPrintHours(formatHoursInput(order.finalHours))
    setHoursDirty(false)
  }
  const [validationError, setValidationError] = useState('')
  const [busy, setBusy] = useState(false)

  const canMarkPaid = (status === 'shipping' || status === 'done') && !order.paidAt

  function handleStatusChange(nextStatus: OrderStatus) {
    setStatus(nextStatus)
    setSendEmail(hasEmail && nextStatus !== order.status)
    setMarkPaid(false)
    if (nextStatus === 'paid') setQuote(prefillQuote(order))
    if (nextStatus === 'printing') {
      setPrintHours(formatHoursInput(order.finalHours))
      setHoursDirty(false)
    }
    setValidationError('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError('')
    let parsedQuote: FinalQuoteInput | undefined
    if (status === 'paid') {
      const check = validateQuote(quote)
      if (!check.ok) {
        setValidationError(check.error)
        return
      }
      parsedQuote = check.value
    }
    let parsedHours: number | undefined
    if (status === 'printing' && (!hasExistingHours || hoursDirty)) {
      const check = validateHours(printHours)
      if (!check.ok) {
        setValidationError(check.error)
        return
      }
      parsedHours = check.value
    }
    setBusy(true)
    try {
      const opts: { sendEmail: boolean; quote?: FinalQuoteInput; hours?: number; markPaid?: boolean } = {
        sendEmail: hasEmail ? sendEmail : false,
      }
      if (parsedQuote) opts.quote = parsedQuote
      if (parsedHours !== undefined) opts.hours = parsedHours
      if (canMarkPaid && markPaid) opts.markPaid = true
      if (await onSubmit(status, note.trim(), opts)) {
        setNote('')
        setSendEmail(false)
        setMarkPaid(false)
        setHoursDirty(false)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-[16px] bg-paper p-5 ring-1 ring-mist">
      <h2 className={sectionTitle}>Đổi trạng thái</h2>
      <label className="block">
        <span className="text-[14px] font-semibold">Trạng thái mới</span>
        <select
          value={status}
          onChange={(e) => handleStatusChange(e.target.value as OrderStatus)}
          className={`${inputCls} mt-1.5 appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10`}
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235b6661' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='m6 9.5 6 6 6-6'/%3E%3C/svg%3E\")",
          }}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {status === 'paid' && (
        <div className="space-y-3 rounded-[12px] bg-fog p-4 ring-1 ring-mist">
          <p className="text-[14px] font-semibold">Thông số chốt báo giá</p>
          <QuoteFields draft={quote} onChange={setQuote} />
        </div>
      )}
      {status === 'printing' && (
        <div className="space-y-2 rounded-[12px] bg-fog p-4 ring-1 ring-mist">
          <label className="block">
            <span className="text-[13px] font-semibold">Số giờ in (giờ)</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="vd: 2,5"
              required={!hasExistingHours}
              value={printHours}
              onChange={(e) => {
                setPrintHours(e.target.value)
                setHoursDirty(true)
              }}
              className={`${inputCls} tnum mt-1`}
            />
          </label>
          <p className="text-[12px] text-slate">
            {hasExistingHours
              ? 'Đã điền theo số giờ chốt trước đó; chỉ sửa nếu thay đổi.'
              : 'Bắt buộc nhập số giờ in để ước tính thời điểm in xong.'}
          </p>
        </div>
      )}
      {canMarkPaid && (
        <label className="flex items-center gap-2.5 text-[14px]">
          <input
            type="checkbox"
            checked={markPaid}
            onChange={(e) => setMarkPaid(e.target.checked)}
            className="h-4 w-4 rounded border-mist accent-solder"
          />
          <span>Đã thu tiền</span>
        </label>
      )}
      <label className="block">
        <span className="text-[14px] font-semibold">Ghi chú</span>
        <textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} className={`${inputCls} mt-1.5 resize-y`} />
      </label>
      <p className="text-[13px] text-slate">Ghi chú này khách sẽ thấy trên trang tra cứu và trong email.</p>
      {hasEmail ? (
        <label className="flex items-center gap-2.5 text-[14px]">
          <input
            type="checkbox"
            checked={sendEmail}
            onChange={(e) => setSendEmail(e.target.checked)}
            className="h-4 w-4 rounded border-mist accent-solder"
          />
          <span>Gửi email cho khách ({order.customerEmail})</span>
        </label>
      ) : (
        <p className="text-[13px] text-slate">Đơn này không có email khách — chỉ lưu hệ thống.</p>
      )}
      {validationError && (
        <p role="alert" className={alertCls}>
          {validationError}
        </p>
      )}
      <button type="submit" disabled={busy} className={`${btnSolder} w-full sm:w-auto`}>
        {busy ? 'Đang lưu…' : 'Cập nhật'}
      </button>
    </form>
  )
}
