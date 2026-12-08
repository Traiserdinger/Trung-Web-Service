import { useState, type ReactNode } from 'react'
import { describeDelivery } from '../../shared/delivery.ts'
import { formatDuration, formatVnd } from '../../utils/format.ts'
import type { FinalQuoteInput, OrderRow } from '../adminApi.ts'
import { fileSize, num, parseObj, vnDateTime, vnNum } from '../format.ts'
import { ColorDot } from '../ui/Badges.tsx'
import { alertCls, btnQuiet, btnSolder, inputCls, sectionTitle } from '../ui/styles.ts'
import { prefillQuote, validateQuote, type QuoteDraft } from './quoteForm.ts'
import { QuoteFields } from './StatusForm.tsx'

interface Row {
  k: string
  v: ReactNode
}
const r = (k: string, v: ReactNode): Row => ({ k, v })

function Block({ title, action, rows, extra }: { title: string; action?: ReactNode; rows: Row[]; extra?: ReactNode }) {
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={sectionTitle}>{title}</h2>
        {action}
      </div>
      {extra}
      <dl className="mt-3 border-t border-mist">
        {rows.map(({ k, v }) => (
          <div key={k} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] gap-x-4 border-b border-mist py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <dt className="text-[14px] text-slate">{k}</dt>
            <dd className="text-[15px] break-words whitespace-pre-wrap">{v === null || v === '' || v === undefined ? '—' : v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function reasons(s: string | null): string | null {
  if (!s) return null
  try {
    const v: unknown = JSON.parse(s)
    return Array.isArray(v) ? v.join('\n') || null : s
  } catch {
    return s
  }
}

const mm = (v: unknown) => (num(v) === null ? '?' : String(Math.round(num(v)!)))

function printRows(o: OrderRow): Row[] {
  const s = parseObj(o.settings)
  const d = parseObj(o.dims)
  const est = parseObj(o.estimate)
  const hasFinal = o.finalTotal != null
  const rows: Row[] = []
  if (s) {
    rows.push(r('Nhựa', typeof s.material === 'string' ? s.material : null))
    rows.push(r('Lớp, infill, tường', `${num(s.layerHeight) === null ? '?' : vnNum(num(s.layerHeight)!, 2)} mm, ${num(s.infillPercent) ?? '?'}%, ${num(s.wallLoops) ?? '?'} tường`))
    rows.push(r('Support', s.support ? 'Có' : 'Không'))
    rows.push(r('Số lượng', <span className="tnum">{num(s.quantity) ?? '?'}</span>))
  } else rows.push(r('Cài đặt in', o.settings))
  rows.push(r('Kích thước', d ? <span className="tnum">{`${mm(d.length)} × ${mm(d.width)} × ${mm(d.height)} mm`}</span> : o.dims))
  if (o.volume !== null) rows.push(r('Thể tích', <span className="tnum">{vnNum(o.volume / 1000)} cm³</span>))
  if (o.surfaceArea !== null) rows.push(r('Diện tích bề mặt', <span className="tnum">{vnNum(o.surfaceArea / 100)} cm²</span>))
  if (o.scale !== null && o.scale !== 1) rows.push(r('Tỉ lệ', <span className="tnum">Nhân {vnNum(o.scale, 3)} (file gốc tính bằng inch)</span>))
  const estLabel = hasFinal ? 'Tạm tính ban đầu' : 'Tạm tính'
  if (est) {
    const g = num(est.grams)
    const t = num(est.timeSec)
    if (g !== null || t !== null)
      rows.push(r('Nhựa và giờ máy', <span className="tnum">{[g !== null && `${vnNum(g)} g`, t !== null && formatDuration(t)].filter(Boolean).join(', ')}</span>))
    const total = num(est.total)
    rows.push(r(
      estLabel,
      total === null ? o.estimate : hasFinal ? (
        <span className="tnum">{formatVnd(total)}</span>
      ) : (
        <span className="tnum font-display text-[21px] font-bold tracking-[-0.02em]">{formatVnd(total)}</span>
      ),
    ))
  } else if (o.estimate) rows.push(r(estLabel, o.estimate))
  return rows
}

function QuoteInlineForm({
  o,
  onSave,
  onCancel,
}: {
  o: OrderRow
  onSave: (body: FinalQuoteInput & { note?: string; sendEmail: boolean }) => Promise<boolean>
  onCancel: () => void
}) {
  const hasEmail = Boolean(o.customerEmail?.trim())
  const [draft, setDraft] = useState<QuoteDraft>(() => prefillQuote(o))
  const [note, setNote] = useState('')
  const [sendEmail, setSendEmail] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const check = validateQuote(draft)
    if (!check.ok) {
      setError(check.error)
      return
    }
    setBusy(true)
    try {
      const trimmedNote = note.trim()
      const ok = await onSave({
        ...check.value,
        note: trimmedNote || undefined,
        sendEmail: hasEmail ? sendEmail : false,
      })
      if (ok) onCancel()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-3 rounded-[14px] bg-paper p-4 ring-1 ring-mist">
      <QuoteFields draft={draft} onChange={setDraft} />
      <label className="block">
        <span className="text-[13px] font-semibold">Ghi chú (tuỳ chọn)</span>
        <input
          type="text"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={`${inputCls} mt-1`}
        />
      </label>
      {hasEmail ? (
        <label className="flex items-center gap-2.5 text-[14px]">
          <input
            type="checkbox"
            checked={sendEmail}
            onChange={(e) => setSendEmail(e.target.checked)}
            className="h-4 w-4 rounded border-mist accent-solder"
          />
          <span>Gửi lại email yêu cầu thanh toán cho khách ({o.customerEmail})</span>
        </label>
      ) : (
        <p className="text-[13px] text-slate">Đơn này không có email khách — chỉ lưu hệ thống.</p>
      )}
      {error && (
        <p role="alert" className={alertCls}>
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={btnSolder}>
          {busy ? 'Đang lưu…' : 'Lưu'}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={btnQuiet}>
          Huỷ
        </button>
      </div>
    </form>
  )
}

function ScheduleControl({
  dueDate,
  onSave,
}: {
  dueDate: string | null | undefined
  onSave: (dueDate: string | null) => Promise<boolean>
}) {
  const current = dueDate ?? ''
  const [draft, setDraft] = useState(current)
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      await onSave(draft || null)
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setBusy(true)
    try {
      const ok = await onSave(null)
      if (ok) setDraft('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="date"
        aria-label="Ngày khách cần"
        value={draft}
        disabled={busy}
        onChange={(e) => setDraft(e.target.value)}
        className={`${inputCls} tnum w-auto min-w-[155px] py-1.5 text-[14px]`}
      />
      <button
        type="button"
        aria-label="Lưu hạn giao"
        disabled={busy || draft === current}
        onClick={save}
        className={`${btnSolder} px-3 py-1.5 text-[13px]`}
      >
        {busy ? 'Đang lưu…' : 'Lưu'}
      </button>
      {current && (
        <button
          type="button"
          aria-label="Xoá hạn giao"
          disabled={busy}
          onClick={clear}
          className={`${btnQuiet} px-3 py-1.5 text-[13px]`}
        >
          Xoá
        </button>
      )}
    </div>
  )
}

export function OrderFacts({
  o,
  onUpdateQuote,
  onUpdateSchedule,
}: {
  o: OrderRow
  onUpdateQuote?: (body: FinalQuoteInput & { note?: string; sendEmail: boolean }) => Promise<boolean>
  onUpdateSchedule?: (dueDate: string | null) => Promise<boolean>
}) {
  const [editingQuote, setEditingQuote] = useState(false)
  const hasFinal = o.finalTotal != null
  const drive = o.driveUrl?.startsWith('https://') ? (
    <a href={o.driveUrl} target="_blank" rel="noopener noreferrer" className="break-all text-solder underline underline-offset-2">
      {o.driveUrl}
    </a>
  ) : (
    o.driveUrl
  )
  return (
    <div className="space-y-10">
      {hasFinal && (
        <Block
          title="Thông số chốt"
          action={
            onUpdateQuote && !editingQuote ? (
              <button type="button" onClick={() => setEditingQuote(true)} className={`${btnQuiet} px-3 py-1.5 text-[13px]`}>
                Sửa thông số chốt
              </button>
            ) : undefined
          }
          extra={
            editingQuote && onUpdateQuote ? (
              <QuoteInlineForm o={o} onSave={onUpdateQuote} onCancel={() => setEditingQuote(false)} />
            ) : undefined
          }
          rows={[
            r(
              'Tổng tiền chốt',
              <span className="tnum font-display text-[21px] font-bold tracking-[-0.02em]">{formatVnd(o.finalTotal!)}</span>,
            ),
            r('Số gram thực tế', o.finalGrams != null ? <span className="tnum">{vnNum(o.finalGrams)} g</span> : null),
            r('Thời gian in thực tế', o.finalHours != null ? <span className="tnum">{vnNum(o.finalHours, 2)} giờ</span> : null),
            r('Loại nhựa + màu', o.finalMaterialColor ?? null),
          ]}
        />
      )}
      <Block
        title="Khách hàng"
        rows={[
          r('Tên', o.customerName),
          r('SĐT', <a href={`tel:${o.customerPhone}`} className="tnum text-solder hover:underline">{o.customerPhone}</a>),
          r('Email', o.customerEmail),
          r('Nhận hàng', describeDelivery(o)),
          r('Ghi chú của khách', o.customerNote),
          ...(o.orderType === 'consult' ? [r('Lý do tư vấn', reasons(o.consultReasons))] : []),
          ...(onUpdateSchedule
            ? [
                r(
                  'Ngày khách cần (Deadline)',
                  <ScheduleControl key={o.dueDate ?? ''} dueDate={o.dueDate} onSave={onUpdateSchedule} />,
                ),
              ]
            : []),
          r('Ngày tạo', <span className="tnum">{vnDateTime(o.createdAt)}</span>),
        ]}
      />
      <Block
        title="Thông số in"
        action={
          !hasFinal && onUpdateQuote && !editingQuote ? (
            <button type="button" onClick={() => setEditingQuote(true)} className={`${btnQuiet} px-3 py-1.5 text-[13px]`}>
              Nhập thông số chốt
            </button>
          ) : undefined
        }
        extra={
          !hasFinal && editingQuote && onUpdateQuote ? (
            <QuoteInlineForm o={o} onSave={onUpdateQuote} onCancel={() => setEditingQuote(false)} />
          ) : undefined
        }
        rows={[
          r('Màu', o.colorName ? <span className="inline-flex items-center gap-2"><ColorDot hex={o.colorHex} />{o.colorName}<span className="tnum text-[13px] text-slate">{o.colorHex}</span></span> : null),
          ...printRows(o),
        ]}
      />
      <Block
        title="File và Drive"
        rows={[
          r('Tên file', o.fileName),
          r('Dung lượng', o.fileSize !== null ? <span className="tnum">{fileSize(o.fileSize)}</span> : null),
          r('Cách gửi file', o.fileDelivery === 'zalo' ? 'Khách gửi qua Zalo' : o.fileDelivery === 'drive' ? 'Tải lên Drive' : o.fileDelivery),
          r('Trạng thái file', o.fileStatus === 'pending' ? 'Chưa có file' : o.fileStatus === 'saved' ? 'Đã lưu' : o.fileStatus),
          r('Link Drive', drive),
        ]}
      />
    </div>
  )
}
