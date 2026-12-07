-- Thông số chốt thực tế sau khi kiểm tra file / slice. Chỉ thêm.
ALTER TABLE orders ADD COLUMN final_total INTEGER;
ALTER TABLE orders ADD COLUMN final_grams REAL;
ALTER TABLE orders ADD COLUMN final_hours REAL;
ALTER TABLE orders ADD COLUMN final_material_color TEXT;
