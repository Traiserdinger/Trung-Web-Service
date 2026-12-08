import {
  CALIBRATION_FACTOR_MAX,
  CALIBRATION_FACTOR_MIN,
  CALIBRATION_MATERIALS,
  computeCalibrationReport,
  type CalibrationMaterial,
} from '../../src/shared/calibration.ts'
import {
  deleteCalibrationSetting,
  listCalibrationSamples,
  listCalibrationSettings,
  upsertCalibrationSetting,
} from '../shared/calibrationRepo.ts'
import type { Env } from '../shared/env.ts'
import { json, readJson } from '../shared/http.ts'
import { recordAudit } from './audit.ts'

const SAMPLE_COUNT_MAX = 10_000

function isCalibrationMaterial(v: unknown): v is CalibrationMaterial {
  return typeof v === 'string' && (CALIBRATION_MATERIALS as readonly string[]).includes(v)
}

function isValidFactor(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= CALIBRATION_FACTOR_MIN && v <= CALIBRATION_FACTOR_MAX
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}

// Quản lý hiệu chỉnh dự đoán báo giá: GET /api/calibration, POST /api/calibration/apply, POST /api/calibration/reset.
export async function handleCalibration(
  req: Request,
  env: Env,
  url: URL,
  actor: string,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { pathname, origin } = url

  if (pathname === '/api/calibration' && req.method === 'GET') {
    const [settings, samples] = await Promise.all([
      listCalibrationSettings(env.DB),
      listCalibrationSamples(env.DB),
    ])
    const report = computeCalibrationReport(samples, settings)
    return json({ ok: true, settings, groups: report.groups, samples: report.samples })
  }

  if (pathname === '/api/calibration/apply' && req.method === 'POST') {
    const body = await readJson<{
      material?: unknown
      gramsFactor?: unknown
      hoursFactor?: unknown
      sampleCount?: unknown
    }>(req)
    if (!body || !isCalibrationMaterial(body.material)) {
      return json({ ok: false, error: 'Vật liệu không hợp lệ' }, 400)
    }
    if (!isValidFactor(body.gramsFactor) || !isValidFactor(body.hoursFactor)) {
      return json({ ok: false, error: 'Hệ số hiệu chỉnh phải nằm trong khoảng 0,65 đến 1,65' }, 400)
    }
    if (
      typeof body.sampleCount !== 'number' ||
      !Number.isInteger(body.sampleCount) ||
      body.sampleCount < 0 ||
      body.sampleCount > SAMPLE_COUNT_MAX
    ) {
      return json({ ok: false, error: 'Số mẫu không hợp lệ' }, 400)
    }

    const material = body.material
    const gramsFactor = round2(body.gramsFactor)
    const hoursFactor = round2(body.hoursFactor)
    const sampleCount = body.sampleCount
    const setting = await upsertCalibrationSetting(env.DB, {
      material,
      gramsFactor,
      hoursFactor,
      sampleCount,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    })

    await recordAudit(
      env,
      {
        actor,
        action: 'calibration.apply',
        target: material,
        detail: { material, gramsFactor, hoursFactor, sampleCount },
      },
      origin,
      ctx,
    )
    return json({ ok: true, setting })
  }

  if (pathname === '/api/calibration/reset' && req.method === 'POST') {
    const body = await readJson<{ material?: unknown }>(req)
    if (!body || !isCalibrationMaterial(body.material)) {
      return json({ ok: false, error: 'Vật liệu không hợp lệ' }, 400)
    }
    const material = body.material
    await deleteCalibrationSetting(env.DB, material)
    await recordAudit(
      env,
      {
        actor,
        action: 'calibration.reset',
        target: material,
        detail: { material },
      },
      origin,
      ctx,
    )
    return json({ ok: true })
  }

  return null
}
