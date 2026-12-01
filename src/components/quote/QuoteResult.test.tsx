import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MeshStats } from '../../utils/meshAnalysis'
import type { QuoteState } from '../../utils/quoteState'
import { QuoteResult } from './QuoteResult'

const stats: MeshStats = {
  dims: { length: 10, width: 10, height: 10 },
  surfaceArea: 600,
  volume: 1000,
  signedVolume: 1000,
  isWatertight: true,
  overhangArea: 0,
  triangleCount: 12,
}

const quote: QuoteState = {
  orderType: 'quote',
  consultReasons: [],
  estimate: {
    grams: 27.3,
    timeSec: 3900,
    layers: 50,
    plates: 1,
    copiesPerPlate: 1,
    shellVolume: 594,
    infillVolume: 60.9,
    partVolume: 654.9,
  },
  price: { materialCost: 12285, minutes: 65, timeFee: 3700, total: 32000, rangeLow: 26000, rangeHigh: 39000 },
}

describe('QuoteResult', () => {
  it('shows the estimate, price range and the print button for a quote', () => {
    render(<QuoteResult quote={quote} stats={stats} onSubmit={vi.fn()} />)
    expect(screen.getByText('Tạm tính')).toBeInTheDocument()
    expect(screen.getByText('32.000đ')).toBeInTheDocument()
    expect(screen.getByText(/26\.000đ – 39\.000đ/)).toBeInTheDocument()
    expect(screen.getByText(/1 giờ 05 phút/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu in' })).toBeInTheDocument()
  })

  it('shows reasons and the consult button, without a price, for a consult order', () => {
    const consult: QuoteState = { orderType: 'consult', consultReasons: ['ABS'], estimate: null, price: null }
    render(<QuoteResult quote={consult} stats={stats} onSubmit={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu tư vấn' })).toBeInTheDocument()
    expect(screen.queryByText(/Tạm tính/)).not.toBeInTheDocument()
    expect(screen.getByText(/ABS/)).toBeInTheDocument()
  })

  it('explains the TPU consult reason', () => {
    const consult: QuoteState = { orderType: 'consult', consultReasons: ['TPU'], estimate: null, price: null }
    render(<QuoteResult quote={consult} stats={stats} onSubmit={vi.fn()} />)
    expect(screen.getByText('TPU: vật liệu dẻo, cần tư vấn trước khi in')).toBeInTheDocument()
  })

  it('QuoteResult shows savings lines', () => {
    render(<QuoteResult quote={quote} stats={null} onSubmit={vi.fn()} savings={8000} separateTotal={40000} pending={false} />)
    expect(screen.getByText('In riêng từng món: 40.000đ → Gộp chung bàn: 32.000đ')).toBeInTheDocument()
    expect(screen.getByText('Bạn tiết kiệm 8.000đ')).toBeInTheDocument()
  })

  it('shows the arranging state instead of a price while pending', () => {
    const waiting: QuoteState = { orderType: 'quote', consultReasons: [], estimate: null, price: null }
    render(<QuoteResult quote={waiting} stats={null} onSubmit={vi.fn()} savings={null} separateTotal={null} pending />)
    expect(screen.getByText('Đang xếp bàn…')).toBeInTheDocument()
    expect(screen.queryByText(/Cần tư vấn/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu in' })).toBeDisabled()
  })

  it('shows the opening-price label before it ends', () => {
    render(<QuoteResult quote={quote} stats={stats} onSubmit={vi.fn()} now={new Date('2027-01-15T10:00:00+07:00')} />)
    expect(screen.getByText('Giá khai trương – áp dụng đến hết 31/01/2027')).toBeInTheDocument()
  })

  it('hides the opening-price label after it ends', () => {
    render(<QuoteResult quote={quote} stats={stats} onSubmit={vi.fn()} now={new Date('2027-02-01T08:00:00+07:00')} />)
    expect(screen.queryByText(/Giá khai trương/)).toBeNull()
  })

  it('no opening-price label on consult or pending', () => {
    const now = new Date('2027-01-15T10:00:00+07:00')
    const consult: QuoteState = { orderType: 'consult', consultReasons: ['ABS'], estimate: null, price: null }
    const { unmount } = render(<QuoteResult quote={consult} stats={stats} onSubmit={vi.fn()} now={now} />)
    expect(screen.queryByText(/Giá khai trương/)).toBeNull()
    unmount()
    render(<QuoteResult quote={quote} stats={null} onSubmit={vi.fn()} pending now={now} />)
    expect(screen.queryByText(/Giá khai trương/)).toBeNull()
  })

  it('hides the savings lines without savings', () => {
    render(<QuoteResult quote={quote} stats={stats} onSubmit={vi.fn()} savings={null} separateTotal={null} pending={false} />)
    expect(screen.queryByText(/Bạn tiết kiệm/)).toBeNull()
  })
})
