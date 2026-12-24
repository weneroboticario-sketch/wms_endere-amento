create or replace function public.wms_product_priority_dashboard(p_warehouse_code text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR']),false)
 or not coalesce(p_warehouse_code=any(private.current_wms_allowed_warehouses()),false) then
 raise exception 'Acesso restrito à gestão do estoque.' using errcode='42501'; end if;
 if p_warehouse_code<>'VDCG' then return jsonb_build_object('available',false,'reason','Base complementar ainda não importada para este estoque.'); end if;
 with sources as materialized (
  select distinct on(source_type) id,source_type,status,created_at,finished_at
  from public.wms_stock_import_batches where warehouse_code=p_warehouse_code and source_type in ('CAPTACAO','LOJA') and not coalesce(archived,false)
  order by source_type,created_at desc nulls last,id desc
 ), ready as materialized (
  select s.*, status='COMPLETED' and finished_at is not null and finished_at>=now()-interval '4 hours' and not exists(select 1 from public.wms_stock_import_batches b where b.warehouse_code=p_warehouse_code and b.source_type=s.source_type and b.status='PROCESSING' and not coalesce(b.archived,false)) as confirmed from sources s
 ), catalog as materialized (
  select * from public.wms_product_intelligence where warehouse_code=p_warehouse_code
 ), candidates as materialized (
  select * from catalog where forecast_daily_demand>0 and not is_antilhas
 ), positions as materialized (
  select c.sku,s.source_type,
    case when bool_and(coalesce(b.confirmed,false) and s.last_seen_batch_id is not distinct from b.id and s.total_disponivel is not null and s.total_disponivel>=0)
       and count(distinct s.codigo_material)=1 then sum(s.total_disponivel) end available,
    bool_and(s.is_sellable is true) sellable,
    min(nullif(btrim(s.codigo_endereco),'')) filter(where s.total_disponivel>0 and nullif(btrim(s.codigo_endereco),'') is not null) location
  from candidates c
  join public.wms_stock_positions s on s.warehouse_code=p_warehouse_code and s.active is true and s.archived is not true and s.source_type in ('CAPTACAO','LOJA')
   and s.codigo_material=any(array[c.sku,ltrim(c.sku,'0')])
  left join ready b on b.source_type=s.source_type
  group by c.sku,s.source_type
 ), open_requests as materialized (
  select ltrim(codigo_material,'0') sku,count(*) n from public.wms_replenishment_requests
  where warehouse_code=p_warehouse_code and status in ('PENDENTE','ATRIBUIDO','EM_SEPARACAO','ATENDIDO_PARCIAL','SEPARADO')
   and not coalesce(is_deleted,false) and not coalesce(is_test,false) and not coalesce(archived,false)
  group by 1
 ), assessed as materialized (
  select c.sku,c.product_description,c.brand,c.category,c.abc_class,c.perfumery_segment,c.forecast_daily_demand,c.source_at,c.target_coverage_days,
   l.available store_available,cap.available capture_available,
   case when l.available is not null then round(l.available/c.forecast_daily_demand,1) end store_coverage_days,
   case when cap.available is not null then cap.location end capture_location,
   coalesce(o.n,0) open_requests,
   case
   when c.source_at < now()-interval '7 days' then 'PREVISAO_DESATUALIZADA'
   when l.available is null or cap.available is null then 'BASE_NAO_CONFIRMADA'
   when l.sellable is not true or cap.sellable is not true then 'NAO_COMERCIAL_CONFIRMADO'
   when l.available=0 and cap.available=0 then 'RUPTURA'
   when l.available/c.forecast_daily_demand<=7 and cap.available>0 and cap.location is null then 'CONFERIR_ENDERECO'
   when l.available/c.forecast_daily_demand<=7 and coalesce(o.n,0)>0 then 'EM_ATENDIMENTO'
   when l.available/c.forecast_daily_demand<=7 and cap.available>0 then 'ABASTECER'
   when l.available/c.forecast_daily_demand<=7 then 'COBERTURA_BAIXA'
   else 'NORMAL' end situation
  from candidates c left join positions l on l.sku=c.sku and l.source_type='LOJA'
   left join positions cap on cap.sku=c.sku and cap.source_type='CAPTACAO'
   left join open_requests o on o.sku=ltrim(c.sku,'0')
 ), summary as (
  select situation,count(*) n from assessed group by situation
 ), top_actions as (
  select * from (select a.*,row_number() over(partition by situation order by forecast_daily_demand desc,sku) priority_rank from assessed a where situation in ('RUPTURA','CONFERIR_ENDERECO','ABASTECER','EM_ATENDIMENTO','COBERTURA_BAIXA','BASE_NAO_CONFIRMADA','PREVISAO_DESATUALIZADA')) ranked where priority_rank<=15
  order by case situation when 'RUPTURA' then 1 when 'ABASTECER' then 2 when 'CONFERIR_ENDERECO' then 3 when 'COBERTURA_BAIXA' then 4 when 'EM_ATENDIMENTO' then 5 else 6 end,forecast_daily_demand desc,sku
 ), today as (
  select date_trunc('day',now() at time zone 'America/Cuiaba') at time zone 'America/Cuiaba' start_at
 ), events as (
  select r.solicitado_por_id actor_id,coalesce(nullif(r.solicitado_por_nome,''),'Sem autoria') actor_name,coalesce(c.category,'Não classificado') category,1 requested,0 completed,0::numeric units
  from public.wms_replenishment_requests r left join catalog c on c.sku=case when length(r.codigo_material)<5 then lpad(r.codigo_material,5,'0') else r.codigo_material end cross join today
  where r.warehouse_code=p_warehouse_code and r.created_at>=today.start_at and not coalesce(r.is_deleted,false) and not coalesce(r.is_test,false) and not coalesce(r.archived,false)
  union all
  select r.completed_by_id,coalesce(nullif(r.completed_by_name,''),'Sem autoria'),coalesce(c.category,'Não classificado'),0,1,coalesce(r.quantidade_atendida,0)
  from public.wms_replenishment_requests r left join catalog c on c.sku=case when length(r.codigo_material)<5 then lpad(r.codigo_material,5,'0') else r.codigo_material end cross join today
  where r.warehouse_code=p_warehouse_code and r.finished_at>=today.start_at and r.status in ('CONCLUIDO','ENTREGUE_NA_LOJA') and not coalesce(r.is_deleted,false) and not coalesce(r.is_test,false) and not coalesce(r.archived,false)
 ), activity as (
  select actor_id,actor_name,category,sum(requested) requested,sum(completed) completed,sum(units) units from events group by 1,2,3
 )
 select jsonb_build_object('available',true,'warehouse',p_warehouse_code,'generated_at',now(),
  'source_at',(select max(source_at) from catalog),'total_catalog',(select count(*) from catalog),'antilhas',(select count(*) from catalog where is_antilhas),
  'perfumery_pending',(select count(*) from catalog where category='PERFUMARIA' and perfumery_segment is null),
  'sources',coalesce((select jsonb_agg(to_jsonb(ready) order by source_type) from ready),'[]'::jsonb),
  'counts',coalesce((select jsonb_object_agg(situation,n) from summary),'{}'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(top_actions)) from top_actions),'[]'::jsonb),
  'activity',coalesce((select jsonb_agg(to_jsonb(q)) from (select * from activity order by actor_name,category limit 200) q),'[]'::jsonb))
 into result;
 return result;
end $$;
revoke all on function public.wms_product_priority_dashboard(text) from public,anon,authenticated;
grant execute on function public.wms_product_priority_dashboard(text) to authenticated;
comment on function public.wms_product_priority_dashboard(text) is 'Read-only priority snapshot. Stocks must be confirmed in newest successful import within 4h; forecast within 7d. No stock or replenishment changes.';
