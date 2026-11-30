import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { ColorsPage } from './ColorsPage.tsx'

vi.mock('./adminApi.ts')

const black: api.AdminColor = { id: 1, name: 'Đen', hex: '#1f1f1f', sort: 1, active: 1 }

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
  expect(await screen.findByText('Xanh')).toBeInTheDocument()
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
