-- Read-only performance diagnostics for WMS; no changes to stock or indexes.
-- Run selectively in SQL Editor. Do not execute EXPLAIN ANALYZE on production
-- while 504 timeouts occur. Use query plans from staging.
SELECT
  queryid,calls,
  round(mean_exec_time::numeric,2) AS avg_ms,
  round(total_exec_time::numeric,0) AS total_ms,
  rows
FROM pg_stat_statements
WHERE query ILIKE '%wms_stock_positions%'
ORDER BY total_exec_time DESC LIMIT 20;

SELECT indexname,indexdef
FROM pg_indexes
WHERE schemaname='public' AND tablename='wms_stock_positions'
ORDER BY indexname;

SELECT relname,n_live_tup,n_dead_tup,last_autoanalyze,last_autovacuum
FROM pg_stat_user_tables
WHERE schemaname='public' AND relname='wms_stock_positions';
