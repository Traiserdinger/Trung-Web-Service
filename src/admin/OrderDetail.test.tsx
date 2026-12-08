import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { OrderDetail } from './OrderDetail.tsx'

vi.mock('./adminApi.ts')

const order: api.OrderRow = {
  code: 'P3D-261124-AAAA', createdAt: '2026-11-24T01:00:00Z', orderType: 'print', consultReasons: null,
  customerName: 'An', customerPhone: '0901234567', customerEmail: 'an@example.com', customerNote: null,
  settings: null, dims: null, surfaceArea: null, volume: null, scale: null, estimate: null, colorId: 1,
  colorName: 'Đen', colorHex: '#1f1f1f', fileName: 'a.stl', fileSize: 10, fileDelivery: 'drive', fileStatus: 'saved',
  driveUrl: 'javascript:alert(1)', fingerprint: null, deliveryMethod: 'staff', pickupStore: null, deliveryAddress: null, status: 'received', statusUpdatedAt: '2026-11-24T01:00:00Z',
}
const ev0: api.OrderEvent = { id: 1, orderCode: order.code, status: 'received', note: null, createdAt: '2026-11-24T01:00:00Z', emailSent: null }

it("đổi sang 'Đang giao hàng' + ghi chú → setStatus và timeline thêm dòng", async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'shipping', note: 'GHN 123', emailSent: 1 },
    order: { status: 'shipping', printStartedAt: null, paidAt: null, finalHours: null },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'shipping')
  await u.type(screen.getByLabelText('Ghi chú'), 'GHN 123')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'shipping', 'GHN 123', { sendEmail: true })
  expect(await screen.findByText('GHN 123')).toBeInTheDocument()
  expect(screen.getByText('Email đã gửi')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getByText(/khách sẽ thấy/)).toBeInTheDocument()
})

it('nút xoá chỉ bật khi gõ đúng mã', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await u.click(await screen.findByRole('button', { name: 'Xoá đơn rác' }))
  const del = screen.getByRole('button', { name: 'Xoá đơn' })
  expect(del).toBeDisabled()
  await u.type(screen.getByLabelText('Mã đơn xác nhận'), 'P3D-261124-AAA')
  expect(del).toBeDisabled()
  await u.type(screen.getByLabelText('Mã đơn xác nhận'), 'A')
  expect(del).toBeEnabled()
})

it('driveUrl không phải https thì không thành link', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.queryByRole('link', { name: /javascript/ })).toBeNull()
})

it('đổi code mà tải lỗi → không còn hiện đơn cũ', async () => {
  vi.mocked(api.getOrder).mockReset().mockResolvedValueOnce({ order, events: [ev0], files: [], items: [] }).mockRejectedValueOnce(new Error('Lỗi 404'))
  const { rerender } = render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  rerender(<OrderDetail code="P3D-261124-ZZZZ" />)
  expect(await screen.findByText('Lỗi 404')).toBeInTheDocument()
  expect(screen.queryByText('Dòng thời gian')).toBeNull()
  expect(screen.queryByText(order.code)).toBeNull()
})

it('đơn giao bởi nhân viên chưa có địa chỉ → hiện dòng Nhận hàng', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.getByText('Nhận hàng')).toBeInTheDocument()
  expect(screen.getByText('Nhân viên giao hàng · Chưa có địa chỉ')).toBeInTheDocument()
})

it('đơn nhận tại cửa hàng Đinh Hòa → hiện địa chỉ cửa hàng', async () => {
  const pickup = { ...order, deliveryMethod: 'pickup', pickupStore: 'dinh-hoa' }
  vi.mocked(api.getOrder).mockResolvedValue({ order: pickup, events: [ev0], files: [], items: [] })
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.getByText('Nhận tại cửa hàng · 26 Đinh Hòa, Phường Phú Định, TP.HCM')).toBeInTheDocument()
})

it('chọn Đang thanh toán → prefill 4 ô thông số chốt, gửi quote + sendEmail khi submit', async () => {
  const withEst: api.OrderRow = {
    ...order,
    settings: JSON.stringify({ material: 'PLA', layerHeight: 0.2, infillPercent: 20, wallLoops: 2, quantity: 1 }),
    estimate: JSON.stringify({ total: 120_000, grams: 42, timeSec: 5400 }),
  }
  vi.mocked(api.getOrder).mockResolvedValue({ order: withEst, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'paid', note: 'Mời chuyển khoản', emailSent: 1 },
    order: { status: 'paid', printStartedAt: null, paidAt: null, finalHours: 2 },
    quote: { finalTotal: 150_000, finalGrams: 50, finalHours: 2, finalMaterialColor: 'PLA - Đen' },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  const checkbox = screen.getByRole('checkbox', { name: /Gửi email cho khách \(an@example\.com\)/ })
  expect(checkbox).not.toBeChecked()

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'paid')
  expect(checkbox).toBeChecked()
  expect(screen.getByLabelText('Tổng tiền (VNĐ)')).toHaveValue('120000')
  expect(screen.getByLabelText('Số gram nhựa (g)')).toHaveValue('42')
  expect(screen.getByLabelText('Số giờ in (giờ)')).toHaveValue('1,5')
  expect(screen.getByLabelText('Loại nhựa + màu')).toHaveValue('PLA - Đen')

  await u.clear(screen.getByLabelText('Tổng tiền (VNĐ)'))
  await u.type(screen.getByLabelText('Tổng tiền (VNĐ)'), '150000')
  await u.clear(screen.getByLabelText('Số gram nhựa (g)'))
  await u.type(screen.getByLabelText('Số gram nhựa (g)'), '50')
  await u.clear(screen.getByLabelText('Số giờ in (giờ)'))
  await u.type(screen.getByLabelText('Số giờ in (giờ)'), '2')
  await u.type(screen.getByLabelText('Ghi chú'), 'Mời chuyển khoản')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'paid', 'Mời chuyển khoản', {
    sendEmail: true,
    quote: { total: 150_000, grams: 50, hours: 2, materialColor: 'PLA - Đen' },
  })
  expect(await screen.findByText('Thông số chốt')).toBeInTheDocument()
  expect(screen.getByText('150.000đ')).toBeInTheDocument()
  expect(screen.getByText('Tạm tính ban đầu')).toBeInTheDocument()
})

it('bỏ tick checkbox Gửi email → gọi setStatus với sendEmail: false', async () => {
  const withHours: api.OrderRow = { ...order, finalHours: 2 }
  vi.mocked(api.getOrder).mockResolvedValue({ order: withHours, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'printing', note: null, emailSent: null },
    order: { status: 'printing', printStartedAt: '2026-11-24T02:00:00Z', paidAt: null, finalHours: 2 },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'printing')
  const checkbox = screen.getByRole('checkbox', { name: /Gửi email cho khách/ })
  expect(checkbox).toBeChecked()
  await u.click(checkbox)
  expect(checkbox).not.toBeChecked()
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'printing', undefined, { sendEmail: false })
})

it('đơn không có email → ẩn checkbox, hiện câu thông báo và gửi sendEmail: false', async () => {
  const noEmail: api.OrderRow = { ...order, customerEmail: null, finalHours: 2 }
  vi.mocked(api.getOrder).mockResolvedValue({ order: noEmail, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'printing', note: null, emailSent: null },
    order: { status: 'printing', printStartedAt: '2026-11-24T02:00:00Z', paidAt: null, finalHours: 2 },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.queryByRole('checkbox', { name: /Gửi email/ })).toBeNull()
  expect(screen.getByText('Đơn này không có email khách — chỉ lưu hệ thống.')).toBeInTheDocument()
  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'printing')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'printing', undefined, { sendEmail: false })
})

it('nút Nhập/Sửa thông số chốt gọi updateQuote và cập nhật khối Thông số chốt', async () => {
  const withEst: api.OrderRow = {
    ...order,
    settings: JSON.stringify({ material: 'PLA', layerHeight: 0.2, infillPercent: 20, wallLoops: 2, quantity: 1 }),
    estimate: JSON.stringify({ total: 100_000, grams: 30, timeSec: 3600 }),
  }
  vi.mocked(api.getOrder).mockResolvedValue({ order: withEst, events: [ev0], files: [], items: [] })
  vi.mocked(api.updateQuote).mockResolvedValue({
    quote: { finalTotal: 135_000, finalGrams: 40, finalHours: 1.75, finalMaterialColor: 'PETG - Đen' },
    emailSent: false,
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.click(screen.getByRole('button', { name: 'Nhập thông số chốt' }))
  const resendCheckbox = screen.getByRole('checkbox', { name: /Gửi lại email yêu cầu thanh toán cho khách \(an@example\.com\)/ })
  expect(resendCheckbox).not.toBeChecked()

  await u.clear(screen.getByLabelText('Tổng tiền (VNĐ)'))
  await u.type(screen.getByLabelText('Tổng tiền (VNĐ)'), '135000')
  await u.clear(screen.getByLabelText('Số gram nhựa (g)'))
  await u.type(screen.getByLabelText('Số gram nhựa (g)'), '40')
  await u.clear(screen.getByLabelText('Số giờ in (giờ)'))
  await u.type(screen.getByLabelText('Số giờ in (giờ)'), '1.75')
  await u.clear(screen.getByLabelText('Loại nhựa + màu'))
  await u.type(screen.getByLabelText('Loại nhựa + màu'), 'PETG - Đen')
  await u.click(screen.getByRole('button', { name: 'Lưu' }))

  expect(api.updateQuote).toHaveBeenCalledWith(order.code, {
    total: 135_000,
    grams: 40,
    hours: 1.75,
    materialColor: 'PETG - Đen',
    note: undefined,
    sendEmail: false,
  })
  expect(await screen.findByText('Thông số chốt')).toBeInTheDocument()
  expect(screen.getByText('135.000đ')).toBeInTheDocument()
  expect(screen.getByText('40 g')).toBeInTheDocument()
  expect(screen.getByText('1,75 giờ')).toBeInTheDocument()
  expect(screen.getByText('PETG - Đen')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sửa thông số chốt' })).toBeInTheDocument()
})

it('chọn Đang thanh toán mà thiếu thông số chốt → hiện lỗi tiếng Việt, không gọi setStatus', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockClear()
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'paid')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Tổng tiền chốt phải là số nguyên từ 1.000đ đến 1.000.000.000đ.')
  expect(api.setStatus).not.toHaveBeenCalled()
})

it('gõ 150.000 (dấu chấm ngăn hàng nghìn) và 42,5 / 2,5 (dấu phẩy) → parse đúng 150.000đ, hiện preview và chặn số < 1.000đ', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'paid', note: null, emailSent: 1 },
    order: { status: 'paid', printStartedAt: null, paidAt: null, finalHours: 2.5 },
    quote: { finalTotal: 150_000, finalGrams: 42.5, finalHours: 2.5, finalMaterialColor: 'PLA - Đen' },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'paid')
  await u.type(screen.getByLabelText('Tổng tiền (VNĐ)'), '150')
  await u.type(screen.getByLabelText('Số gram nhựa (g)'), '42,5')
  await u.type(screen.getByLabelText('Số giờ in (giờ)'), '2,5')
  await u.clear(screen.getByLabelText('Loại nhựa + màu'))
  await u.type(screen.getByLabelText('Loại nhựa + màu'), 'PLA - Đen')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(screen.getByRole('alert')).toHaveTextContent('1.000đ')
  expect(api.setStatus).not.toHaveBeenCalled()

  await u.clear(screen.getByLabelText('Tổng tiền (VNĐ)'))
  await u.type(screen.getByLabelText('Tổng tiền (VNĐ)'), '150.000')
  expect(screen.getByText('= 150.000đ')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'paid', undefined, {
    sendEmail: true,
    quote: { total: 150_000, grams: 42.5, hours: 2.5, materialColor: 'PLA - Đen' },
  })
})

it('đơn đang ở paid: sửa thông số chốt → StatusForm đồng bộ ngay giá trị mới', async () => {
  const paidOrder: api.OrderRow = {
    ...order,
    status: 'paid',
    finalTotal: 150_000,
    finalGrams: 50,
    finalHours: 2,
    finalMaterialColor: 'PLA - Đen',
  }
  vi.mocked(api.getOrder).mockResolvedValue({ order: paidOrder, events: [ev0], files: [], items: [] })
  vi.mocked(api.updateQuote).mockResolvedValue({
    quote: { finalTotal: 180_000, finalGrams: 65, finalHours: 2.5, finalMaterialColor: 'PETG - Trắng' },
    emailSent: false,
  })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'paid', note: 'Cập nhật ghi chú', emailSent: null },
    order: { status: 'paid', printStartedAt: null, paidAt: null, finalHours: 2.5 },
    quote: { finalTotal: 180_000, finalGrams: 65, finalHours: 2.5, finalMaterialColor: 'PETG - Trắng' },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.click(screen.getByRole('button', { name: 'Sửa thông số chốt' }))
  const inlineForm = screen.getByRole('button', { name: 'Lưu' }).closest('form')!
  await u.clear(within(inlineForm).getByLabelText('Tổng tiền (VNĐ)'))
  await u.type(within(inlineForm).getByLabelText('Tổng tiền (VNĐ)'), '180000')
  await u.clear(within(inlineForm).getByLabelText('Số gram nhựa (g)'))
  await u.type(within(inlineForm).getByLabelText('Số gram nhựa (g)'), '65')
  await u.clear(within(inlineForm).getByLabelText('Số giờ in (giờ)'))
  await u.type(within(inlineForm).getByLabelText('Số giờ in (giờ)'), '2.5')
  await u.clear(within(inlineForm).getByLabelText('Loại nhựa + màu'))
  await u.type(within(inlineForm).getByLabelText('Loại nhựa + màu'), 'PETG - Trắng')
  await u.click(within(inlineForm).getByRole('button', { name: 'Lưu' }))

  expect(await screen.findByText('180.000đ')).toBeInTheDocument()
  expect(screen.getByLabelText('Tổng tiền (VNĐ)')).toHaveValue('180000')
  expect(screen.getByLabelText('Số gram nhựa (g)')).toHaveValue('65')
  expect(screen.getByLabelText('Số giờ in (giờ)')).toHaveValue('2,5')
  expect(screen.getByLabelText('Loại nhựa + màu')).toHaveValue('PETG - Trắng')

  await u.type(screen.getByLabelText('Ghi chú'), 'Cập nhật ghi chú')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))
  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'paid', 'Cập nhật ghi chú', {
    sendEmail: false,
    quote: { total: 180_000, grams: 65, hours: 2.5, materialColor: 'PETG - Trắng' },
  })
})

it('updateQuote có sendEmail: true nhưng emailSent: false → vẫn cập nhật giá chốt và hiện cảnh báo', async () => {
  const withEst: api.OrderRow = {
    ...order,
    settings: JSON.stringify({ material: 'PLA', layerHeight: 0.2, infillPercent: 20, wallLoops: 2, quantity: 1 }),
    estimate: JSON.stringify({ total: 100_000, grams: 30, timeSec: 3600 }),
  }
  vi.mocked(api.getOrder).mockResolvedValue({ order: withEst, events: [ev0], files: [], items: [] })
  vi.mocked(api.updateQuote).mockResolvedValue({
    quote: { finalTotal: 135_000, finalGrams: 30, finalHours: 1, finalMaterialColor: 'PLA - Đen' },
    emailSent: false,
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.click(screen.getByRole('button', { name: 'Nhập thông số chốt' }))
  await u.clear(screen.getByLabelText('Tổng tiền (VNĐ)'))
  await u.type(screen.getByLabelText('Tổng tiền (VNĐ)'), '135000')
  await u.click(screen.getByRole('checkbox', { name: /Gửi lại email yêu cầu thanh toán/ }))
  await u.click(screen.getByRole('button', { name: 'Lưu' }))

  expect(await screen.findByText('135.000đ')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('Đã lưu thông số chốt, nhưng không gửi được email cho khách.')
})

it('chọn Đang in 3D khi đơn chưa có giờ in → ô "Số giờ in (giờ)" bắt buộc; để trống bấm Cập nhật → báo lỗi, không gọi API', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockClear()
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'printing')
  const hoursInput = screen.getByLabelText('Số giờ in (giờ)')
  expect(hoursInput).toHaveValue('')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(screen.getByRole('alert')).toHaveTextContent('Thời gian in phải lớn hơn 0 và không quá 10.000 giờ')
  expect(api.setStatus).not.toHaveBeenCalled()
})

it('nhập 3,5 giờ → POST /status body có hours: 3.5', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'printing', note: null, emailSent: 1 },
    order: { status: 'printing', printStartedAt: '2026-11-24T02:00:00Z', paidAt: null, finalHours: 3.5 },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'printing')
  await u.type(screen.getByLabelText('Số giờ in (giờ)'), '3,5')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'printing', undefined, {
    sendEmail: true,
    hours: 3.5,
  })
})

it('đơn đã có final_hours 4.5 → ô giờ in điền sẵn 4,5; không đổi thì không gửi hours', async () => {
  const withHours: api.OrderRow = { ...order, finalHours: 4.5 }
  vi.mocked(api.getOrder).mockResolvedValue({ order: withHours, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'printing', note: null, emailSent: 1 },
    order: { status: 'printing', printStartedAt: '2026-11-24T02:00:00Z', paidAt: null, finalHours: 4.5 },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'printing')
  expect(screen.getByLabelText('Số giờ in (giờ)')).toHaveValue('4,5')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'printing', undefined, {
    sendEmail: true,
  })
})

it('chọn Hoàn tất khi chưa thu tiền → có ô tick "Đã thu tiền" (mặc định bỏ tick); tick → body có markPaid: true', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'done', note: null, emailSent: 1 },
    order: { status: 'done', printStartedAt: null, paidAt: '2026-11-24T08:30:00Z', finalHours: null },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'done')
  const markPaidBox = screen.getByRole('checkbox', { name: 'Đã thu tiền' })
  expect(markPaidBox).not.toBeChecked()
  await u.click(markPaidBox)
  expect(markPaidBox).toBeChecked()
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(api.setStatus).toHaveBeenCalledWith(order.code, 'done', undefined, {
    sendEmail: true,
    markPaid: true,
  })
})

it('đơn đã thu tiền → không có ô tick đó', async () => {
  const paidOrder: api.OrderRow = { ...order, paidAt: '2026-11-24T02:00:00Z' }
  vi.mocked(api.getOrder).mockResolvedValue({ order: paidOrder, events: [ev0], files: [], items: [] })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'done')
  expect(screen.queryByRole('checkbox', { name: 'Đã thu tiền' })).toBeNull()
})

it('khối Thanh toán: đơn đang in chưa thu → "Chưa thu tiền" + nút "Đánh dấu đã thu tiền" → PATCH /payment { paid: true } → hiện "Đã thu tiền lúc dd/MM HH:mm"', async () => {
  const printingOrder: api.OrderRow = { ...order, status: 'printing', finalHours: 4 }
  vi.mocked(api.getOrder).mockResolvedValue({ order: printingOrder, events: [ev0], files: [], items: [] })
  vi.mocked(api.setPayment).mockResolvedValue({ paidAt: '2026-11-24T02:15:00Z' })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  expect(screen.getByText('Chưa thu tiền')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Đánh dấu đã thu tiền' }))

  expect(api.setPayment).toHaveBeenCalledWith(order.code, true)
  expect(await screen.findByText('Đã thu tiền lúc 24/11 09:15')).toBeInTheDocument()
})

it('khối Thanh toán: đơn ở Đã nhận / Đang thanh toán chưa thu → không hiện nút "Đánh dấu đã thu tiền"', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order: { ...order, status: 'received' }, events: [ev0], files: [], items: [] })
  const { unmount } = render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.getByText('Chưa thu tiền')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Đánh dấu đã thu tiền' })).toBeNull()
  unmount()

  vi.mocked(api.getOrder).mockResolvedValue({ order: { ...order, status: 'paid' }, events: [ev0], files: [], items: [] })
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')
  expect(screen.getByText('Chưa thu tiền')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Đánh dấu đã thu tiền' })).toBeNull()
})

it('"Bỏ đánh dấu" cần xác nhận rồi PATCH { paid: false }', async () => {
  const paidOrder: api.OrderRow = { ...order, paidAt: '2026-11-24T02:15:00Z' }
  vi.mocked(api.getOrder).mockResolvedValue({ order: paidOrder, events: [ev0], files: [], items: [] })
  vi.mocked(api.setPayment).mockClear().mockResolvedValue({ paidAt: null })
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const u = userEvent.setup()
  try {
    render(<OrderDetail code={order.code} />)
    await screen.findByText('Đã thu tiền lúc 24/11 09:15')

    await u.click(screen.getByRole('button', { name: 'Bỏ đánh dấu' }))
    expect(confirmSpy).toHaveBeenCalledWith('Bỏ đánh dấu đã thu tiền cho đơn này?')
    expect(api.setPayment).not.toHaveBeenCalled()

    await u.click(screen.getByRole('button', { name: 'Bỏ đánh dấu' }))
    expect(api.setPayment).toHaveBeenCalledWith(order.code, false)
    expect(await screen.findByText('Chưa thu tiền')).toBeInTheDocument()
  } finally {
    confirmSpy.mockRestore()
  }
})

it('đơn đã huỷ: khối Thanh toán không có nút', async () => {
  const cancelledOrder: api.OrderRow = { ...order, status: 'cancelled' }
  vi.mocked(api.getOrder).mockResolvedValue({ order: cancelledOrder, events: [ev0], files: [], items: [] })
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  expect(screen.getByText('Chưa thu tiền')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Đánh dấu đã thu tiền' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Bỏ đánh dấu' })).toBeNull()
})

it('sau khi đổi trạng thái, paidAt trong khối Thanh toán cập nhật theo order snapshot trả về', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setStatus).mockResolvedValue({
    event: { ...ev0, id: 2, status: 'confirmed', note: null, emailSent: 1 },
    order: { status: 'confirmed', printStartedAt: null, paidAt: '2026-11-24T03:05:00Z', finalHours: null },
  })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Chưa thu tiền')

  await u.selectOptions(screen.getByLabelText('Trạng thái mới'), 'confirmed')
  await u.click(screen.getByRole('button', { name: 'Cập nhật' }))

  expect(await screen.findByText('Đã thu tiền lúc 24/11 10:05')).toBeInTheDocument()
})

it('Ngày khách cần (Deadline): chọn ngày rồi Lưu → gọi setSchedule; bấm Xoá → gọi setSchedule(code, null)', async () => {
  vi.mocked(api.getOrder).mockResolvedValue({ order, events: [ev0], files: [], items: [] })
  vi.mocked(api.setSchedule)
    .mockResolvedValueOnce({ dueDate: '2026-12-20' })
    .mockResolvedValueOnce({ dueDate: null })
  const u = userEvent.setup()
  render(<OrderDetail code={order.code} />)
  await screen.findByText('Dòng thời gian')

  const dateInput = screen.getByLabelText('Ngày khách cần')
  expect(dateInput).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Xoá hạn giao' })).toBeNull()

  await u.type(dateInput, '2026-12-20')
  await u.click(screen.getByRole('button', { name: 'Lưu hạn giao' }))
  expect(api.setSchedule).toHaveBeenCalledWith(order.code, '2026-12-20')

  const clearBtn = await screen.findByRole('button', { name: 'Xoá hạn giao' })
  await u.click(clearBtn)
  expect(api.setSchedule).toHaveBeenLastCalledWith(order.code, null)
  expect(screen.queryByRole('button', { name: 'Xoá hạn giao' })).toBeNull()
})
