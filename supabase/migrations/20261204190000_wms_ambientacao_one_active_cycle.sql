-- Only one active Ambientação cycle per VD; completed cycles remain in history.
-- Does not delete plans or affect warehouse stock.
CREATE UNIQUE INDEX IF NOT EXISTS wms_ambientacao_one_active_per_warehouse
ON public.wms_ambientacao_plans (warehouse_code)
WHERE status IN ('RASCUNHO','EM_ANDAMENTO');
