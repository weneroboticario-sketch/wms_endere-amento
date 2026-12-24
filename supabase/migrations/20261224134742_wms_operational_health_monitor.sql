-- WMS operational monitoring: isolated device telemetry and read-only management audit.
create table if not exists public.wms_device_health (
  user_id text not null,
  warehouse_code text not null,
  device_id uuid not null,
  device_kind text not null check (device_kind in ('PC','MOB')),
  queue_state text not null check (queue_state in ('confirmed','reconnecting','offline','not_loaded')),
  release text not null check (length(release)<=64),
  recent_errors integer not null default 0 check (recent_errors between 0 and 100),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, warehouse_code, device_id)
);
alter table public.wms_device_health enable row level security;
revoke all on public.wms_device_health from public, anon, authenticated;
grant select, insert, update on public.wms_device_health to authenticated;
create index if not exists wms_device_health_warehouse_seen_idx on public.wms_device_health(warehouse_code,last_seen_at desc);
create policy wms_device_health_read on public.wms_device_health for select to authenticated
using (warehouse_code = any((select private.current_wms_allowed_warehouses())::text[])
  and (user_id = (select private.current_wms_profile_id()) or (select private.current_wms_role())='ADMINISTRADOR'));
create policy wms_device_health_insert on public.wms_device_health for insert to authenticated
with check (user_id=(select private.current_wms_profile_id()) and warehouse_code=any((select private.current_wms_allowed_warehouses())::text[]));
create policy wms_device_health_update on public.wms_device_health for update to authenticated
using (user_id=(select private.current_wms_profile_id()) and warehouse_code=any((select private.current_wms_allowed_warehouses())::text[]))
with check (user_id=(select private.current_wms_profile_id()) and warehouse_code=any((select private.current_wms_allowed_warehouses())::text[]));
create or replace function private.stamp_wms_device_health() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.last_seen_at:=pg_catalog.clock_timestamp();
 return new;
end $$;
revoke execute on function private.stamp_wms_device_health() from public, anon, authenticated;
create trigger stamp_wms_device_health before insert or update on public.wms_device_health for each row execute function private.stamp_wms_device_health();

create or replace function public.wms_operational_health(p_warehouse_code text default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_allowed text[] := private.current_wms_allowed_warehouses();
  v_day date := (now() at time zone 'America/Cuiaba')::date;
  v_start timestamptz := v_day::timestamp at time zone 'America/Cuiaba';
  v_end timestamptz := (v_day+1)::timestamp at time zone 'America/Cuiaba';
  v_result jsonb;
begin
  if auth.uid() is null or private.current_wms_profile_id() is null or private.current_wms_role() is distinct from 'ADMINISTRADOR'
     or (p_warehouse_code is not null and not coalesce(p_warehouse_code=any(v_allowed),false)) then
    raise exception 'Diagnóstico restrito à administração do estoque.' using errcode='42501';
  end if;
  with req as materialized (
    select * from public.wms_replenishment_requests r
    where r.warehouse_code=any(v_allowed) and (p_warehouse_code is null or r.warehouse_code=p_warehouse_code)
      and not coalesce(r.is_deleted,false) and not coalesce(r.is_test,false)
  ), pending as materialized (
    select * from req where status in ('CONCLUIDO','ENTREGUE_NA_LOJA') and quantidade_atendida>0 and export_batch_id is null and exported_at is null
  ), entries as materialized (
    select b.id batch_id,b.warehouse_code, j->>'id' request_id, j->>'status' entry_status, j->>'codigo_material' sku,
      j->'quantidade_atendida' qty
    from public.wms_replenishment_export_batches b
    cross join lateral jsonb_array_elements(case when jsonb_typeof(b.requests)='array' then b.requests else '[]'::jsonb end) j
    where b.warehouse_code=any(v_allowed) and (p_warehouse_code is null or b.warehouse_code=p_warehouse_code)
       and b.created_at>=now()-interval '30 days'
  ), duplicates as (
    select warehouse_code,request_id,count(*) n from entries where nullif(request_id,'') is not null
    group by warehouse_code,request_id having count(*)>1
  ), inconsistencies as (
    select e.* from entries e left join req r on r.id=e.request_id and r.warehouse_code=e.warehouse_code
    where r.id is null or e.entry_status not in ('CONCLUIDO','ENTREGUE_NA_LOJA')
      or r.status not in ('CONCLUIDO','ENTREGUE_NA_LOJA') or r.export_batch_id is distinct from e.batch_id or r.exported_at is null
      or e.qty is distinct from to_jsonb(r.quantidade_atendida) or e.sku is distinct from r.codigo_material
  ), stock as materialized (
    select warehouse_code,codigo_material,nome_material,total_disponivel,codigo_endereco,
      (nullif(btrim(codigo_endereco),'') is not null or
       (nullif(btrim(estacao),'') is not null and nullif(btrim(rack),'') is not null and nullif(btrim(linha),'') is not null and nullif(btrim(coluna),'') is not null)) as located
    from public.wms_stock_positions where warehouse_code=any(v_allowed)
      and (p_warehouse_code is null or warehouse_code=p_warehouse_code) and source_type='CAPTACAO'
      and active and not coalesce(archived,false)
  ), imports as (
    select distinct on (warehouse_code,source_type) warehouse_code,source_type,status,import_mode,created_at,finished_at,imported_rows,ignored_rows,error_rows,negative_rows
    from public.wms_stock_import_batches where warehouse_code=any(v_allowed) and (p_warehouse_code is null or warehouse_code=p_warehouse_code)
      and not coalesce(archived,false) order by warehouse_code,source_type,created_at desc
  ), activity as (
    select coalesce(nullif(completed_by_name,''),'Sem autoria') as collaborator,count(*) as completed,sum(quantidade_atendida) as units
    from req where status in ('CONCLUIDO','ENTREGUE_NA_LOJA') and finished_at>=v_start and finished_at<v_end group by 1
  )
  select jsonb_build_object(
    'generated_at',now(),'date',v_day,
    'pending_export_count',(select count(*) from pending),
    'pending_export_units',(select coalesce(sum(quantidade_atendida),0) from pending),
    'pending_export_rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select warehouse_code,codigo_material,nome_material,quantidade_atendida,completed_by_name,finished_at from pending order by finished_at nulls first limit 30) x),
    'duplicate_export_count',(select count(*) from duplicates),
    'duplicate_export_rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select * from duplicates order by n desc limit 30) x),
    'inconsistent_export_count',(select count(*) from inconsistencies),
    'inconsistent_export_rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select warehouse_code,sku,request_id,batch_id from inconsistencies limit 30) x),
    'stock_unlocated_count',(select count(*) from stock where total_disponivel>0 and not located),
    'stock_zero_located_count',(select count(*) from stock where total_disponivel=0 and located),
    'stock_unlocated_rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select warehouse_code,codigo_material,nome_material,total_disponivel from stock where total_disponivel>0 and not located order by total_disponivel desc limit 30) x),
    'stock_zero_located_rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select warehouse_code,codigo_material,nome_material,codigo_endereco from stock where total_disponivel=0 and located order by codigo_material limit 30) x),
    'imports',(select coalesce(jsonb_agg(to_jsonb(imports)),'[]'::jsonb) from imports),
    'today_requested',(select count(*) from req where created_at>=v_start and created_at<v_end),
    'today_completed',(select count(*) from req where status in ('CONCLUIDO','ENTREGUE_NA_LOJA') and finished_at>=v_start and finished_at<v_end),
    'today_exported',(select count(*) from req where exported_at>=v_start and exported_at<v_end),
    'activity',(select coalesce(jsonb_agg(to_jsonb(activity) order by completed desc),'[]'::jsonb) from activity),
    'devices',(select coalesce(jsonb_agg(to_jsonb(d) order by last_seen_at desc),'[]'::jsonb) from (
      select user_id,warehouse_code,device_id,device_kind,queue_state,release,recent_errors,last_seen_at,
       case when last_seen_at>=now()-interval '6 minutes' then 'recent' when last_seen_at>=now()-interval '15 minutes' then 'delayed' else 'absent' end contact
      from public.wms_device_health where warehouse_code=any(v_allowed) and (p_warehouse_code is null or warehouse_code=p_warehouse_code)
      and last_seen_at>=now()-interval '7 days' order by last_seen_at desc limit 200
    ) d)
  ) into v_result;
  return v_result;
end $$;
revoke execute on function public.wms_operational_health(text) from public, anon, authenticated;
grant execute on function public.wms_operational_health(text) to authenticated;
