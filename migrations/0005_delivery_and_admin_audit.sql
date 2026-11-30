-- Cách nhận hàng (spec §6.4) và lịch sử thao tác admin (spec §9.3). Chỉ thêm.
ALTER TABLE orders ADD COLUMN delivery_method TEXT NOT NULL DEFAULT 'staff'
  CHECK (delivery_method IN ('pickup','staff','spx'));
ALTER TABLE orders ADD COLUMN pickup_store TEXT;
ALTER TABLE orders ADD COLUMN delivery_address TEXT;

ALTER TABLE admin_codes ADD COLUMN email TEXT;

CREATE TABLE admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,          -- ISO
  actor TEXT NOT NULL,       -- email admin
  action TEXT NOT NULL,      -- 'order.status' | 'order.delete' | 'color.create' | 'color.update' | 'color.reorder'
  target TEXT NOT NULL,      -- mã đơn hoặc id màu
  detail TEXT NOT NULL,      -- JSON: trước/sau
  notified INTEGER           -- 1 đã gửi mail cho chủ, 0 lỗi, NULL không cần gửi
);
CREATE INDEX idx_admin_audit_at ON admin_audit (at);
