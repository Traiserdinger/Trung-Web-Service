// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { formatHoursVi, paymentEmail, vietQrUrl } from './paymentEmail.ts'

describe('vietQrUrl', () => {
  it('tạo đúng URL VietQR động từ bankConfig', () => {
    expect(vietQrUrl(145000, 'P3D-261207-AB12')).toBe(
      'https://img.vietqr.io/image/VCB-1023240446-compact2.png?amount=145000&addInfo=P3D-261207-AB12&accountName=NGUYEN%20DUC%20TRUNG',
    )
  })

  it('làm tròn số tiền về số nguyên', () => {
    expect(vietQrUrl(145000.6, 'P3D-261207-AB12')).toContain('amount=145001&')
  })
})

describe('formatHoursVi', () => {
  it('định dạng số giờ nguyên và lẻ kiểu Việt', () => {
    expect(formatHoursVi(2)).toBe('2 giờ')
    expect(formatHoursVi(2.5)).toBe('2,5 giờ (2 giờ 30 phút)')
    expect(formatHoursVi(0.5)).toBe('0,5 giờ (30 phút)')
    expect(formatHoursVi(1.25)).toBe('1,25 giờ (1 giờ 15 phút)')
    expect(formatHoursVi(0.004)).toBe('1 phút')
  })
})

describe('paymentEmail', () => {
  const baseOrder = {
    code: 'P3D-261207-AB12',
    customerName: 'Nguyễn An',
    customerEmail: 'an@example.com',
  }
  const baseQuote = {
    total: 145000,
    grams: 42.5,
    hours: 2.5,
    materialColor: 'PLA - Đen',
  }

  it('tạo đúng subject, to, nội dung 4 thông số, STK, VietQR, tra cứu và Zalo', () => {
    const mail = paymentEmail(baseOrder, baseQuote, null, 'https://site.test/')

    expect(mail.to).toBe('an@example.com')
    expect(mail.subject).toBe('[In 3D Trung] Yêu cầu thanh toán đơn P3D-261207-AB12')

    const expectedQr = vietQrUrl(145000, 'P3D-261207-AB12')
    const expectedQrAttr = expectedQr.replace(/&/g, '&amp;')

    for (const body of [mail.text, mail.html]) {
      expect(body).toContain('Nguyễn An')
      expect(body).toContain('145.000đ')
      expect(body).toContain('42,5 g')
      expect(body).toContain('2,5 giờ (2 giờ 30 phút)')
      expect(body).toContain('PLA - Đen')
      expect(body).toContain('Vietcombank')
      expect(body).toContain('1023240446')
      expect(body).toContain('NGUYEN DUC TRUNG')
      expect(body).toContain('P3D-261207-AB12')
      expect(body).toContain('Sau khi nhận được thanh toán, mình sẽ tiến hành in ngay.')
      expect(body).toContain('https://site.test/tra-cuu?ma=P3D-261207-AB12')
      expect(body).toContain('0913014605')
    }

    expect(mail.html).toContain('<img')
    expect(mail.html).toContain(`src="${expectedQrAttr}"`)
    expect(mail.html).toContain('width="240"')
  })

  it('hiển thị ghi chú ở cả html và text khi có note', () => {
    const mail = paymentEmail(baseOrder, baseQuote, 'Gói kỹ giúp mình nhé', 'https://site.test')
    expect(mail.text).toContain('Gói kỹ giúp mình nhé')
    expect(mail.html).toContain('Gói kỹ giúp mình nhé')
  })

  it('giữ to = null khi đơn không có email', () => {
    const mail = paymentEmail({ ...baseOrder, customerEmail: null }, baseQuote, null, 'https://site.test')
    expect(mail.to).toBeNull()
  })

  it('escape HTML cho dữ liệu người dùng để chống HTML injection', () => {
    const mail = paymentEmail(
      {
        code: 'P3D-261207-"<AB>',
        customerName: '<script>alert(1)</script>',
        customerEmail: 'an@example.com',
      },
      {
        total: 145000,
        grams: 42.5,
        hours: 2,
        materialColor: 'PLA & "Đen"',
      },
      '<img src=x onerror=1>',
      'https://site.test',
    )

    expect(mail.html).not.toContain('<script>')
    expect(mail.html).not.toContain('<img src=x')
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(mail.html).toContain('PLA &amp; &quot;Đen&quot;')
    expect(mail.html).toContain('&lt;img src=x onerror=1&gt;')
    expect(mail.html).toContain('P3D-261207-&quot;&lt;AB&gt;')
  })
})
