-- WMS: PREVIA SOMENTE LEITURA. NAO EXCLUI NENHUM REGISTRO.
-- Amostragem SYSTEM(0.5) = blocos fisicos, nao 0,5% garantido nem amostra uniforme.
-- Uma correspondencia ativa e a existencia do lote sao pre-condicoes,
-- mas NAO tornam a exclusao automaticamente segura (faltam backup e rastreabilidade).
-- Escopo deliberadamente restrito: VDCG, CAPTACAO, zero, antigo, sem endereco e sem hash.
BEGIN READ ONLY;
SET LOCAL statement_timeout='6s';

WITH candidates AS MATERIALIZED (
  SELECT s.id, s.warehouse_code, s.source_type,
         s.codigo_material, COALESCE(s.codigo_endereco,'') AS address_key,
         s.batch_id
  FROM public.wms_stock_positions AS s TABLESAMPLE SYSTEM (0.5)
  WHERE s.warehouse_code='VDCG'
    AND s.source_type='CAPTACAO'
    AND s.active IS FALSE
    AND s.archived IS FALSE
    AND COALESCE(s.total_fisico,0)=0
    AND COALESCE(s.total_alocado,0)=0
    AND COALESCE(s.total_disponivel,0)=0
    AND COALESCE(s.codigo_endereco,'')=''
    AND COALESCE(s.record_hash,'')=''
    AND s.updated_at < now()-interval '90 days'
  LIMIT 300
),
assessed AS (
  SELECT c.*,
    EXISTS (
      SELECT 1 FROM public.wms_stock_positions active_row
      WHERE active_row.warehouse_code=c.warehouse_code
        AND active_row.source_type=c.source_type
        AND active_row.codigo_material=c.codigo_material
        AND COALESCE(active_row.codigo_endereco,'')=c.address_key
        AND active_row.active IS TRUE
        AND active_row.id<>c.id
    ) AS has_live_counterpart,
    EXISTS (
      SELECT 1 FROM public.wms_stock_import_batches batch
      WHERE batch.id=c.batch_id
        AND batch.warehouse_code=c.warehouse_code
        AND batch.source_type=c.source_type
    ) AS has_matching_import_batch
  FROM candidates c
)
SELECT COUNT(*) AS inspected_in_sample,
       COUNT(*) FILTER (WHERE has_live_counterpart) AS with_live_same_sku_and_address,
       COUNT(*) FILTER (WHERE NOT has_live_counterpart) AS WITHOUT_LIVE_COUNTERPART_BLOCKED,
       COUNT(*) FILTER (WHERE has_matching_import_batch) AS with_import_batch,
       COUNT(*) FILTER (WHERE NOT has_matching_import_batch) AS WITHOUT_BATCH_BLOCKED,
       COUNT(*) FILTER (WHERE has_live_counterpart AND has_matching_import_batch) AS passed_initial_checks_NOT_APPROVED_TO_DELETE
FROM assessed;

COMMIT;
