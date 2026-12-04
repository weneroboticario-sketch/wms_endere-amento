-- Optional optimization candidate. DO NOT run against production until isolated benchmarks pass.
-- pg_stat_statements: low-availability WMS query, 3,722 historical calls,
-- mean 1,369 ms as measured on 2026-12-04.
-- Scope only active, sellable stock to avoid indexing ~1M inactive records.
-- Must run outside a transaction: CREATE INDEX CONCURRENTLY cannot run inside BEGIN.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_wms_active_sellable_availability
 ON public.wms_stock_positions (warehouse_code, source_type, total_disponivel, codigo_material)
 WHERE active IS TRUE AND is_sellable IS TRUE;

-- Compare EXPLAIN (ANALYZE, BUFFERS) before and after on a staging data restore.
-- If no improvement, DROP INDEX CONCURRENTLY IF EXISTS public.idx_wms_active_sellable_availability;
