import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computeCalibrationReport, type CalibrationSampleInput, type CalibrationSetting } from '../../shared/calibration.ts'
import * as api from '../adminApi.ts'
import { CalibrationCard } from './CalibrationCard.tsx'

vi.mock('../adminApi.ts', async (orig) => ({
  ...(await orig<typeof api>()),
  getCalibration: vi.fn(),
  applyCalibration: vi.fn(),
  resetCalibration: vi.fn(),
  setOrderCalibration: vi.fn(),
}))

function makeSample(i: number, over: Partial<CalibrationSampleInput> = {}): CalibrationSampleInput {
  return {
    code: `P3D-261208-${String(i).padStart(4, '0')}`,
    createdAt: `2026-12-08T0${i % 10}:00:00Z`,
    material: 'PLA',
    rawGrams: 100,
    rawTimeSec: 3600 * 2,
    finalGrams: 115,
    finalHours: 2.5,
    excluded: false,
    ...over,
  }
}

function buildReport(samples: CalibrationSampleInput[], settings: CalibrationSetting[] = []): api.CalibrationReport {
  const { groups, samples: rows } = computeCalibrationReport(samples, settings)
  return { settings, groups, samples: rows }
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('CalibrationCard', () => {
  it('hiện gợi ý cần tối thiểu 5 đơn hợp lệ và khoá nút Áp dụng khi chưa đủ mẫu', async () => {
    const samples = [makeSample(1), makeSample(2), makeSample(3)]
    vi.mocked(api.getCalibration).mockResolvedValue(buildReport(samples))

    render(<CalibrationCard />)

    const section = await screen.findByRole('region', { name: 'Hiệu chỉnh báo giá' })
    expect(await within(section).findByText(/Cần tối thiểu 5 đơn đã chốt hợp lệ \(hiện có 3\/5\) để đề xuất hệ số\./)).toBeInTheDocument()
    expect(within(section).getByText(/3 đơn hợp lệ \/ 3 đơn chốt/)).toBeInTheDocument()
    expect(within(section).getByText(/Gram ×1 · Giờ in ×1/)).toBeInTheDocument()
    expect(within(section).getByText(/Gram: lệch 13%/)).toBeInTheDocument()
    expect(within(section).getByText(/Giờ in: lệch 20%/)).toBeInTheDocument()

    const applyBtn = within(section).getByRole('button', { name: 'Áp dụng lên trang báo giá' })
    expect(applyBtn).toBeDisabled()
    expect(within(section).queryByRole('button', { name: /Về mặc định|Dùng theo Tất cả/ })).toBeNull()
  })

  it('đủ ≥ 5 đơn hợp lệ: hiện đề xuất, MAPE trước → sau, bấm Áp dụng gọi API và tải lại', async () => {
    const u = userEvent.setup()
    const samples = [makeSample(1), makeSample(2), makeSample(3), makeSample(4), makeSample(5)]
    const initial = buildReport(samples)
    const appliedSetting: CalibrationSetting = {
      material: 'ALL',
      gramsFactor: 1.15,
      hoursFactor: 1.25,
      sampleCount: 5,
      updatedAt: '2026-12-08T10:00:00Z',
      updatedBy: 'owner@x.com',
    }
    const afterApply = buildReport(samples, [appliedSetting])

    vi.mocked(api.getCalibration).mockResolvedValueOnce(initial).mockResolvedValueOnce(afterApply)
    vi.mocked(api.applyCalibration).mockResolvedValue({ setting: appliedSetting })

    render(<CalibrationCard />)

    const section = await screen.findByRole('region', { name: 'Hiệu chỉnh báo giá' })
    expect(await within(section).findByText(/Đề xuất mới:.*Gram ×1,15 · Giờ in ×1,25/)).toBeInTheDocument()
    expect(within(section).getByText(/Gram: lệch 13% → 0%/)).toBeInTheDocument()
    expect(within(section).getByText(/Giờ in: lệch 20% → 0%/)).toBeInTheDocument()

    const applyBtn = within(section).getByRole('button', { name: 'Áp dụng lên trang báo giá' })
    expect(applyBtn).toBeEnabled()
    await u.click(applyBtn)

    expect(api.applyCalibration).toHaveBeenCalledWith({
      material: 'ALL',
      gramsFactor: 1.15,
      hoursFactor: 1.25,
      sampleCount: 5,
    })
    expect(api.getCalibration).toHaveBeenCalledTimes(2)
    expect(await within(section).findByText(/^Gram ×1,15 · Giờ in ×1,25$/)).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Áp dụng lên trang báo giá' })).toBeDisabled()
  })

  it('chuyển tab PLA: hiện badge kế thừa từ Tất cả khi chưa có riêng, và hiện nút Dùng theo Tất cả khi ghi đè ALL', async () => {
    const u = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const samples = [
      makeSample(1, { material: 'PLA' }),
      makeSample(2, { material: 'PETG' }),
    ]
    const allSetting: CalibrationSetting = {
      material: 'ALL',
      gramsFactor: 1.1,
      hoursFactor: 1.2,
      sampleCount: 5,
      updatedAt: '2026-12-08T10:00:00Z',
      updatedBy: 'owner@x.com',
    }
    const plaSetting: CalibrationSetting = {
      material: 'PLA',
      gramsFactor: 1.18,
      hoursFactor: 1.22,
      sampleCount: 6,
      updatedAt: '2026-12-08T10:05:00Z',
      updatedBy: 'owner@x.com',
    }

    vi.mocked(api.getCalibration)
      .mockResolvedValueOnce(buildReport(samples, [allSetting, plaSetting]))
      .mockResolvedValueOnce(buildReport(samples, [allSetting]))
    vi.mocked(api.resetCalibration).mockResolvedValue()

    render(<CalibrationCard />)

    const section = await screen.findByRole('region', { name: 'Hiệu chỉnh báo giá' })
    // Trên tab Tất cả: nút reset có nhãn "Về mặc định (1,00×)"
    expect(await within(section).findByRole('button', { name: 'Về mặc định (1,00×)' })).toBeInTheDocument()

    // Chuyển sang PETG (không có riêng, kế thừa ALL)
    await u.click(within(section).getByRole('button', { name: 'PETG' }))
    expect(within(section).getByText('kế thừa từ Tất cả')).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: /Về mặc định|Dùng theo Tất cả/ })).toBeNull()

    // Chuyển sang PLA (có riêng ghi đè ALL)
    await u.click(within(section).getByRole('button', { name: 'PLA' }))
    expect(within(section).queryByText('kế thừa từ Tất cả')).toBeNull()
    const resetBtn = within(section).getByRole('button', { name: 'Dùng theo Tất cả' })
    await u.click(resetBtn)

    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(api.resetCalibration).toHaveBeenCalledWith('PLA')
    expect(api.getCalibration).toHaveBeenCalledTimes(2)
    expect(await within(section).findByText('kế thừa từ Tất cả')).toBeInTheDocument()
    confirmSpy.mockRestore()
  })

  it('mở bảng danh sách đơn mẫu, bấm Loại khỏi mẫu gọi setOrderCalibration và tải lại', async () => {
    const u = userEvent.setup()
    const samples = [
      makeSample(1, { code: 'P3D-261208-OK01', material: 'PLA', rawGrams: 100, finalGrams: 110, rawTimeSec: 3600, finalHours: 1.2 }),
      makeSample(2, { code: 'P3D-261208-OUT1', material: 'PLA', rawGrams: 100, finalGrams: 350, rawTimeSec: 3600, finalHours: 1.0 }),
      makeSample(3, { code: 'P3D-261208-EXC1', material: 'PETG', excluded: true }),
    ]
    const afterExclude = samples.map((s) => (s.code === 'P3D-261208-OK01' ? { ...s, excluded: true } : s))

    vi.mocked(api.getCalibration)
      .mockResolvedValueOnce(buildReport(samples))
      .mockResolvedValueOnce(buildReport(afterExclude))
    vi.mocked(api.setOrderCalibration).mockResolvedValue({ excluded: true })

    render(<CalibrationCard />)

    const section = await screen.findByRole('region', { name: 'Hiệu chỉnh báo giá' })
    const toggleBtn = await within(section).findByRole('button', { name: 'Xem danh sách đơn mẫu (3)' })
    await u.click(toggleBtn)

    expect(within(section).getByRole('button', { name: 'Ẩn danh sách đơn mẫu' })).toBeInTheDocument()
    const table = within(section).getByRole('table')
    expect(within(table).getByRole('link', { name: 'P3D-261208-OK01' })).toHaveAttribute('href', '#/orders/P3D-261208-OK01')
    expect(within(table).getByText('Hợp lệ')).toBeInTheDocument()
    expect(within(table).getByText('Ngoại lệ')).toBeInTheDocument()
    expect(within(table).getByText('Đã loại')).toBeInTheDocument()

    const okRow = within(table).getByRole('link', { name: 'P3D-261208-OK01' }).closest('tr')!
    await u.click(within(okRow).getByRole('button', { name: 'Loại khỏi mẫu' }))

    expect(api.setOrderCalibration).toHaveBeenCalledWith('P3D-261208-OK01', true)
    expect(api.getCalibration).toHaveBeenCalledTimes(2)
    expect(await within(okRow).findByRole('button', { name: 'Đưa lại' })).toBeInTheDocument()
  })
})
