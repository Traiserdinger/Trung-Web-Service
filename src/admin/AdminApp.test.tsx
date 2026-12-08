import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { computeCalibrationReport } from '../shared/calibration.ts'
import * as api from './adminApi.ts'
import { AdminApp } from './AdminApp.tsx'

vi.mock('./adminApi.ts', async (orig) => ({ ...(await orig<typeof api>()), checkSession: vi.fn(), logout: vi.fn(), requestCode: vi.fn(), verifyCode: vi.fn(), listOrders: vi.fn(), listActiveOrders: vi.fn(), getOrder: vi.fn(), listColors: vi.fn(), listSpools: vi.fn(), getStats: vi.fn(), getWeeklyStats: vi.fn(), getCalibration: vi.fn(), listAudit: vi.fn(), getCalendar: vi.fn() }))

const emptyCalibration: api.CalibrationReport = { settings: [], ...computeCalibrationReport([], []) }

const emptyList = { orders: [], total: 0, page: 1, pageSize: 30 }
const stats: api.Stats = {
  byStatus: { received: 3, paid: 1, confirmed: 0, printing: 2, printed: 0, shipping: 0, done: 12, cancelled: 1 },
  last7Days: 5, estimate30Days: 1_250_000, pendingFiles: 0, attention: [], unpaidDone: [],
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getStats).mockResolvedValue(stats)
  vi.mocked(api.getWeeklyStats).mockResolvedValue({ weeks: [] })
  vi.mocked(api.getCalibration).mockResolvedValue(emptyCalibration)
  vi.mocked(api.listSpools).mockResolvedValue({ spools: [], monthTotalVnd: 0 })
  window.location.hash = ''
  localStorage.clear()
})

it("checkSession null → hiện 'Đăng nhập quản trị'", async () => {
  vi.mocked(api.checkSession).mockResolvedValue(null)
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Đăng nhập quản trị' })).toBeInTheDocument()
  expect(api.listOrders).not.toHaveBeenCalled()
})

it('không có hash → mặc định là Tổng quan, menu đánh dấu đúng mục', async () => {
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 1 })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Đã nhận đơn: 3 đơn' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('aria-current', 'page')
  expect(api.listOrders).not.toHaveBeenCalled()
})

it('#/orders → mặc định Kanban, chuyển sang Danh sách có tab đếm từ stats', async () => {
  window.location.hash = '#/orders'
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.listActiveOrders).mockResolvedValue({ orders: [], truncated: false })
  vi.mocked(api.listOrders).mockResolvedValue(emptyList)
  render(<AdminApp />)
  expect(await screen.findByRole('region', { name: 'Đã nhận đơn' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Danh sách' }))
  expect(await screen.findByText('Không có đơn nào.')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: /^Tất cả\W+19$/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: /^Đang chạy\W+6$/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Đã huỷ\W+1$/ })).toBeInTheDocument()
})

it('#/orders?status=paid → lọc sẵn theo trạng thái', async () => {
  window.location.hash = '#/orders?status=paid'
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.listOrders).mockResolvedValue(emptyList)
  render(<AdminApp />)
  await vi.waitFor(() => expect(api.listOrders).toHaveBeenCalledWith({ status: 'paid', q: '', page: 1 }))
})

it('trang con gặp SESSION_EXPIRED → LoginPage, giữ hash; đăng nhập lại → chi tiết đơn đó', async () => {
  const code = 'P3D-261124-AAAA'
  window.location.hash = `#/orders/${code}`
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.getOrder).mockRejectedValueOnce(new Error(api.SESSION_EXPIRED))
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  vi.mocked(api.verifyCode).mockResolvedValue()
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Đăng nhập quản trị' })).toBeInTheDocument()
  expect(window.location.hash).toBe(`#/orders/${code}`)
  vi.mocked(api.getOrder).mockImplementation(() => new Promise(() => {}))
  await userEvent.type(screen.getByLabelText('Email quản trị'), 'a@x.com')
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã tới email' }))
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  await vi.waitFor(() => expect(api.getOrder).toHaveBeenLastCalledWith(code))
  expect(screen.queryByRole('heading', { name: 'Đăng nhập quản trị' })).not.toBeInTheDocument()
})

it('Đăng xuất → logout gọi, hiện LoginPage', async () => {
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.listOrders).mockResolvedValue(emptyList)
  vi.mocked(api.logout).mockResolvedValue()
  render(<AdminApp />)
  await userEvent.click(await screen.findByRole('button', { name: 'Đăng xuất' }))
  expect(api.logout).toHaveBeenCalledTimes(1)
  expect(await screen.findByRole('heading', { name: 'Đăng nhập quản trị' })).toBeInTheDocument()
})

it('đăng nhập xong → hỏi lại checkSession; admin phụ vào Tổng quan', async () => {
  vi.mocked(api.checkSession).mockResolvedValueOnce(null).mockResolvedValueOnce({ owner: false })
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  vi.mocked(api.verifyCode).mockResolvedValue()
  render(<AdminApp />)
  await userEvent.type(await screen.findByLabelText('Email quản trị'), 'b@y.com')
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã tới email' }))
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  expect(api.verifyCode).toHaveBeenCalledWith('b@y.com', '123456')
  expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 1 })).toBeInTheDocument()
  expect(api.checkSession).toHaveBeenCalledTimes(2)
})

it('admin phụ: không có link Lịch sử, #/history hiện Tổng quan và không gọi listAudit', async () => {
  window.location.hash = '#/history'
  vi.mocked(api.checkSession).mockResolvedValue({ owner: false })
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 1 })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Lịch sử' })).toBeNull()
  expect(api.listAudit).not.toHaveBeenCalled()
})

it('chủ: có link Lịch sử, #/history hiện trang lịch sử', async () => {
  window.location.hash = '#/history'
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.listAudit).mockResolvedValue({ entries: [], page: 1, pageSize: 50, total: 0 })
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Lịch sử', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Lịch sử' })).toHaveAttribute('aria-current', 'page')
  expect(api.listAudit).toHaveBeenCalledWith(1)
})

it('#/calendar → hiện trang Lịch in và đánh dấu đúng mục menu', async () => {
  window.location.hash = '#/calendar'
  vi.mocked(api.checkSession).mockResolvedValue({ owner: true })
  vi.mocked(api.getCalendar).mockResolvedValue({ month: '2026-12', days: {} })
  render(<AdminApp />)
  expect(await screen.findByRole('heading', { name: 'Lịch in', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Lịch in' })).toHaveAttribute('aria-current', 'page')
})
