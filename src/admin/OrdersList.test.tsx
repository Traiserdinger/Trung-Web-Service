import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { OrdersList } from './OrdersList.tsx'

vi.mock('./adminApi.ts')

const base: api.OrderListItem = {
  code: 'P3D-261208-0000',
  orderType: 'print',
  customerName: 'An',
  customerPhone: '0901234567',
  colorName: 'Đen',
  colorHex: '#1f1f1f',
  fileStatus: 'saved',
  status: 'received',
  statusUpdatedAt: '2026-12-08T01:00:00Z',
  createdAt: '2026-12-08T01:00:00Z',
  finalTotal: null,
  estimateTotal: 150_000,
  finalHours: null,
  dueDate: null,
  printStartedAt: null,
  paidAt: null,
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('OrdersList', () => {
  it('mặc định mở Kanban với đủ 6 cột, hiện giờ in, giá tiền, badge Chưa thu / Chưa có file / deadline', async () => {
    vi.mocked(api.listActiveOrders).mockResolvedValue({
      truncated: false,
      orders: [
        {
          ...base,
          code: 'P3D-261208-AAAA',
          customerName: 'An',
          status: 'received',
          fileStatus: 'pending',
          estimateTotal: 120_000,
          dueDate: '2020-01-01',
        },
        {
          ...base,
          code: 'P3D-261208-BBBB',
          customerName: 'Bình',
          status: 'printing',
          finalTotal: 180_000,
          finalHours: 4.5,
          paidAt: null,
        },
        {
          ...base,
          code: 'P3D-261208-CCCC',
          customerName: 'Chi',
          status: 'shipping',
          finalTotal: 200_000,
          paidAt: '2026-12-08T02:00:00Z',
        },
      ],
    })

    render(<OrdersList />)

    expect(await screen.findByText('P3D-261208-AAAA')).toBeInTheDocument()
    for (const col of ['Đã nhận đơn', 'Đang thanh toán', 'Đã thanh toán', 'Đang in 3D', 'Đã in 3D', 'Đang giao hàng']) {
      expect(screen.getByRole('region', { name: col })).toBeInTheDocument()
    }

    const receivedCol = screen.getByRole('region', { name: 'Đã nhận đơn' })
    expect(within(receivedCol).getByText('Chưa có file')).toBeInTheDocument()
    expect(within(receivedCol).getByText(/Trễ \d+ ngày/)).toBeInTheDocument()
    expect(within(receivedCol).getByText('120.000đ')).toBeInTheDocument()

    const printingCol = screen.getByRole('region', { name: 'Đang in 3D' })
    expect(within(printingCol).getByText('⏱ 4,5h')).toBeInTheDocument()
    expect(within(printingCol).getByText('180.000đ')).toBeInTheDocument()
    expect(within(printingCol).getByText('Chưa thu')).toBeInTheDocument()

    const shippingCol = screen.getByRole('region', { name: 'Đang giao hàng' })
    expect(within(shippingCol).getByText('P3D-261208-CCCC')).toBeInTheDocument()
    expect(within(shippingCol).queryByText('Chưa thu')).not.toBeInTheDocument()
  })

  it('hiện cảnh báo khi truncated = true ở Kanban', async () => {
    vi.mocked(api.listActiveOrders).mockResolvedValue({
      truncated: true,
      orders: [{ ...base, code: 'P3D-261208-TRUNC' }],
    })
    render(<OrdersList />)
    expect(await screen.findByRole('status')).toHaveTextContent(/200 đơn gần nhất/)
  })

  it('chip lọc nhanh Sắp / Quá hạn và Chưa có file lọc thẻ trên Kanban', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listActiveOrders).mockResolvedValue({
      truncated: false,
      orders: [
        { ...base, code: 'P3D-261208-OVER', customerName: 'Quá hạn', dueDate: '2020-01-01', fileStatus: 'saved' },
        { ...base, code: 'P3D-261208-PEND', customerName: 'Thiếu file', dueDate: null, fileStatus: 'pending' },
        { ...base, code: 'P3D-261208-BOTH', customerName: 'Cả hai', dueDate: '2020-01-02', fileStatus: 'pending' },
      ],
    })

    render(<OrdersList />)
    expect(await screen.findByText('P3D-261208-OVER')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sắp / Quá hạn' }))
    expect(screen.getByText('P3D-261208-OVER')).toBeInTheDocument()
    expect(screen.getByText('P3D-261208-BOTH')).toBeInTheDocument()
    expect(screen.queryByText('P3D-261208-PEND')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Chưa có file' }))
    expect(screen.getByText('P3D-261208-BOTH')).toBeInTheDocument()
    expect(screen.queryByText('P3D-261208-OVER')).not.toBeInTheDocument()
  })

  it('chuyển sang Danh sách gọi listOrders và có tab Đang chạy + badge Chưa thu / Chưa có file', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listActiveOrders).mockResolvedValue({ truncated: false, orders: [] })
    vi.mocked(api.listOrders).mockResolvedValue({
      total: 2,
      page: 1,
      pageSize: 30,
      orders: [
        { ...base, code: 'P3D-261208-AAAA', customerName: 'An', fileStatus: 'pending', status: 'received' },
        { ...base, code: 'P3D-261208-BBBB', customerName: 'Bình', fileStatus: 'saved', status: 'printing', paidAt: null },
      ],
    })

    render(<OrdersList />)
    await user.click(screen.getByRole('button', { name: 'Danh sách' }))

    expect(await screen.findByText('P3D-261208-AAAA')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tất cả' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Đang chạy' })).toBeInTheDocument()
    expect(screen.getByText('Chưa thu')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Đang chạy' }))
    expect(api.listOrders).toHaveBeenLastCalledWith({ status: 'active', q: '', page: 1 })
  })

  it('có initialStatus → mở thẳng chế độ Danh sách', async () => {
    vi.mocked(api.listOrders).mockResolvedValue({
      total: 1,
      page: 1,
      pageSize: 30,
      orders: [{ ...base, code: 'P3D-261208-CAN1', status: 'cancelled' }],
    })
    render(<OrdersList initialStatus="cancelled" />)
    expect(await screen.findByText('P3D-261208-CAN1')).toBeInTheDocument()
    expect(api.listOrders).toHaveBeenCalledWith({ status: 'cancelled', q: '', page: 1 })
    expect(api.listActiveOrders).not.toHaveBeenCalled()
  })

  it('401 → hiện "Phiên đăng nhập hết hạn"', async () => {
    vi.mocked(api.listActiveOrders).mockRejectedValue(new Error(api.SESSION_EXPIRED))
    render(<OrdersList />)
    expect(await screen.findByText(/Phiên đăng nhập hết hạn/)).toBeInTheDocument()
  })

  it('Danh sách + chip lọc nhanh: tìm trên mọi đơn đang chạy, không chỉ 30 đơn của trang hiện tại', async () => {
    const user = userEvent.setup()
    const page1 = Array.from({ length: 30 }, (_, i) => ({ ...base, code: `P3D-261208-A${String(i).padStart(3, '0')}` }))
    const overdue = { ...base, code: 'P3D-261201-LATE', status: 'printing' as const, dueDate: '2020-01-01' }
    const noFile = { ...base, code: 'P3D-261201-NOFI', status: 'received' as const, fileStatus: 'pending' }
    vi.mocked(api.listOrders).mockImplementation(async ({ page }) => ({
      orders: page === 2 ? [overdue] : page1,
      total: 31,
      page: page ?? 1,
      pageSize: 30,
    }))
    vi.mocked(api.listActiveOrders).mockResolvedValue({ orders: [...page1, overdue, noFile], truncated: false })

    render(<OrdersList />)
    await user.click(screen.getByRole('button', { name: 'Danh sách' }))
    expect(await screen.findByText('31 đơn')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Phân trang' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sắp / Quá hạn' }))
    expect(await screen.findByText('P3D-261201-LATE')).toBeInTheDocument()
    expect(screen.queryByText('Không có đơn nào.')).toBeNull()
    expect(screen.getByText('1 đơn khớp bộ lọc')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull()

    // Tab trạng thái vẫn được tôn trọng khi bật chip
    await user.click(screen.getByRole('button', { name: 'Sắp / Quá hạn' }))
    await user.click(screen.getByRole('button', { name: 'Chưa có file' }))
    expect(await screen.findByText('P3D-261201-NOFI')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Đang in 3D/ }))
    expect(await screen.findByText('Không có đơn nào.')).toBeInTheDocument()
    expect(screen.queryByText('P3D-261201-NOFI')).toBeNull()
  })
})
