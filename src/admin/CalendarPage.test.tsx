import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { CalendarPage } from './CalendarPage.tsx'

vi.mock('./adminApi.ts')

const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
const ym = today.slice(0, 7)
const ymd = (day: number) => `${ym}-${String(day).padStart(2, '0')}`
const dmy = (day: number) => `${String(day).padStart(2, '0')}/${ym.slice(5, 7)}/${ym.slice(0, 4)}`

const orderItem = (over: Partial<api.CalendarOrderItem> = {}): api.CalendarOrderItem => ({
  code: 'P3D-081226-RMA9',
  customerName: 'Nguyễn An',
  colorName: 'Đen',
  colorHex: '#111111',
  status: 'printing',
  finalHours: 8,
  dueDate: ymd(8),
  printStartedAt: `${ymd(8)}T02:00:00.000Z`,
  paidAt: null,
  ...over,
})

beforeEach(() => {
  vi.resetAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
})

it('hiển thị lưới tháng với 3 ngưỡng màu tải máy (xanh <=12h, cam <=18h, đỏ >18h) và chi tiết ngày đang chọn', async () => {
  vi.mocked(api.getCalendar).mockResolvedValue({
    month: ym,
    days: {
      [ymd(5)]: {
        printHours: 10,
        printing: [orderItem({ code: 'P3D-051226-LOW1', customerName: 'Khách Xanh', finalHours: 10 })],
        due: [],
      },
      [ymd(8)]: {
        printHours: 14.5,
        printing: [orderItem({ code: 'P3D-081226-MED1', customerName: 'Khách Cam', finalHours: 14.5 })],
        due: [
          orderItem({ code: 'P3D-081226-DUE1', customerName: 'Khách Giao 1', status: 'printed' }),
          orderItem({ code: 'P3D-081226-DUE2', customerName: 'Khách Giao 2', status: 'confirmed' }),
          orderItem({ code: 'P3D-081226-DUE3', customerName: 'Khách Giao 3', status: 'received' }),
        ],
      },
      [ymd(12)]: {
        printHours: 26,
        printing: [orderItem({ code: 'P3D-121226-HIG1', customerName: 'Khách Đỏ', finalHours: 26 })],
        due: [],
      },
    },
  })

  const u = userEvent.setup()
  render(<CalendarPage />)

  const lowCell = await screen.findByRole('button', { name: `Ngày ${dmy(5)}` })
  const medCell = screen.getByRole('button', { name: `Ngày ${dmy(8)}` })
  const highCell = screen.getByRole('button', { name: `Ngày ${dmy(12)}` })

  expect(lowCell).toHaveAttribute('data-load-tone', 'low')
  expect(medCell).toHaveAttribute('data-load-tone', 'medium')
  expect(highCell).toHaveAttribute('data-load-tone', 'high')
  expect(within(medCell).getByText('+1 khác')).toBeInTheDocument()

  await u.click(medCell)
  const panel = screen.getByLabelText('Chi tiết ngày đang chọn')
  expect(within(panel).getByText(dmy(8))).toBeInTheDocument()
  expect(within(panel).getByText(/14,5h \/ 24h/)).toBeInTheDocument()
  expect(within(panel).getByText('(60%)')).toBeInTheDocument()
  expect(within(panel).getByRole('link', { name: 'P3D-081226-MED1' })).toHaveAttribute('href', '#/orders/P3D-081226-MED1')
  expect(within(panel).getByText('Khách Cam')).toBeInTheDocument()
  expect(within(panel).getByRole('link', { name: 'P3D-081226-DUE1' })).toHaveAttribute('href', '#/orders/P3D-081226-DUE1')
  expect(within(panel).getByText('Khách Giao 3')).toBeInTheDocument()

  // Ngày >24h hiển thị vượt 100% đúng số
  await u.click(highCell)
  expect(within(panel).getByText(/26h \/ 24h/)).toBeInTheDocument()
  expect(within(panel).getByText('(108%)')).toBeInTheDocument()
})

it('+ Gắn deadline cho đơn: tải đơn đang chạy, lưu setSchedule và tải lại tháng', async () => {
  vi.mocked(api.getCalendar)
    .mockResolvedValueOnce({ month: ym, days: {} })
    .mockResolvedValueOnce({
      month: ym,
      days: {
        [ymd(15)]: {
          printHours: 0,
          printing: [],
          due: [orderItem({ code: 'P3D-151226-PICK', customerName: 'Lê Minh', status: 'confirmed', dueDate: ymd(15) })],
        },
      },
    })
  vi.mocked(api.listActiveOrders).mockResolvedValue({
    orders: [
      {
        code: 'P3D-151226-PICK',
        createdAt: '2026-12-08T01:00:00.000Z',
        orderType: 'print',
        customerName: 'Lê Minh',
        customerPhone: '0901234567',
        colorName: 'Đen',
        colorHex: '#111111',
        fileStatus: 'saved',
        status: 'confirmed',
        statusUpdatedAt: '2026-12-08T01:00:00.000Z',
      },
    ],
    truncated: false,
  })
  vi.mocked(api.setSchedule).mockResolvedValue({ dueDate: ymd(15) })

  const u = userEvent.setup()
  render(<CalendarPage />)

  await u.click(await screen.findByRole('button', { name: `Ngày ${dmy(15)}` }))
  await u.click(screen.getByRole('button', { name: '+ Gắn deadline cho đơn' }))

  const select = await screen.findByLabelText('Chọn đơn hàng')
  expect(select).toHaveValue('P3D-151226-PICK')

  await u.click(screen.getByRole('button', { name: 'Lưu deadline' }))

  expect(api.setSchedule).toHaveBeenCalledWith('P3D-151226-PICK', ymd(15))
  const panel = screen.getByLabelText('Chi tiết ngày đang chọn')
  expect(await within(panel).findByRole('link', { name: 'P3D-151226-PICK' })).toBeInTheDocument()
  expect(api.getCalendar).toHaveBeenCalledTimes(2)
})
