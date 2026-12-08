import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { ColorsPage } from './ColorsPage.tsx'

vi.mock('./adminApi.ts')

const black: api.AdminColor = { id: 1, name: 'Đen', hex: '#1f1f1f', sort: 1, active: 1 }

beforeEach(() => {
  vi.mocked(api.listSpools).mockReset().mockResolvedValue({ spools: [], monthTotalVnd: 0 })
})

it('đổi màu → patchColor(id,{hex}); thêm màu hợp lệ → createColor', async () => {
  vi.mocked(api.listColors).mockResolvedValue({ colors: [black] })
  vi.mocked(api.patchColor).mockResolvedValue({ color: { ...black, hex: '#112233' } })
  vi.mocked(api.createColor).mockResolvedValue({ color: { id: 5, name: 'Xanh', hex: '#0000ff', sort: 2, active: 1 } })
  const u = userEvent.setup()
  render(<ColorsPage />)
  fireEvent.input(await screen.findByLabelText('Màu Đen'), { target: { value: '#112233' } })
  expect(api.patchColor).toHaveBeenCalledWith(1, { hex: '#112233' })

  const add = screen.getByRole('button', { name: 'Thêm màu' })
  expect(add).toBeDisabled()
  await u.type(screen.getByLabelText('Tên màu'), 'Xanh')
  fireEvent.input(screen.getByLabelText('Mã màu'), { target: { value: '#0000ff' } })
  await u.click(add)
  expect(api.createColor).toHaveBeenCalledWith('Xanh', '#0000ff')
  expect(await within(screen.getByRole('list')).findByText('Xanh')).toBeInTheDocument()
})

const white: api.AdminColor = { id: 2, name: 'Trắng', hex: '#f2f2f0', sort: 2, active: 1 }

it('đưa xuống / lên → gọi swapColors một lần, không gọi patchColor, đổi chỗ trên màn hình', async () => {
  vi.mocked(api.listColors).mockReset().mockResolvedValue({ colors: [black, white] })
  vi.mocked(api.patchColor).mockReset()
  vi.mocked(api.swapColors).mockReset().mockResolvedValue({ a: { ...black, sort: 2 }, b: { ...white, sort: 1 } })
  const u = userEvent.setup()
  render(<ColorsPage />)
  await u.click(await screen.findByRole('button', { name: 'Đưa Đen xuống' }))
  expect(api.swapColors).toHaveBeenCalledTimes(1)
  expect(api.swapColors).toHaveBeenCalledWith(1, 2)
  expect(api.patchColor).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Đưa Trắng xuống' })).toBeInTheDocument()

  vi.mocked(api.swapColors).mockClear().mockResolvedValue({ a: { ...black, sort: 1 }, b: { ...white, sort: 2 } })
  await u.click(screen.getByRole('button', { name: 'Đưa Đen lên' }))
  expect(api.swapColors).toHaveBeenCalledTimes(1)
  expect(api.swapColors).toHaveBeenCalledWith(1, 2)
  expect(api.patchColor).not.toHaveBeenCalled()
})

it('đổi thứ tự lỗi → tải lại danh sách và hiện lỗi', async () => {
  vi.mocked(api.listColors).mockReset().mockResolvedValue({ colors: [black, white] })
  vi.mocked(api.swapColors).mockReset().mockRejectedValueOnce(new Error('Lỗi 500'))
  const u = userEvent.setup()
  render(<ColorsPage />)
  await u.click(await screen.findByRole('button', { name: 'Đưa Đen xuống' }))
  expect(await screen.findByText('Lỗi 500')).toBeInTheDocument()
  expect(api.listColors).toHaveBeenCalledTimes(2)
})

it('sổ nhập cuộn nhựa: tải danh sách, thêm cuộn và xoá cuộn', async () => {
  const existing: api.SpoolRow = {
    id: 10,
    purchasedAt: '2026-12-05',
    colorId: 1,
    colorName: 'Đen',
    colorHex: '#1f1f1f',
    material: 'PLA',
    weightGrams: 1000,
    priceVnd: 260_000,
    note: 'eSUN Shopee',
    createdAt: '2026-12-05T02:00:00.000Z',
  }
  const created: api.SpoolRow = {
    id: 11,
    purchasedAt: '2026-12-08',
    colorId: 2,
    colorName: 'Trắng',
    colorHex: '#f2f2f0',
    material: 'PETG',
    weightGrams: 1000,
    priceVnd: 280_000,
    note: 'Bambu Lab',
    createdAt: '2026-12-08T02:00:00.000Z',
  }
  vi.mocked(api.listColors).mockReset().mockResolvedValue({ colors: [black, white] })
  vi.mocked(api.listSpools).mockReset().mockResolvedValue({ spools: [existing], monthTotalVnd: 260_000 })
  vi.mocked(api.createSpool).mockReset().mockResolvedValue({ spool: created })
  vi.mocked(api.deleteSpool).mockReset().mockResolvedValue({ ok: true })
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

  const u = userEvent.setup()
  render(<ColorsPage />)

  const section = await screen.findByRole('region', { name: 'Sổ nhập cuộn nhựa' })
  expect(await within(section).findByText('Tháng này: 260.000đ')).toBeInTheDocument()
  expect(within(section).getByText('05/12/2026')).toBeInTheDocument()
  expect(within(section).getByText('eSUN Shopee')).toBeInTheDocument()

  // Thêm cuộn mới
  await u.selectOptions(within(section).getByLabelText('Màu cuộn nhựa'), '2')
  const matInput = within(section).getByLabelText('Loại nhựa')
  await u.clear(matInput)
  await u.type(matInput, 'PETG')
  await u.type(within(section).getByLabelText('Giá mua (VNĐ)'), '280.000')
  fireEvent.change(within(section).getByLabelText('Ngày nhập'), { target: { value: '2026-12-08' } })
  await u.type(within(section).getByLabelText('Ghi chú cuộn nhựa'), 'Bambu Lab')
  await u.click(within(section).getByRole('button', { name: 'Thêm cuộn' }))

  expect(api.createSpool).toHaveBeenCalledWith({
    colorId: 2,
    colorName: 'Trắng',
    colorHex: '#f2f2f0',
    material: 'PETG',
    weightGrams: 1000,
    priceVnd: 280_000,
    purchasedAt: '2026-12-08',
    note: 'Bambu Lab',
  })
  expect(await within(section).findByText('Bambu Lab')).toBeInTheDocument()
  expect(within(section).getByText('280.000đ')).toBeInTheDocument()

  // Xoá cuộn cũ
  const delBtns = within(section).getAllByRole('button', { name: 'Xoá' })
  await u.click(delBtns[delBtns.length - 1])
  expect(confirmSpy).toHaveBeenCalledWith('Xoá bản ghi nhập cuộn nhựa này?')
  expect(api.deleteSpool).toHaveBeenCalledWith(10)
  expect(within(section).queryByText('eSUN Shopee')).toBeNull()

  confirmSpy.mockRestore()
})
