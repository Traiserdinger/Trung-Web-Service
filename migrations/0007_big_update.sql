-- Big Update Admin Dashboard (spec §6): mở rộng CHECK trạng thái (thêm confirmed, printed),
-- thêm các cột due_date, print_started_at, paid_at cho orders và tạo bảng filament_spools.
--
-- Lưu ý: đây là ngoại lệ có chủ đích với quy ước "migration chỉ thêm" ở 0001_init.sql.
-- SQLite/D1 không sửa được CHECK trên cột có sẵn nên phải dựng lại bảng orders và order_events.
-- Không xoá hay đổi tên cột nào; mọi cột cũ được giữ nguyên định nghĩa và copy tường minh.
-- Đơn cũ đang ở trạng thái 'paid' được chuyển sang 'confirmed' theo quyết định của chủ
-- (trước 07/12/2026 nhãn của 'paid' là "Đã thanh toán"). Lịch sử trong order_events giữ nguyên.

CREATE TABLE orders_new (
  code TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  order_type TEXT NOT NULL,
  consult_reasons TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT,
  customer_note TEXT,
  settings TEXT,
  dims TEXT,
  surface_area REAL,
  volume REAL,
  scale REAL,
  estimate TEXT,
  color_id INTEGER,
  color_name TEXT,
  color_hex TEXT,
  file_name TEXT,
  file_size INTEGER,
  file_delivery TEXT,
  file_status TEXT,
  drive_url TEXT,
  fingerprint TEXT,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','paid','confirmed','printing','printed','shipping','done','cancelled')),
  status_updated_at TEXT NOT NULL,
  delivery_method TEXT NOT NULL DEFAULT 'staff'
    CHECK (delivery_method IN ('pickup','staff','spx')),
  pickup_store TEXT,
  delivery_address TEXT,
  final_total INTEGER,
  final_grams REAL,
  final_hours REAL,
  final_material_color TEXT,
  due_date TEXT,
  print_started_at TEXT,
  paid_at TEXT
);

INSERT INTO orders_new (
  code, created_at, order_type, consult_reasons, customer_name, customer_phone,
  customer_email, customer_note, settings, dims, surface_area, volume, scale,
  estimate, color_id, color_name, color_hex, file_name, file_size, file_delivery,
  file_status, drive_url, fingerprint, status, status_updated_at,
  delivery_method, pickup_store, delivery_address,
  final_total, final_grams, final_hours, final_material_color
)
SELECT
  code, created_at, order_type, consult_reasons, customer_name, customer_phone,
  customer_email, customer_note, settings, dims, surface_area, volume, scale,
  estimate, color_id, color_name, color_hex, file_name, file_size, file_delivery,
  file_status, drive_url, fingerprint,
  CASE status WHEN 'paid' THEN 'confirmed' ELSE status END,
  status_updated_at,
  delivery_method, pickup_store, delivery_address,
  final_total, final_grams, final_hours, final_material_color
FROM orders;

-- Backfill mốc in và mốc thu tiền từ lịch sử order_events hiện có (chỉ cập nhật dòng còn NULL).
UPDATE orders_new SET print_started_at = (
  SELECT MAX(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status = 'printing'
)
WHERE status IN ('printing','shipping','done') AND print_started_at IS NULL;

UPDATE orders_new SET paid_at = COALESCE(
  (SELECT MIN(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status = 'paid'),
  (SELECT MIN(created_at) FROM order_events e WHERE e.order_code = orders_new.code AND e.status IN ('printing','shipping','done')),
  status_updated_at
)
WHERE status IN ('confirmed','printing','shipping','done') AND paid_at IS NULL;

DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;

CREATE INDEX idx_orders_created_at ON orders (created_at);
CREATE INDEX idx_orders_customer_phone ON orders (customer_phone);
CREATE INDEX idx_orders_due_date ON orders (due_date);
CREATE INDEX idx_orders_print_started_at ON orders (print_started_at);
CREATE INDEX idx_orders_paid_at ON orders (paid_at);

CREATE TABLE order_events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('received','paid','confirmed','printing','printed','shipping','done','cancelled')),
  note TEXT,
  created_at TEXT NOT NULL,
  email_sent INTEGER
);

INSERT INTO order_events_new (id, order_code, status, note, created_at, email_sent)
SELECT id, order_code, status, note, created_at, email_sent
FROM order_events;

DROP TABLE order_events;
ALTER TABLE order_events_new RENAME TO order_events;

CREATE INDEX idx_order_events_order_code ON order_events (order_code);

CREATE TABLE filament_spools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchased_at TEXT NOT NULL,      -- YYYY-MM-DD giờ VN
  color_id INTEGER,
  color_name TEXT NOT NULL,
  color_hex TEXT,
  material TEXT NOT NULL DEFAULT 'PLA',
  weight_grams REAL NOT NULL DEFAULT 1000,
  price_vnd INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL         -- ISO UTC
);
CREATE INDEX idx_filament_spools_purchased_at ON filament_spools (purchased_at);
