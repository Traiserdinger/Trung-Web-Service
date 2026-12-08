import { describe, expect, it } from 'vitest'
import { deadlineInfo, isUnpaidActive } from './deadline.ts'

describe('deadlineInfo', () => {
  // 2026-12-08 01:00 UTC = 2026-12-08 08:00 VN
  const now = new Date('2026-12-08T01:00:00.000Z')

  it('không có dueDate hoặc đơn done/cancelled → null', () => {
    expect(deadlineInfo(null, 'received', now)).toBeNull()
    expect(deadlineInfo(undefined, 'printing', now)).toBeNull()
    expect(deadlineInfo('', 'printing', now)).toBeNull()
    expect(deadlineInfo('2026-12-06', 'done', now)).toBeNull()
    expect(deadlineInfo('2026-12-06', 'cancelled', now)).toBeNull()
    expect(deadlineInfo('invalid', 'received', now)).toBeNull()
  })

  it('quá hạn → tone overdue + Trễ N ngày', () => {
    expect(deadlineInfo('2026-12-06', 'printing', now)).toEqual({ label: 'Trễ 2 ngày', tone: 'overdue' })
    expect(deadlineInfo('2026-12-07', 'received', now)).toEqual({ label: 'Trễ 1 ngày', tone: 'overdue' })
  })

  it('hôm nay và ngày mai → tone soon', () => {
    expect(deadlineInfo('2026-12-08', 'confirmed', now)).toEqual({ label: 'Cần hôm nay', tone: 'soon' })
    expect(deadlineInfo('2026-12-09', 'shipping', now)).toEqual({ label: 'Cần mai', tone: 'soon' })
  })

  it('còn > 1 ngày → tone neutral + Cần dd/MM', () => {
    expect(deadlineInfo('2026-12-12', 'received', now)).toEqual({ label: 'Cần 12/12', tone: 'neutral' })
    expect(deadlineInfo('2027-01-05', 'paid', now)).toEqual({ label: 'Cần 05/01', tone: 'neutral' })
  })

  it('tính ngày hiện tại theo giờ Việt Nam (UTC+7)', () => {
    // 2026-12-08 18:30 UTC = 2026-12-09 01:30 VN
    const lateUtc = new Date('2026-12-08T18:30:00.000Z')
    expect(deadlineInfo('2026-12-08', 'printing', lateUtc)).toEqual({ label: 'Trễ 1 ngày', tone: 'overdue' })
    expect(deadlineInfo('2026-12-09', 'printing', lateUtc)).toEqual({ label: 'Cần hôm nay', tone: 'soon' })
  })
})

describe('isUnpaidActive', () => {
  it('chỉ true khi đơn ở printing/printed/shipping và paidAt null/undefined', () => {
    expect(isUnpaidActive({ status: 'printing', paidAt: null })).toBe(true)
    expect(isUnpaidActive({ status: 'printed', paidAt: undefined })).toBe(true)
    expect(isUnpaidActive({ status: 'shipping', paidAt: null })).toBe(true)
    expect(isUnpaidActive({ status: 'printing', paidAt: '2026-12-08T00:00:00Z' })).toBe(false)
    expect(isUnpaidActive({ status: 'received', paidAt: null })).toBe(false)
    expect(isUnpaidActive({ status: 'paid', paidAt: null })).toBe(false)
    expect(isUnpaidActive({ status: 'confirmed', paidAt: null })).toBe(false)
    expect(isUnpaidActive({ status: 'done', paidAt: null })).toBe(false)
    expect(isUnpaidActive({ status: 'cancelled', paidAt: null })).toBe(false)
  })
})
