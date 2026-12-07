// Thông tin liên hệ và nơi nhận đơn. Trung tự sửa file này.

export const contactConfig = {
  name: 'Nguyễn Đức Trung',
  phone: '0913014605',
  zaloUrl: 'https://zalo.me/0913014605',
  email: 'minhlaductrung@gmail.com',
  githubUrl: 'https://github.com/Traiserdinger',
  /** URL Web app (.../exec) của Google Apps Script. Giờ chỉ là nơi trình duyệt tải file STL lên (cần vé do Worker cấp); đơn hàng gửi cho Worker và lưu trong D1. Dán vào sau khi deploy (docs/setup-apps-script.md) */
  appsScriptUrl:
    'https://script.google.com/macros/s/AKfycbyvHRfr8muFpvZDPBpha7SIMfya90zrxprtobUleQaB8JPxewNo9rzOpszdGGFpO0lw2Q/exec',
  /** Cloudflare Turnstile site key (tuỳ chọn). Để trống = tắt Turnstile */
  turnstileSiteKey: '',
}

/** Cửa hàng để khách đến nhận hàng. Trung tự sửa địa chỉ ở đây; mã `id` thì giữ nguyên vì được lưu vào đơn. */
export const stores: { id: 'ba-to' | 'dinh-hoa'; address: string }[] = [
  { id: 'ba-to', address: '267B Ba Tơ, Phường Bình Đông, TP.HCM' },
  { id: 'dinh-hoa', address: '26 Đinh Hòa, Phường Phú Định, TP.HCM' },
]

/** Tài khoản nhận chuyển khoản VietQR. Trung tự sửa ở đây khi đổi tài khoản. */
export const bankConfig = {
  bankId: 'VCB',
  bankName: 'Vietcombank',
  accountNo: '1023240446',
  accountName: 'NGUYEN DUC TRUNG',
}
