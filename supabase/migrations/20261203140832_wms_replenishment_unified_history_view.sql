-- Consulta unificada, apenas leitura; nao altera saldos nem apaga registros.
-- SECURITY INVOKER preserva as politicas RLS nas tabelas de origem.
begin;

create or replace view public.wms_replenishment_history_unified
with (security_invoker = true) as
select
  r.id as request_id,
  r.warehouse_code,
  r.codigo_material as sku,
  r.nome_material as product_name,
  r.status as source_status,
  r.quantidade_solicitada as requested_qty,
  r.quantidade_atendida as fulfilled_qty,
  r.solicitado_por_id as requester_id,
  r.solicitado_por_nome as requester_name,
  r.responsavel_id as responsible_id,
  r.responsavel_nome as responsible_name,
  r.created_at as requested_at,
  coalesce(r.finished_at, r.updated_at) as completed_at,
  r.export_batch_id as source_export_batch_id,
  coalesce(s.task_history_event_count,0)::bigint as task_history_event_count,
  'operational'::text as record_source
from public.wms_replenishment_requests r
left join public.wms_replenishment_compact_history s on s.request_id=r.id
where r.status in ('CONCLUIDO','ENTREGUE_NA_LOJA')
  and coalesce(r.is_deleted,false)=false

union all

select
  s.request_id, s.warehouse_code, s.sku, s.product_name, s.source_status,
  s.requested_qty, s.fulfilled_qty,
  s.requester_id, s.requester_name, s.responsible_id, s.responsible_name,
  s.requested_at, s.completed_at, s.source_export_batch_id,
  s.task_history_event_count, 'compact'::text as record_source
from public.wms_replenishment_compact_history s
where not exists (
  select 1 from public.wms_replenishment_requests r
  where r.id=s.request_id
);

comment on view public.wms_replenishment_history_unified is
  'Historico unico de reposicoes concluidas: consulta fonte operacional e usa resumo apenas quando o pedido original nao existir.';

revoke all on public.wms_replenishment_history_unified from public, anon, authenticated;
grant select on public.wms_replenishment_history_unified to authenticated;

commit;
