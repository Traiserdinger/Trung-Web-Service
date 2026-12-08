// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { upsertCalibrationSetting } from '../shared/calibrationRepo.ts'
import { fakeCtx, makeEnv } from '../test/env.ts'
import worker from './index.ts'

describe('GET /api/calibration', () => {
  it('trả factors rỗng và updatedAt null khi chưa có hệ số nào', async () => {
    const env = makeEnv()
    const res = await worker.fetch(new Request('https://site/api/calibration'), env, fakeCtx())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(await res.json()).toEqual({
      ok: true,
      factors: {},
      updatedAt: null,
    })
  })

  it('trả factors và updatedAt mới nhất cùng Cache-Control public, max-age=60', async () => {
    const env = makeEnv()
    await upsertCalibrationSetting(env.DB, {
      material: 'ALL',
      gramsFactor: 1.08,
      hoursFactor: 1.2,
      sampleCount: 15,
      updatedAt: '2026-12-08T09:00:00.000Z',
      updatedBy: 'trung@example.com',
    })
    await upsertCalibrationSetting(env.DB, {
      material: 'PLA',
      gramsFactor: 1.12,
      hoursFactor: 1.18,
      sampleCount: 7,
      updatedAt: '2026-12-08T10:30:00.000Z',
      updatedBy: 'trung@example.com',
    })

    const res = await worker.fetch(new Request('https://site/api/calibration'), env, fakeCtx())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(await res.json()).toEqual({
      ok: true,
      factors: {
        ALL: { grams: 1.08, hours: 1.2 },
        PLA: { grams: 1.12, hours: 1.18 },
      },
      updatedAt: '2026-12-08T10:30:00.000Z',
    })
  })
})
