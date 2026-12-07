import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { HistoryPage } from './HistoryPage.tsx'

vi.mock('./adminApi.ts')

const CODE = 'P3D-301126-AB12'
const entry = (over: Partial<api.AuditRow>): api.AuditRow => ({
  id: 1, at: '2026-11-30T03:05:00.000Z', actor: 'khang@x.com', action: 'order.status', target: CODE,
  detail: { from: 'received', to: 'printing', note: null }, notified: 1, ...over,
})

beforeEach(() => vi.resetAllMocks())

it('hiện giờ VN, người làm, câu mô tả; mã đơn là link; chưa gửi mail được ghi chú', async () => {
  vi.mocked(api.listAudit).mockResolvedValue({
    page: 1, pageSize: 50, total: 2,
    entries: [
      entry({ id: 2, notified: 0 }),
      entry({ id: 1, action: 'color.create', target: '7', detail: { name: 'Xanh rêu' }, notified: null }),
    ],
  })
  render(<HistoryPage />)
  const link = await screen.findByRole('link', { name: CODE })
  expect(link.parentElement).toHaveTextContent('đổi đơn P3D-301126-AB12 sang Đang in 3Dchưa gửi mail')
  expect(screen.getAllByText('30/11/2026 10:05')).toHaveLength(2)
  expect(screen.getAllByText('khang@x.com')).toHaveLength(2)
  expect(link).toHaveAttribute('href', `#/orders/${CODE}`)
  expect(screen.getByText('thêm màu Xanh rêu')).toBeInTheDocument()
  expect(screen.getAllByText(/chưa gửi mail/)).toHaveLength(1)
})

it('xoá đơn: không có link vì đơn đã mất', async () => {
  vi.mocked(api.listAudit).mockResolvedValue({
    page: 1, pageSize: 50, total: 1,
    entries: [entry({ action: 'order.delete', detail: { customerName: 'An' } })],
  })
  render(<HistoryPage />)
  expect(await screen.findByText(`xoá đơn ${CODE}`)).toBeInTheDocument()
  expect(screen.queryByRole('link')).toBeNull()
})

it('cập nhật giá chốt: mã đơn là link tới chi tiết đơn', async () => {
  vi.mocked(api.listAudit).mockResolvedValue({
    page: 1, pageSize: 50, total: 1,
    entries: [entry({ action: 'order.quote', detail: { after: { total: 150000 } } })],
  })
  render(<HistoryPage />)
  const link = await screen.findByRole('link', { name: CODE })
  expect(link).toHaveAttribute('href', `#/orders/${CODE}`)
  expect(link.parentElement).toHaveTextContent(`cập nhật giá chốt đơn ${CODE}`)
})

it('phân trang: Sau gọi trang 2, Trước quay lại trang 1', async () => {
  vi.mocked(api.listAudit).mockImplementation(async (page) => ({ page, pageSize: 50, total: 120, entries: [entry({ id: page })] }))
  render(<HistoryPage />)
  await screen.findByText('Trang 1/3')
  await userEvent.click(screen.getByRole('button', { name: 'Sau' }))
  await screen.findByText('Trang 2/3')
  expect(api.listAudit).toHaveBeenLastCalledWith(2)
  await userEvent.click(screen.getByRole('button', { name: 'Trước' }))
  await screen.findByText('Trang 1/3')
  expect(screen.getByRole('button', { name: 'Trước' })).toBeDisabled()
})

it('chưa có dòng nào → báo trống', async () => {
  vi.mocked(api.listAudit).mockResolvedValue({ page: 1, pageSize: 50, total: 0, entries: [] })
  render(<HistoryPage />)
  expect(await screen.findByText('Chưa có thay đổi nào.')).toBeInTheDocument()
})
