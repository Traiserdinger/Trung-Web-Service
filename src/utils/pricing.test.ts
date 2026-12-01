import { describe, expect, it } from 'vitest'
import { materials } from '../config/pricingConfig'
import { computeTimeFee, isPromoActive, priceCombined, priceQuote, roundPrice } from './pricing'

describe('computeTimeFee', () => {
  it('is free up to 30 minutes, then 8.000đ per started hour of the whole print', () => {
    expect([0, 30, 31, 60, 61, 90, 120, 121].map((m) => computeTimeFee(m))).toEqual([
      0, 0, 8000, 8000, 16000, 16000, 16000, 24000,
    ])
  })
})

describe('roundPrice', () => {
  it('rounds to the nearest thousand: under 500đ down, 500đ and up up', () => {
    expect([37_000, 37_499, 37_499.99, 37_500, 37_501, 37_999].map((x) => roundPrice(x))).toEqual([
      37_000, 37_000, 37_000, 38_000, 38_000, 38_000,
    ])
  })
})

describe('priceQuote', () => {
  it('100 g, 2 hours of PETG at 0.20 mm', () => {
    // (45.000 + 16.000) × 1,05 = 64.050 → 64.000
    expect(priceQuote({ grams: 100, timeSec: 7200 }, materials.PETG)).toEqual({
      materialCost: 45000,
      minutes: 120,
      timeFee: 16000,
      total: 64000,
      rangeLow: 51000,
      rangeHigh: 77000,
    })
  })

  it('applies the layer-height quality tier on top of material and time', () => {
    const e = { grams: 100, timeSec: 7200 }
    const total = (h: 0.08 | 0.12 | 0.16 | 0.2 | 0.28) => priceQuote(e, materials.PETG, h)!.total
    expect(total(0.28)).toBe(58000) // 61.000 × 0,9 × 1,05 = 57.645 → 58.000
    expect(total(0.2)).toBe(64000) // × 1
    expect(total(0.16)).toBe(72000) // × 1,12 → 71.736 → 72.000
    expect(total(0.12)).toBe(77000) // × 1,2 → 76.860 → 77.000
    expect(total(0.08)).toBe(83000) // × 1,3 → 83.265 → 83.000
  })

  it('shows a 1.000đ step for a 2 g difference', () => {
    // 31.500 × 1,05 = 33.075 → 33.000; 32.400 × 1,05 = 34.020 → 34.000
    const a = priceQuote({ grams: 70, timeSec: 1500 }, materials.PETG)!.total
    const b = priceQuote({ grams: 72, timeSec: 1500 }, materials.PETG)!.total
    expect([a, b]).toEqual([33000, 34000])
  })

  it('small part hits the minimum order', () => {
    const q = priceQuote({ grams: 1.6317, timeSec: 569.54 }, materials.PETG)
    expect(q?.total).toBe(30000)
    expect(q?.rangeLow).toBe(30000)
    expect(q?.rangeHigh).toBe(36000)
  })

  it('contact-only material has no price', () => {
    expect(priceQuote({ grams: 100, timeSec: 7200 }, materials.ABS)).toBeNull()
  })
})

describe('priceCombined', () => {
  it('adds per-item fee after margin; minimum grows with item count', () => {
    // (18.000 + 2 giờ × 8.000) × 1,05 + 7.000 = 42.700 → 43.000; tối thiểu 3 món = 37.000
    const q = priceCombined({ grams: 40, timeSec: 6000 }, materials.PETG, 3)!
    expect(q.total).toBe(43000)
    expect(q.rangeLow).toBe(37000)
    expect(q.rangeHigh).toBe(52000)
    expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 2)!.total).toBe(33500)
    expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 3)!.total).toBe(37000)
    expect(priceCombined({ grams: 5, timeSec: 600 }, materials.PETG, 1)!.total).toBe(30000)
    expect(priceCombined({ grams: 5, timeSec: 600 }, materials.ABS, 2)).toBeNull()
  })

  it('applies the shared layer-height tier', () => {
    const e = { grams: 40, timeSec: 6000 }
    expect(priceCombined(e, materials.PETG, 3, 0.12)!.total).toBe(50000) // 34.000 × 1,2 × 1,05 + 7.000 = 49.840 → 50.000
  })
})

describe('isPromoActive', () => {
  it('runs through 31/01/2027 Vietnam time', () => {
    expect(isPromoActive(new Date('2026-12-01T00:00:00+07:00'))).toBe(true)
    expect(isPromoActive(new Date('2027-01-31T23:59:00+07:00'))).toBe(true)
    expect(isPromoActive(new Date('2027-01-31T17:00:00Z'))).toBe(false)
    expect(isPromoActive(new Date('2027-03-01T00:00:00+07:00'))).toBe(false)
  })
})
