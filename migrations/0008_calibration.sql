-- Bổ sung cờ loại đơn khỏi mẫu hiệu chỉnh và bảng lưu hệ số hiệu chỉnh báo giá.
ALTER TABLE orders ADD COLUMN calibration_excluded INTEGER NOT NULL DEFAULT 0;

CREATE TABLE calibration_settings (
  material TEXT PRIMARY KEY CHECK (material IN ('ALL', 'PLA', 'PETG')),
  grams_factor REAL NOT NULL DEFAULT 1,
  hours_factor REAL NOT NULL DEFAULT 1,
  sample_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
