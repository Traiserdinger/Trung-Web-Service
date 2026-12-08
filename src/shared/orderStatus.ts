// Lý do lịch sử: mã `paid` đã lưu trong DB và gắn với email yêu cầu chuyển khoản (`paymentEmail` gửi khi
// chuyển sang `paid`), nên giữ nguyên nghĩa "Đang thanh toán". Đã xác nhận thu tiền dùng `confirmed`,
// và đã in xong dùng `printed`.
export const STATUSES = [
  'received',
  'paid',
  'confirmed',
  'printing',
  'printed',
  'shipping',
  'done',
  'cancelled',
] as const

export type OrderStatus = (typeof STATUSES)[number]

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Đã nhận đơn',
  paid: 'Đang thanh toán',
  confirmed: 'Đã thanh toán',
  printing: 'Đang in 3D',
  printed: 'Đã in 3D',
  shipping: 'Đang giao hàng',
  done: 'Hoàn tất',
  cancelled: 'Đã huỷ',
}

// 7 bước tiến độ, không có `cancelled`.
export const PROGRESS: OrderStatus[] = [
  'received',
  'paid',
  'confirmed',
  'printing',
  'printed',
  'shipping',
  'done',
]

// Dữ liệu tra cứu công khai: tuyệt đối không có tên, SĐT, email của khách.
export interface TrackView {
  code: string
  createdAt: string
  material: string
  colorName: string
  colorHex: string
  quantity: number
  items: { name: string; quantity: number }[]
  estimateTotal: number | null
  finalTotal: number | null
  /** Đã thu tiền (paid_at khác NULL). Thiếu khoá (Worker bản cũ) thì coi như không biết, hiển thị như trước. */
  paid?: boolean
  status: OrderStatus
  events: { status: OrderStatus; note: string | null; at: string }[]
}

// Hai bước thanh toán: với đơn thu sau, chỉ hiện "đã qua" khi đơn đã được đánh dấu thu tiền.
export const PAYMENT_STEPS: readonly OrderStatus[] = ['paid', 'confirmed']
