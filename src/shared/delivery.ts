// Cách nhận hàng: dùng chung cho trình duyệt và Worker.
import { stores } from '../config/contactConfig'

export type DeliveryMethod = 'pickup' | 'staff' | 'spx'
export type StoreId = 'ba-to' | 'dinh-hoa'

export const DELIVERY_METHODS: readonly DeliveryMethod[] = ['pickup', 'staff', 'spx']

export const DELIVERY_LABEL: Record<DeliveryMethod, string> = {
  pickup: 'Nhận tại cửa hàng',
  staff: 'Nhân viên giao hàng',
  spx: 'Đặt đơn SPX',
}

/** Độ dài tối đa của địa chỉ giao hàng (sau khi cắt khoảng trắng hai đầu) */
export const ADDRESS_MAX = 300

export function isStoreId(v: unknown): v is StoreId {
  return stores.some((s) => s.id === v)
}

/** Một dòng mô tả cách nhận hàng, dùng cho trang admin, phiếu in và tin nhắn báo đơn */
export function describeDelivery(o: {
  deliveryMethod: string
  pickupStore: string | null
  deliveryAddress: string | null
}): string {
  const label = DELIVERY_LABEL[o.deliveryMethod as DeliveryMethod] ?? o.deliveryMethod
  if (o.deliveryMethod === 'pickup') {
    const store = stores.find((s) => s.id === o.pickupStore)
    return `${label} · ${store?.address ?? 'Chưa chọn cửa hàng'}`
  }
  const address = (o.deliveryAddress ?? '').replace(/\s+/g, ' ').trim()
  return `${label} · ${address || 'Chưa có địa chỉ'}`
}
