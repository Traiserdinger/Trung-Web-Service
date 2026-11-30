import { describe, expect, it } from 'vitest'
import { describeDelivery, isStoreId } from './delivery'

describe('describeDelivery', () => {
  it('nhận tại cửa hàng: nhãn và địa chỉ cửa hàng', () => {
    expect(describeDelivery({ deliveryMethod: 'pickup', pickupStore: 'ba-to', deliveryAddress: null })).toBe(
      'Nhận tại cửa hàng · 267B Ba Tơ, Phường Bình Đông, TP.HCM',
    )
    expect(describeDelivery({ deliveryMethod: 'pickup', pickupStore: 'dinh-hoa', deliveryAddress: null })).toBe(
      'Nhận tại cửa hàng · 26 Đinh Hòa, Phường Phú Định, TP.HCM',
    )
  })
  it('giao hàng và SPX: nhãn và địa chỉ', () => {
    expect(describeDelivery({ deliveryMethod: 'spx', pickupStore: null, deliveryAddress: '12 Lê Lợi' })).toBe('Đặt đơn SPX · 12 Lê Lợi')
  })
  it('địa chỉ nhiều dòng gộp thành một dòng', () => {
    expect(describeDelivery({ deliveryMethod: 'staff', pickupStore: null, deliveryAddress: '12 Lê Lợi\n  Quận 1\r\nTP.HCM' })).toBe(
      'Nhân viên giao hàng · 12 Lê Lợi Quận 1 TP.HCM',
    )
  })
  it('không có địa chỉ thì ghi Chưa có địa chỉ', () => {
    expect(describeDelivery({ deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null })).toBe('Nhân viên giao hàng · Chưa có địa chỉ')
    expect(describeDelivery({ deliveryMethod: 'staff', pickupStore: null, deliveryAddress: '  \n ' })).toBe('Nhân viên giao hàng · Chưa có địa chỉ')
  })
})

describe('isStoreId', () => {
  it('chỉ nhận hai mã cửa hàng', () => {
    expect(isStoreId('ba-to')).toBe(true)
    expect(isStoreId('dinh-hoa')).toBe(true)
    expect(isStoreId('khac')).toBe(false)
    expect(isStoreId(null)).toBe(false)
  })
})
