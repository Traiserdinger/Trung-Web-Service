import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TrackView } from '../shared/orderStatus'
import { saveRecentOrder } from '../lib/recentOrders'
import TrackPage from './TrackPage'

const view = (over: Partial<TrackView> = {}): TrackView => ({
  code: 'P3D-241124-AB12',
  createdAt: '2026-11-24T03:00:00Z',
  material: 'PETG',
  colorName: 'Đen',
  colorHex: '#1f1f1f',
  quantity: 2,
  items: [],
  estimateTotal: 150000,
  finalTotal: null,
  status: 'printing',
  events: [
    { status: 'received', note: null, at: '2026-11-24T03:00:00Z' },
    { status: 'paid', note: 'cũ', at: '2026-11-24T04:00:00Z' },
    { status: 'paid', note: '<b>x</b>\ny', at: '2026-11-24T05:30:00Z' },
    { status: 'printing', note: null, at: '2026-11-24T06:00:00Z' },
  ],
  ...over,
})

function mockFetch(body: unknown) {
  const f = vi.fn(async () => new Response(JSON.stringify(body)))
  vi.stubGlobal('fetch', f)
  return f
}

async function submit(code = 'P3D-241124-AB12', phone = '0913014605') {
  const user = userEvent.setup()
  const c = screen.getByLabelText('Mã đơn') as HTMLInputElement
  await user.clear(c)
  await user.type(c, code)
  await user.type(screen.getByLabelText('Số điện thoại'), phone)
  await user.click(screen.getByRole('button', { name: 'Tra cứu' }))
}

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  window.history.pushState({}, '', '/')
})

describe('TrackPage', () => {
  it('prefills the code from ?ma=', () => {
    window.history.pushState({}, '', '/tra-cuu?ma=P3D-241124-AB12')
    render(<TrackPage />)
    expect(screen.getByLabelText('Mã đơn')).toHaveValue('P3D-241124-AB12')
    expect(screen.getByLabelText('Số điện thoại')).toHaveAttribute('type', 'tel')
  })

  it('shows passed steps with ✓, current with aria-current, upcoming not reached', async () => {
    const f = mockFetch({ ok: true, order: view() })
    render(<TrackPage />)
    await submit()
    const cur = await screen.findByText('Đang in 3D', { selector: '[aria-current="step"] *' })
    expect(cur.closest('[aria-current="step"]')).toHaveTextContent('●')
    const items = screen.getAllByRole('listitem')
    const byLabel = (l: string) => items.find((i) => within(i).queryByText(l))!
    expect(byLabel('Đã nhận đơn')).toHaveTextContent('✓')
    expect(byLabel('Đang thanh toán')).toHaveTextContent('✓')
    expect(byLabel('Hoàn tất')).toHaveTextContent('○')
    expect(byLabel('Hoàn tất')).not.toHaveAttribute('aria-current')
    expect(byLabel('Đã nhận đơn')).toHaveTextContent('24/11 10:00')
    expect(screen.getByText('150.000đ')).toBeInTheDocument()
    expect(f).toHaveBeenCalledWith('/api/track', expect.objectContaining({ method: 'POST' }))
  })

  it('renders the latest note per step as plain text', async () => {
    mockFetch({ ok: true, order: view() })
    const { container } = render(<TrackPage />)
    await submit()
    await screen.findByText('Đang thanh toán')
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByText((_, el) => el?.textContent === '<b>x</b>\ny' && el.children.length === 0)).toBeInTheDocument()
    expect(screen.queryByText('cũ')).toBeNull()
  })

  it('shows the cancelled box instead of the step list', async () => {
    mockFetch({
      ok: true,
      order: view({
        status: 'cancelled',
        events: [
          { status: 'received', note: null, at: '2026-11-24T03:00:00Z' },
          { status: 'cancelled', note: 'Hết vật liệu', at: '2026-11-24T05:30:00Z' },
        ],
      }),
    })
    render(<TrackPage />)
    await submit()
    expect(await screen.findByText('Đơn đã huỷ')).toBeInTheDocument()
    expect(screen.getByText('Hết vật liệu')).toBeInTheDocument()
    expect(screen.getByText(/24\/11 12:30/)).toBeInTheDocument()
    expect(screen.queryByText('Đang giao hàng')).toBeNull()
  })

  it('shows the error in role=alert on ok:false', async () => {
    mockFetch({ ok: false, error: 'Không tìm thấy đơn.' })
    render(<TrackPage />)
    await submit()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tìm thấy đơn.'))
  })

  it('shows the network error when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('x'))))
    render(<TrackPage />)
    await submit()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không gửi được, kiểm tra mạng và thử lại'))
  })

  it('shows recent orders and fills code on click', async () => {
    saveRecentOrder({ code: 'P3D-241124-AB12', createdAt: '2026-11-24T03:00:00Z', summary: '2 file · PETG' })
    render(<TrackPage />)
    expect(screen.getByText('Đơn đã gửi từ máy này')).toBeInTheDocument()
    const row = screen.getByRole('button', { name: /P3D-241124-AB12 · 24\/11 · 2 file · PETG/ })
    await userEvent.setup().click(row)
    expect(screen.getByLabelText('Mã đơn')).toHaveValue('P3D-241124-AB12')
    expect(screen.getByLabelText('Số điện thoại')).toHaveFocus()
    expect(screen.getByLabelText('Số điện thoại')).toHaveValue('')
  })

  it('clear removes recent orders', async () => {
    saveRecentOrder({ code: 'P3D-241124-AB12', createdAt: '2026-11-24T03:00:00Z', summary: 'x' })
    render(<TrackPage />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Xoá danh sách' }))
    expect(screen.queryByText('Đơn đã gửi từ máy này')).not.toBeInTheDocument()
    expect(localStorage.getItem('recentOrders')).toBeNull()
  })

  it('shows item names and quantities', async () => {
    mockFetch({ ok: true, order: view({ items: [{ name: 'a.stl', quantity: 2 }, { name: 'b.stl', quantity: 1 }] }) })
    render(<TrackPage />)
    await submit()
    expect(await screen.findByText('a.stl ×2')).toBeInTheDocument()
    expect(screen.getByText('b.stl ×1')).toBeInTheDocument()
  })

  it('hiển thị thành tiền và ẩn tạm tính khi đã chốt giá (finalTotal !== null)', async () => {
    mockFetch({ ok: true, order: view({ estimateTotal: 120000, finalTotal: 145000 }) })
    render(<TrackPage />)
    await submit()
    expect(await screen.findByText(/thành tiền/)).toBeInTheDocument()
    expect(screen.getByText('145.000đ')).toBeInTheDocument()
    expect(screen.queryByText(/tạm tính/)).not.toBeInTheDocument()
    expect(screen.queryByText('120.000đ')).not.toBeInTheDocument()
  })

  it('vẫn hiển thị tạm tính khi chưa chốt giá (finalTotal === null)', async () => {
    mockFetch({ ok: true, order: view({ estimateTotal: 120000, finalTotal: null }) })
    render(<TrackPage />)
    await submit()
    expect(await screen.findByText(/tạm tính/)).toBeInTheDocument()
    expect(screen.getByText('120.000đ')).toBeInTheDocument()
    expect(screen.queryByText(/thành tiền/)).not.toBeInTheDocument()
  })

  it('hiển thị đủ 7 bước theo thứ tự, đơn printed: 4 bước đầu xong, bước 5 hiện tại', async () => {
    mockFetch({
      ok: true,
      order: view({
        status: 'printed',
        events: [
          { status: 'received', note: null, at: '2026-11-24T03:00:00Z' },
          { status: 'paid', note: null, at: '2026-11-24T04:00:00Z' },
          { status: 'confirmed', note: null, at: '2026-11-24T05:00:00Z' },
          { status: 'printing', note: null, at: '2026-11-24T06:00:00Z' },
          { status: 'printed', note: null, at: '2026-11-24T07:00:00Z' },
        ],
      }),
    })
    render(<TrackPage />)
    await submit()
    const cur = await screen.findByText('Đã in 3D', { selector: '[aria-current="step"] *' })
    expect(cur.closest('[aria-current="step"]')).toHaveTextContent('●')

    const result = screen.getByRole('region', { name: 'Kết quả tra cứu' })
    const items = within(result).getAllByRole('listitem')
    const expectedLabels = [
      'Đã nhận đơn',
      'Đang thanh toán',
      'Đã thanh toán',
      'Đang in 3D',
      'Đã in 3D',
      'Đang giao hàng',
      'Hoàn tất',
    ]
    expect(items).toHaveLength(7)
    expect(items.map((el) => el.querySelector('p span')?.textContent)).toEqual(expectedLabels)

    for (let i = 0; i < 4; i++) {
      expect(items[i]).toHaveTextContent('✓')
      expect(items[i]).not.toHaveAttribute('aria-current')
    }
    expect(items[4]).toHaveAttribute('aria-current', 'step')
    expect(items[4]).toHaveTextContent('●')
    for (let i = 5; i < 7; i++) {
      expect(items[i]).toHaveTextContent('○')
      expect(items[i]).not.toHaveAttribute('aria-current')
    }
  })

  describe('bước thanh toán của đơn thu sau', () => {
    const cod = (paid: boolean | undefined) =>
      view({
        status: 'shipping',
        paid,
        events: [
          { status: 'received', note: null, at: '2026-12-08T01:00:00Z' },
          { status: 'printing', note: null, at: '2026-12-08T02:00:00Z' },
          { status: 'printed', note: null, at: '2026-12-08T08:00:00Z' },
          { status: 'shipping', note: 'Giao SPX, thu hộ', at: '2026-12-08T09:00:00Z' },
        ],
      })
    const stepOf = (l: string) => screen.getAllByRole('listitem').find((i) => within(i).queryByText(l))!

    it('chưa thu tiền (paid: false): hai bước thanh toán không có ✓, các bước khác đã qua vẫn ✓', async () => {
      mockFetch({ ok: true, order: cod(false) })
      render(<TrackPage />)
      await submit()
      await screen.findByText('Đang giao hàng', { selector: '[aria-current="step"] *' })
      expect(stepOf('Đang thanh toán')).not.toHaveTextContent('✓')
      expect(stepOf('Đã thanh toán')).not.toHaveTextContent('✓')
      expect(stepOf('Đã thanh toán')).toHaveTextContent('○')
      expect(stepOf('Đã nhận đơn')).toHaveTextContent('✓')
      expect(stepOf('Đã in 3D')).toHaveTextContent('✓')
    })

    it('đã thu tiền (paid: true): hai bước thanh toán có ✓', async () => {
      mockFetch({ ok: true, order: cod(true) })
      render(<TrackPage />)
      await submit()
      await screen.findByText('Đang giao hàng', { selector: '[aria-current="step"] *' })
      expect(stepOf('Đang thanh toán')).toHaveTextContent('✓')
      expect(stepOf('Đã thanh toán')).toHaveTextContent('✓')
    })

    it('đơn đang ở bước Đang thanh toán và chưa thu tiền: bước đó vẫn là bước hiện tại', async () => {
      mockFetch({ ok: true, order: view({ status: 'paid', paid: false }) })
      render(<TrackPage />)
      await submit()
      expect(await screen.findByText('Đang thanh toán', { selector: '[aria-current="step"] *' })).toBeInTheDocument()
    })
  })
})
