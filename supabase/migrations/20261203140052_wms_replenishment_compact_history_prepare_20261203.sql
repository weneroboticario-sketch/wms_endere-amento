-- PREPARACAO ADITIVA: nenhuma tarefa, requisicao ou evento e removido aqui.
-- A tabela compacta nao substitui backup restauravel dos dados originais.
-- Revisar em staging antes de aplicar em producao.

begin;

create table if not exists public.wms_replenishment_compact_history (
  request_id text primary key,
  task_id uuid,
  warehouse_code text not null,
  sku text not null,
  product_name text,
  source_status text not null,
  task_status text not null,
  requested_qty numeric,
  fulfilled_qty numeric,
  requester_id text,
  requester_name text,
  responsible_id text,
  responsible_name text,
  requested_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  source_export_batch_id text,
  captacao_debito_quantidade numeric,
  loja_credito_quantidade numeric,
  task_history_event_count bigint not null default 0,
  task_history_last_at timestamptz,
  task_history_last_status text,
  summarized_at timestamptz not null default now()
);

comment on table public.wms_replenishment_compact_history is
  'Resumo operacional de reposicoes encerradas. Nao e backup integral nem autoriza exclusoes automaticamente.';

create index if not exists idx_wms_replenishment_compact_history_warehouse_date
  on public.wms_replenishment_compact_history (warehouse_code, completed_at desc);

alter table public.wms_replenishment_compact_history enable row level security;
revoke all on public.wms_replenishment_compact_history from public, anon, authenticated;
grant select on public.wms_replenishment_compact_history to authenticated;

do $policy$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='public'
      and tablename='wms_replenishment_compact_history'
      and policyname='wms_replenishment_compact_history_read'
  ) then
    create policy wms_replenishment_compact_history_read
      on public.wms_replenishment_compact_history
      for select to authenticated
      using (private.can_access_warehouse(warehouse_code));
  end if;
end
$policy$;

-- Escopo conservador: reposicao e tarefa CONCLUIDAS ha pelo menos 30 dias,
-- sem exclusao logica, testes ou referencias diretas de caixa/chat/WhatsApp.
insert into public.wms_replenishment_compact_history (
  request_id, task_id, warehouse_code, sku, product_name, source_status, task_status,
  requested_qty, fulfilled_qty, requester_id, requester_name,
  responsible_id, responsible_name, requested_at, started_at, completed_at,
  source_export_batch_id, captacao_debito_quantidade, loja_credito_quantidade,
  task_history_event_count, task_history_last_at, task_history_last_status
)
select
  r.id, t.id, r.warehouse_code, r.codigo_material, r.nome_material,
  r.status, t.status::text, r.quantidade_solicitada, r.quantidade_atendida,
  r.solicitado_por_id, r.solicitado_por_nome, r.responsavel_id, r.responsavel_nome,
  r.created_at, r.started_at, coalesce(r.finished_at,t.data_conclusao),
  r.export_batch_id, r.captacao_debito_quantidade, r.loja_credito_quantidade,
  coalesce(h.events,0), h.last_event_at, h.last_status
from public.wms_replenishment_requests r
join public.operacao_tarefas t
  on t.referencia_tipo='REPOSICAO' and t.referencia_id=r.id
left join lateral (
  select count(*)::bigint as events, max(th.data_evento) as last_event_at,
    (array_agg(th.status_novo::text order by th.data_evento desc, th.id desc))[1] as last_status
  from public.operacao_tarefas_historico th where th.tarefa_id=t.id
) h on true
where r.status='CONCLUIDO'
  and t.status='CONCLUIDA'
  and r.warehouse_code is not null
  and r.codigo_material is not null
  and coalesce(r.is_deleted,false)=false
  and coalesce(r.is_test,false)=false
  and coalesce(r.finished_at,r.created_at)<now()-interval '30 days'
  and coalesce(t.data_conclusao,t.data_criacao)<now()-interval '30 days'
  and not exists (select 1 from public.wms_caixa_requests c where c.replenishment_id=r.id or c.task_id=t.id)
  and not exists (select 1 from public.wms_assisted_request_items a where a.task_id=t.id)
  and not exists (select 1 from public.wms_chat_requests c where c.linked_task_id=t.id)
on conflict (request_id) do nothing;

commit;

-- VERIFICACAO (executar a parte): 
-- select count(*), min(completed_at), max(completed_at)
-- from public.wms_replenishment_compact_history;
-- select count(*) from public.wms_replenishment_compact_history s
-- left join public.wms_replenishment_requests r on r.id=s.request_id
-- where r.id is null; -- deve ser 0 ANTES de qualquer exclusao.
