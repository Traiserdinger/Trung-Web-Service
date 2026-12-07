// Dựng nội dung email yêu cầu thanh toán (HTML + VietQR động và bản chữ thuần).

import { bankConfig, contactConfig } from '../../src/config/contactConfig.ts'
import { formatVnd } from '../../src/utils/format.ts'
import type { FinalQuote, OrderRow } from '../shared/orderRepo.ts'

const gramsFmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Tạo URL ảnh mã VietQR động theo cấu hình ngân hàng và mã đơn. */
export function vietQrUrl(amount: number, orderCode: string): string {
  const rounded = Math.round(amount)
  return (
    `https://img.vietqr.io/image/${bankConfig.bankId}-${bankConfig.accountNo}-compact2.png` +
    `?amount=${rounded}&addInfo=${encodeURIComponent(orderCode)}&accountName=${encodeURIComponent(bankConfig.accountName)}`
  )
}

/** Định dạng số giờ kiểu Việt, vd: 2 -> "2 giờ", 2.5 -> "2,5 giờ (2 giờ 30 phút)". */
export function formatHoursVi(hours: number): string {
  const safe = Number.isFinite(hours) && hours > 0 ? hours : 0
  if (safe === 0) return '0 giờ'
  if (Number.isInteger(safe)) return `${safe} giờ`
  const totalMin = Math.round(safe * 60)
  if (totalMin === 0) return '1 phút'
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (m === 0) return `${h} giờ`
  const dec = String(Number(safe.toFixed(2))).replace('.', ',')
  const detail = h === 0 ? `${m} phút` : `${h} giờ ${m} phút`
  return `${dec} giờ (${detail})`
}

function quoteRowHtml(label: string, valueHtml: string, isLast = false): string {
  const border = isLast ? '' : 'border-bottom:1px solid #e3e7e4;'
  return (
    `<tr>` +
    `<td style="padding:10px 12px;${border}color:#5b6661;font-size:14px;width:44%;vertical-align:top;">${escapeHtml(label)}</td>` +
    `<td style="padding:10px 12px;${border}color:#1b2420;font-size:14px;font-weight:600;text-align:right;vertical-align:top;">${valueHtml}</td>` +
    `</tr>`
  )
}

function bankRowHtml(label: string, value: string, emphasize = false, isLast = false): string {
  const border = isLast ? '' : 'border-bottom:1px solid #e3e7e4;'
  const weight = emphasize ? 'font-weight:700;color:#00502f;' : 'font-weight:600;color:#1b2420;'
  return (
    `<tr>` +
    `<td style="padding:8px 0;${border}color:#5b6661;font-size:14px;width:44%;vertical-align:top;">${escapeHtml(label)}</td>` +
    `<td style="padding:8px 0;${border}${weight}font-size:14px;text-align:right;vertical-align:top;">${escapeHtml(value)}</td>` +
    `</tr>`
  )
}

/** Tạo email yêu cầu thanh toán đơn in 3D gồm bản plain text và HTML kèm VietQR động. */
export function paymentEmail(
  order: Pick<OrderRow, 'code' | 'customerName' | 'customerEmail'>,
  quote: FinalQuote,
  note: string | null,
  siteUrl: string,
): { to: string | null; subject: string; text: string; html: string } {
  const totalText = formatVnd(quote.total)
  const gramsText = `${gramsFmt.format(quote.grams)} g`
  const hoursText = formatHoursVi(quote.hours)
  const trimmedNote = note?.trim() ? note.trim() : null
  const trackUrl = `${siteUrl.replace(/\/+$/, '')}/tra-cuu?ma=${encodeURIComponent(order.code)}`
  const qrUrl = vietQrUrl(quote.total, order.code)

  const textLines = [
    `Chào ${order.customerName},`,
    '',
    `Đơn ${order.code} của bạn đã được chốt thông số và sẵn sàng thanh toán:`,
    `- Thành tiền: ${totalText}`,
    `- Khối lượng nhựa: ${gramsText}`,
    `- Thời gian in: ${hoursText}`,
    `- Vật liệu & màu: ${quote.materialColor}`,
  ]
  if (trimmedNote) {
    textLines.push('', `Ghi chú: ${trimmedNote}`)
  }
  textLines.push(
    '',
    'Thông tin chuyển khoản:',
    `- Ngân hàng: ${bankConfig.bankName}`,
    `- Số tài khoản: ${bankConfig.accountNo}`,
    `- Chủ tài khoản: ${bankConfig.accountName}`,
    `- Số tiền: ${totalText}`,
    `- Nội dung chuyển khoản: ${order.code}`,
    '',
    'Sau khi nhận được thanh toán, mình sẽ tiến hành in ngay.',
    '',
    `Xem tiến độ đơn: ${trackUrl}`,
    `Liên hệ Zalo: ${contactConfig.phone}`,
  )

  const noteBlockHtml = trimmedNote
    ? `<tr><td style="padding:0 24px 20px;">` +
      `<div style="background-color:#fdf4dc;border:1px solid #f0dfb0;border-radius:8px;padding:12px 14px;font-size:14px;line-height:1.5;color:#1b2420;">` +
      `<strong style="color:#8a5a00;">Ghi chú:</strong> ${escapeHtml(trimmedNote).replace(/\r?\n/g, '<br>')}` +
      `</div></td></tr>`
    : ''

  const html =
    `<!DOCTYPE html>` +
    `<html lang="vi">` +
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>` +
    `<body style="margin:0;padding:0;background-color:#f7f8f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2420;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f7f8f6;padding:24px 12px;">` +
    `<tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e3e7e4;border-radius:10px;overflow:hidden;">` +
    // Header thương hiệu
    `<tr><td style="background-color:#00502f;padding:20px 24px;color:#ffffff;">` +
    `<div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">In 3D Trung</div>` +
    `<div style="font-size:20px;font-weight:700;margin-top:4px;">Yêu cầu thanh toán đơn ${escapeHtml(order.code)}</div>` +
    `</td></tr>` +
    // Lời chào
    `<tr><td style="padding:24px 24px 16px;font-size:15px;line-height:1.6;">` +
    `<p style="margin:0 0 10px;">Chào <strong>${escapeHtml(order.customerName)}</strong>,</p>` +
    `<p style="margin:0;color:#414b46;">Đơn hàng <strong>${escapeHtml(order.code)}</strong> của bạn đã được kiểm tra và chốt thông số in thực tế như bên dưới.</p>` +
    `</td></tr>` +
    // Bảng 4 thông số chốt
    `<tr><td style="padding:0 24px 20px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e3e7e4;border-radius:8px;border-collapse:separate;background-color:#f7f8f6;">` +
    quoteRowHtml('Thành tiền', `<span style="color:#00502f;font-size:16px;font-weight:700;">${escapeHtml(totalText)}</span>`) +
    quoteRowHtml('Khối lượng nhựa', escapeHtml(gramsText)) +
    quoteRowHtml('Thời gian in', escapeHtml(hoursText)) +
    quoteRowHtml('Vật liệu & màu', escapeHtml(quote.materialColor), true) +
    `</table>` +
    `</td></tr>` +
    // Ghi chú (nếu có)
    noteBlockHtml +
    // Khối VietQR + thông tin STK
    `<tr><td style="padding:0 24px 20px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #d5e5dc;border-radius:8px;background-color:#ffffff;">` +
    `<tr><td style="padding:16px 18px 8px;font-size:15px;font-weight:700;color:#00502f;">Thông tin chuyển khoản</td></tr>` +
    `<tr><td align="center" style="padding:8px 18px 14px;">` +
    `<img src="${escapeHtml(qrUrl)}" alt="Mã VietQR thanh toán đơn ${escapeHtml(order.code)}" width="240" style="display:block;width:240px;max-width:100%;height:auto;margin:0 auto;border:1px solid #e3e7e4;border-radius:8px;" />` +
    `</td></tr>` +
    `<tr><td style="padding:0 18px 14px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    bankRowHtml('Ngân hàng', bankConfig.bankName) +
    bankRowHtml('Số tài khoản', bankConfig.accountNo, true) +
    bankRowHtml('Chủ tài khoản', bankConfig.accountName) +
    bankRowHtml('Số tiền', totalText, true) +
    bankRowHtml('Nội dung CK', order.code, true, true) +
    `</table>` +
    `</td></tr>` +
    `</table>` +
    `</td></tr>` +
    // Lời nhắc + nút tra cứu
    `<tr><td style="padding:0 24px 24px;font-size:14px;line-height:1.6;color:#1b2420;">` +
    `<div style="background-color:#e4f1ea;border-radius:8px;padding:12px 14px;margin-bottom:16px;color:#00502f;font-weight:600;">` +
    `Sau khi nhận được thanh toán, mình sẽ tiến hành in ngay.` +
    `</div>` +
    `<p style="margin:0 0 12px;">Xem tiến độ đơn hàng bất kỳ lúc nào tại:<br>` +
    `<a href="${escapeHtml(trackUrl)}" style="color:#00502f;font-weight:600;word-break:break-all;">${escapeHtml(trackUrl)}</a></p>` +
    `<p style="margin:0;color:#5b6661;font-size:13px;">Cần hỗ trợ thêm? Nhắn Zalo <a href="${escapeHtml(contactConfig.zaloUrl)}" style="color:#00502f;font-weight:600;text-decoration:none;">${escapeHtml(contactConfig.phone)}</a>.</p>` +
    `</td></tr>` +
    `</table>` +
    `</td></tr>` +
    `</table>` +
    `</body>` +
    `</html>`

  return {
    to: order.customerEmail,
    subject: `[In 3D Trung] Yêu cầu thanh toán đơn ${order.code}`,
    text: textLines.join('\n'),
    html,
  }
}
