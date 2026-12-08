-- Chạy lại sau khi cả hai Worker đã lên bản mới để bù print_started_at cho các đơn
-- bị chuyển sang 'printing' trong khoảng hở giữa lúc chạy migration 0007 và lúc Worker mới lên.
-- Chỉ cập nhật dòng có print_started_at IS NULL nên chạy lại bao nhiêu lần cũng an toàn.
--
-- Cách chạy:
--   npx wrangler d1 execute DB --remote --file scripts/backfill-0007.sql

UPDATE orders SET print_started_at = (
  SELECT MAX(created_at) FROM order_events e WHERE e.order_code = orders.code AND e.status = 'printing'
)
WHERE status IN ('printing','printed','shipping','done') AND print_started_at IS NULL;
