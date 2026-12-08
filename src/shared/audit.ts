// Lịch sử thay đổi của admin: kiểu dữ liệu và câu mô tả, dùng chung cho worker và trang quản trị.
import { STATUS_LABEL, type OrderStatus } from './orderStatus.ts'

export type AuditAction =
  | 'order.status'
  | 'order.quote'
  | 'order.payment'
  | 'order.schedule'
  | 'order.delete'
  | 'color.create'
  | 'color.update'
  | 'color.reorder'
  | 'spool.create'
  | 'spool.delete'
  | 'calibration.apply'
  | 'calibration.reset'
  | 'order.calibration'

export interface AuditEntry {
  actor: string
  action: AuditAction
  target: string
  detail: Record<string, unknown>
}

// Lấy chuỗi an toàn từ detail (dữ liệu đọc lại từ DB có thể thiếu khoá).
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
const field = (o: unknown, k: string): string =>
  o && typeof o === 'object' ? str((o as Record<string, unknown>)[k]) : ''

// Câu tiếng Việt ngắn, vd. "đổi đơn P3D-301126-AB12 sang Đang in 3D".
export function describeAudit(e: AuditEntry): string {
  const d = e.detail
  switch (e.action) {
    case 'order.status': {
      const to = str(d.to)
      return `đổi đơn ${e.target} sang ${STATUS_LABEL[to as OrderStatus] ?? to}`
    }
    case 'order.quote':
      return `cập nhật giá chốt đơn ${e.target}`
    case 'order.payment':
      // detail: { paid: boolean; before: string | null; after: string | null }
      return d.paid ? `đánh dấu đã thu tiền đơn ${e.target}` : `bỏ đánh dấu đã thu tiền đơn ${e.target}`
    case 'order.schedule':
      return d.after != null
        ? `cập nhật hạn giao đơn ${e.target} (${String(d.after)})`
        : `xoá hạn giao đơn ${e.target}`
    case 'order.delete':
      return `xoá đơn ${e.target}`
    case 'color.create':
      return `thêm màu ${str(d.name)}`
    case 'color.update':
      return `sửa màu ${field(d.before, 'name') || field(d.after, 'name')}`
    case 'color.reorder':
      return `đổi thứ tự màu ${field(d.a, 'name')} và ${field(d.b, 'name')}`
    case 'spool.create':
      return `nhập cuộn nhựa ${String(d.colorName ?? '')} (${Number(d.priceVnd ?? 0).toLocaleString('vi-VN')}đ)`
    case 'spool.delete':
      return `xoá bản ghi cuộn nhựa ${String(d.colorName ?? e.target)}`
    case 'calibration.apply':
      return `áp hệ số hiệu chỉnh ${String(d.material ?? '')} (gram ×${String(d.gramsFactor ?? '')}, giờ ×${String(d.hoursFactor ?? '')})`
    case 'calibration.reset':
      return `đặt lại hệ số hiệu chỉnh ${String(d.material ?? '')} về mặc định`
    case 'order.calibration':
      return d.excluded
        ? `loại đơn ${e.target} khỏi mẫu hiệu chỉnh`
        : `đưa đơn ${e.target} lại vào mẫu hiệu chỉnh`
    default:
      return `${str(e.action)} ${e.target}`
  }
}
