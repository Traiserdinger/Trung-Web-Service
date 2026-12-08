import { describe, expect, it, vi } from 'vitest'
import { fetchCalibration } from './calibration'

describe('fetchCalibration', () => {
  it('trả về factors hợp lệ từ /api/calibration', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          factors: {
            ALL: { grams: 1.05, hours: 1.2 },
            PLA: { grams: 1.1, hours: 1.15 },
            PETG: { grams: -1, hours: 1.1 }, // không hợp lệ → bỏ qua
          },
          updatedAt: '2026-12-08T10:00:00.000Z',
        }),
        { status: 200 },
      ),
    )

    const result = await fetchCalibration(fetchFn as unknown as typeof fetch)
    expect(fetchFn).toHaveBeenCalledWith('/api/calibration')
    expect(result).toEqual({
      ALL: { grams: 1.05, hours: 1.2 },
      PLA: { grams: 1.1, hours: 1.15 },
    })
  })

  it('HTTP 500 trả về {} không ném lỗi', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('error', { status: 500 }))
    expect(await fetchCalibration(fetchFn as unknown as typeof fetch)).toEqual({})
  })

  it('lỗi mạng trả về {} không ném lỗi', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('network down'))
    expect(await fetchCalibration(fetchFn as unknown as typeof fetch)).toEqual({})
  })
})
