import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { computeCalibrationReport } from '../shared/calibration.ts'
import * as api from './adminApi.ts'
import type { OrderListItem, Stats, WeeklyPoint } from './adminApi.ts'
import { Overview } from './Overview.tsx'
import { StatsContext } from './statsContext.ts'

vi.mock('./adminApi.ts', async (orig) => ({ ...(await orig<typeof api>()), getWeeklyStats: vi.fn(), getCalibration: vi.fn() }))

const emptyCalibration: api.CalibrationReport = { settings: [], ...computeCalibrationReport([], []) }

const sampleWeeks: WeeklyPoint[] = [
  {
    weekStart: '2026-11-30',
    weekEnd: '2026-12-06',
    elapsedDays: 7,
    revenueVnd: 600_000,
    spoolCostVnd: 260_000,
    gramsUsed: 210.5,
    printHours: 14,
    paidOrderCount: 3,
  },
  {
    weekStart: '2026-12-07',
    weekEnd: '2026-12-13',
    elapsedDays: 3,
    revenueVnd: 400_000,
    spoolCostVnd: 300_000,
    gramsUsed: 120,
    printHours: 6,
    paidOrderCount: 2,
  },
]

beforeEach(() => {
  vi.mocked(api.getWeeklyStats).mockReset().mockResolvedValue({ weeks: sampleWeeks })
  vi.mocked(api.getCalibration).mockReset().mockResolvedValue(emptyCalibration)
})

const item = (over: Partial<OrderListItem>): OrderListItem => ({
  code: 'P3D-261124-AAAA', createdAt: '2026-11-20T01:00:00Z', orderType: 'quote', customerName: 'Nguyễn An',
  customerPhone: '0901234567', colorName: 'Đỏ', colorHex: '#c62828', fileStatus: null, status: 'received',
  statusUpdatedAt: '2026-11-20T01:00:00Z', ...over,
})

const stats: Stats = {
  byStatus: {
    received: 3,
    paid: 0,
    confirmed: 0,
    printing: 2,
    printed: 0,
    shipping: 0,
    done: 12,
    cancelled: 1,
  },
  last7Days: 7, estimate30Days: 1_250_000, pendingFiles: 2,
  attention: [
    item({ code: 'P3D-261124-FILE', fileStatus: 'pending', customerName: 'Trần Bình' }),
    item({ code: 'P3D-261120-OLD1' }),
  ],
  unpaidDone: [],
}

const renderWith = (s: Stats | null, error = '') =>
  render(
    <StatsContext.Provider value={{ stats: s, error, refresh: () => {} }}>
      <Overview />
    </StatsContext.Provider>,
  )

it('dây chuyền hiện số đơn từng bước; bước có đơn được làm nổi, bước trống thì không', () => {
  renderWith(stats)
  const pipeline = screen.getByRole('list', { name: 'Dây chuyền đơn' })
  const steps = within(pipeline).getAllByRole('link')
  expect(steps.map((a) => a.getAttribute('aria-label'))).toEqual([
    'Đã nhận đơn: 3 đơn',
    'Đang thanh toán: 0 đơn',
    'Đã thanh toán: 0 đơn',
    'Đang in 3D: 2 đơn',
    'Đã in 3D: 0 đơn',
    'Đang giao hàng: 0 đơn',
    'Hoàn tất: 12 đơn',
  ])
  expect(steps.map((a) => a.dataset.state)).toEqual(['busy', 'empty', 'empty', 'busy', 'empty', 'empty', 'filled'])
  expect(steps[0]).toHaveAttribute('href', '#/orders?status=received')
  expect(screen.getByRole('link', { name: 'Đã huỷ 1' })).toHaveAttribute('href', '#/orders?status=cancelled')
})

it('Pipeline có 7 bước, link lọc theo status, có confirmed và printed', () => {
  renderWith(stats)
  const steps = screen.getAllByRole('link', { name: /: \d+ đơn$/ })
  expect(steps).toHaveLength(7)
  const confirmed = screen.getByRole('link', { name: 'Đã thanh toán: 0 đơn' })
  const printed = screen.getByRole('link', { name: 'Đã in 3D: 0 đơn' })
  expect(confirmed).toHaveAttribute('href', '#/orders?status=confirmed')
  expect(printed).toHaveAttribute('href', '#/orders?status=printed')
})

it('hàng datasheet lấy số từ stats', () => {
  renderWith({ ...stats, byStatus: { ...stats.byStatus, paid: 4 } })
  const sheet = screen.getByText('Doanh thu 30 ngày').closest('dl')!
  expect(sheet).toHaveTextContent('1.250.000đ')
  expect(sheet).toHaveTextContent('Giá chốt hoặc tạm tính, trừ đơn huỷ')
  expect(within(sheet).getByText('Đơn 7 ngày qua').nextSibling).toHaveTextContent('7')
  expect(within(sheet).getByText('Đơn chưa có file').nextSibling).toHaveTextContent('2')
  expect(within(sheet).getByText('Đang thanh toán').nextSibling).toHaveTextContent('4')
  expect(sheet).toHaveTextContent('Chờ khách chuyển khoản')
})

it('danh sách Cần xử lý: link tới chi tiết, đơn chưa có file có badge, mô tả và nhãn thời gian cập nhật', () => {
  renderWith(stats)
  const section = screen.getByRole('region', { name: 'Cần xử lý' })
  expect(within(section).getByText('Đơn chưa có file, và đơn đã nhận quá 24 giờ chưa báo giá / xử lý.')).toBeInTheDocument()
  const links = within(section).getAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('#/orders/'))
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/orders/P3D-261124-FILE', '#/orders/P3D-261120-OLD1'])
  expect(within(links[0]).getByText('Chưa có file')).toBeInTheDocument()
  expect(within(links[1]).queryByText('Chưa có file')).toBeNull()
  expect(within(links[1]).getByText(/^Đã nhận từ /)).toBeInTheDocument()
})

it('không còn việc tồn đọng → thông báo trống; lỗi tải → role=alert', () => {
  renderWith({ ...stats, attention: [], unpaidDone: [] })
  expect(screen.getByText(/Không có việc tồn đọng/)).toBeInTheDocument()
  renderWith(null, 'Lỗi 500')
  expect(screen.getByRole('alert')).toHaveTextContent('Lỗi 500')
})

it('có đơn hoàn tất chưa thu → hiện nhóm "Hoàn tất nhưng chưa thu tiền" với mã đơn', () => {
  const unpaid = item({
    code: 'P3D-261124-UNPD',
    status: 'done',
    customerName: 'Lê Cường',
    statusUpdatedAt: '2026-11-20T01:00:00Z',
  })
  renderWith({ ...stats, attention: [], unpaidDone: [unpaid] })
  const section = screen.getByRole('region', { name: 'Cần xử lý' })
  expect(within(section).getByText('Hoàn tất nhưng chưa thu tiền')).toBeInTheDocument()
  const link = within(section).getByRole('link', { name: /P3D-261124-UNPD/ })
  expect(link).toHaveAttribute('href', '#/orders/P3D-261124-UNPD')
  expect(within(link).getByText(/^Hoàn tất /)).toBeInTheDocument()
  expect(within(section).queryByText(/Không có việc tồn đọng/)).toBeNull()
})

it('unpaidDone rỗng → không hiện nhóm đó; thông báo "Không có việc tồn đọng" chỉ khi cả hai danh sách rỗng', () => {
  const { unmount } = renderWith({ ...stats, unpaidDone: [] })
  expect(screen.queryByText('Hoàn tất nhưng chưa thu tiền')).toBeNull()
  expect(screen.queryByText(/Không có việc tồn đọng/)).toBeNull()
  unmount()

  renderWith({ ...stats, attention: [], unpaidDone: [] })
  expect(screen.queryByText('Hoàn tất nhưng chưa thu tiền')).toBeNull()
  expect(screen.getByText(/Không có việc tồn đọng/)).toBeInTheDocument()
})

it('biểu đồ thống kê theo tuần: hiện đủ 3 biểu đồ, tổng kết, và chuyển đổi 8 tuần / 12 tuần', async () => {
  const u = userEvent.setup()
  renderWith(stats)

  const section = await screen.findByRole('region', { name: 'Thống kê theo tuần' })
  expect(api.getWeeklyStats).toHaveBeenCalledWith(8)
  expect(await within(section).findByText('Tiền đã thu vs. Tiền nhập nhựa')).toBeInTheDocument()
  expect(within(section).getByText('Gram nhựa đã dùng / tuần')).toBeInTheDocument()
  expect(within(section).getByText('Thời gian in / tuần')).toBeInTheDocument()

  // Tổng kết: thu 1.000.000đ, nhựa 560.000đ, chênh lệch +440.000đ
  expect(within(section).getByText('1.000.000đ')).toBeInTheDocument()
  expect(within(section).getByText('560.000đ')).toBeInTheDocument()
  expect(within(section).getByText('+440.000đ')).toBeInTheDocument()
  expect(within(section).getByText('Tổng: 330,5g')).toBeInTheDocument()
  expect(within(section).getByText('Tổng: 20h · TB 2h/ngày')).toBeInTheDocument()

  const btn8 = within(section).getByRole('button', { name: '8 tuần' })
  const btn12 = within(section).getByRole('button', { name: '12 tuần' })
  expect(btn8).toHaveAttribute('aria-pressed', 'true')
  expect(btn12).toHaveAttribute('aria-pressed', 'false')

  await u.click(btn12)
  expect(api.getWeeklyStats).toHaveBeenLastCalledWith(12)
  expect(btn12).toHaveAttribute('aria-pressed', 'true')
})
