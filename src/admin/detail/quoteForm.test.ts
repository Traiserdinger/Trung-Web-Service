import { describe, expect, it } from 'vitest'
import { parseVnDecimal, prefillQuote, validateQuote } from './quoteForm.ts'
import type { OrderRow } from '../adminApi.ts'

describe('parseVnDecimal', () => {
  it.each([
    ['42,5', 42.5],
    ['42.5', 42.5],
    ['1500', 1500],
    ['1.500', 1500],
    ['1 500', 1500],
    ['12.345,6', 12345.6],
    ['100.000', 100000],
  ])('%s → %d', (raw, expected) => expect(parseVnDecimal(raw)).toBe(expected))

  it.each(['', 'abc', '1.2.3', '1,500,000', '-5'])('%s → null', (raw) => expect(parseVnDecimal(raw)).toBeNull())
})

describe('validateQuote – gram nhựa', () => {
  const base = { total: '375000', hours: '2,5', materialColor: 'PETG - Đen' }

  it('chấp nhận trên 100g, kể cả viết kiểu Việt có dấu chấm hàng nghìn', () => {
    for (const [grams, value] of [['250', 250], ['1.500', 1500], ['1.234,5', 1234.5], ['100.000', 100000]] as const) {
      const r = validateQuote({ ...base, grams })
      expect(r.ok && r.value.grams).toBe(value)
    }
  })

  it('ô trống báo "Vui lòng nhập", không báo giới hạn', () => {
    const r = validateQuote({ ...base, grams: '' })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toBe('Vui lòng nhập số gram nhựa.')
  })

  it('vượt 100kg thì báo lỗi', () => {
    expect(validateQuote({ ...base, grams: '100.001' }).ok).toBe(false)
  })

  it('giá trị điền sẵn có phần thập phân 3 chữ số vẫn parse lại đúng', () => {
    const order = { estimate: JSON.stringify({ total: 100000, grams: 12.345, timeSec: 3600 }), settings: null, colorName: null } as unknown as OrderRow
    const d = prefillQuote(order)
    expect(d.grams).toBe('12,345')
    const r = validateQuote({ ...d, materialColor: 'PLA' })
    expect(r.ok && r.value.grams).toBe(12.345)
  })
})
