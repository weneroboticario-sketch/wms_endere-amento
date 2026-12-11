create or replace function public.create_wms_replenishment_export(p_warehouse_code text, p_batch_id text)
returns public.wms_replenishment_export_batches
language plpgsql security invoker set search_path = '' as $$
declare
 v_batch public.wms_replenishment_export_batches;
 v_requests jsonb;
 v_ids text[];
 v_now timestamptz := now();
 v_actor text := private.current_wms_profile_id();
 v_role text := private.current_wms_role();
begin
 if auth.uid() is null or v_actor is null or coalesce(v_role,'') not in ('ADMINISTRADOR','SUPERVISOR','OPERADOR')
    or not coalesce(p_warehouse_code = any(private.current_wms_allowed_warehouses()),false) then
   raise exception 'Estoque nao autorizado.' using errcode='42501';
 end if;
 if nullif(trim(p_batch_id),'') is null then raise exception 'Identificador da exportacao obrigatorio.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('replenishment-export:' || p_warehouse_code,0));
 select * into v_batch from public.wms_replenishment_export_batches
 where id=p_batch_id and warehouse_code=p_warehouse_code;
 if found then
   if v_batch.created_by is distinct from auth.uid() then raise exception 'Lote pertence a outro colaborador.' using errcode='42501'; end if;
   if v_role='OPERADOR' and exists(select 1 from jsonb_array_elements(v_batch.requests) j where j->>'completed_by_id' is distinct from v_actor) then
     raise exception 'Lote histórico sem autoria individual comprovada. Consulte a liderança para recuperação.' using errcode='42501';
   end if;
   return v_batch;
 end if;
 select jsonb_agg(jsonb_build_object('id',r.id,'warehouse_code',r.warehouse_code,'codigo_material',r.codigo_material,
 'quantidade_atendida',r.quantidade_atendida,'status',r.status,'finished_at',r.finished_at,'updated_at',r.updated_at,
 'completed_by_id',r.completed_by_id,'completed_by_name',r.completed_by_name) order by r.id),array_agg(r.id)
 into v_requests,v_ids
 from (
 select * from public.wms_replenishment_requests
 where warehouse_code=p_warehouse_code and status in ('CONCLUIDO','ENTREGUE_NA_LOJA')
 and quantidade_atendida>0 and not coalesce(is_deleted,false) and not coalesce(is_test,false)
 and export_batch_id is null and exported_at is null
 and (v_role in ('ADMINISTRADOR','SUPERVISOR') or completed_by_id=v_actor)
 order by id for update
 ) r;
 if v_requests is null then
   raise exception '%',case when v_role='OPERADOR' then 'Nenhum pedido concluído por você pendente de exportação.' else 'Nenhum pedido concluído pendente de exportação neste estoque.' end using errcode='P0002';
 end if;
 insert into public.wms_replenishment_export_batches(id,warehouse_code,created_at,created_by,requests)
 values(p_batch_id,p_warehouse_code,v_now,auth.uid(),v_requests) returning * into v_batch;
 update public.wms_replenishment_requests set export_batch_id=p_batch_id,exported_at=v_now
 where warehouse_code=p_warehouse_code and id=any(v_ids);
 return v_batch;
end $$;
drop policy if exists replenishment_export_operator_own_history on public.wms_replenishment_export_batches;
create policy replenishment_export_operator_own_history on public.wms_replenishment_export_batches as restrictive for select to authenticated using (
  (select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR') or created_by=(select auth.uid())
);
