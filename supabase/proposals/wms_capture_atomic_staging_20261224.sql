-- PROPOSTA NÃO APLICADA: staging de CAPTAÇÃO WMS. Não é uma migração liberada.
-- Esta etapa não escreve em estoque, endereços, alertas ou histórico de importações.
begin;
create table public.wms_capture_stage_chunks (
  batch_id text not null,
  owner_id uuid not null default auth.uid(),
  warehouse_code text not null check (warehouse_code='VDCG'),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  total integer not null check (total between 1 and 100000),
  chunk_start integer not null check (chunk_start>=0),
  rows jsonb not null check (jsonb_typeof(rows)='array' and jsonb_array_length(rows) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (batch_id,chunk_start),
  check (chunk_start+jsonb_array_length(rows)<=total)
);
alter table public.wms_capture_stage_chunks enable row level security;
revoke all on public.wms_capture_stage_chunks from public, anon, authenticated;
grant select, insert on public.wms_capture_stage_chunks to authenticated;
create policy capture_stage_read_own on public.wms_capture_stage_chunks for select to authenticated
using (owner_id=(select auth.uid()) and coalesce(private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR','OPERADOR']),false)
 and coalesce(warehouse_code=any(private.current_wms_allowed_warehouses()),false));
create policy capture_stage_insert_own on public.wms_capture_stage_chunks for insert to authenticated
with check (owner_id=(select auth.uid()) and coalesce(private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR','OPERADOR']),false)
 and coalesce(warehouse_code=any(private.current_wms_allowed_warehouses()),false)
 and exists(select 1 from public.wms_stock_import_batches b where b.id=batch_id and b.warehouse_code='VDCG'
 and b.source_type='CAPTACAO' and b.status='PROCESSING' and b.request_id='capture-v4:'||digest));
create function public.wms_capture_stage_chunk(p_batch_id text,p_digest text,p_start integer,p_total integer,p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_existing public.wms_capture_stage_chunks%rowtype;
begin
 if auth.uid() is null or not coalesce(private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR','OPERADOR']),false)
 or not coalesce('VDCG'=any(private.current_wms_allowed_warehouses()),false) then
  raise exception 'Estoque não autorizado.' using errcode='42501';
 end if;
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or p_start is null or p_total is null
 or p_start<0 or p_total not between 1 and 100000 or jsonb_typeof(p_rows) is distinct from 'array'
 or jsonb_array_length(p_rows) not between 1 and 500 or p_start+jsonb_array_length(p_rows)>p_total then
  raise exception 'Manifesto inválido.' using errcode='22023';
 end if;
 if not exists(select 1 from public.wms_stock_import_batches b where b.id=p_batch_id and b.warehouse_code='VDCG'
 and b.source_type='CAPTACAO' and b.status='PROCESSING' and b.request_id='capture-v4:'||p_digest
 and b.total_rows-b.ignored_rows=p_total) then raise exception 'Lote incompatível.' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
 jsonb_typeof(r) is distinct from 'object' or nullif(trim(r->>'codigo_material'),'') is null
 or jsonb_typeof(r->'codigo_endereco') is distinct from 'string'
 or jsonb_typeof(r->'total_fisico') is distinct from 'number'
 or jsonb_typeof(r->'total_alocado') is distinct from 'number'
 or jsonb_typeof(r->'total_disponivel') is distinct from 'number') then
 raise exception 'Posição inválida.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('capture-stage:'||p_batch_id,0));
 select * into v_existing from public.wms_capture_stage_chunks where batch_id=p_batch_id and chunk_start=p_start;
 if found then
  if v_existing.digest is distinct from p_digest or v_existing.total is distinct from p_total
  or v_existing.rows is distinct from p_rows then raise exception 'Chunk divergente; reenvio recusado.' using errcode='22023'; end if;
  return jsonb_array_length(v_existing.rows);
 end if;
 if exists(select 1 from public.wms_capture_stage_chunks c where c.batch_id=p_batch_id and
 (c.digest<>p_digest or c.total<>p_total or (c.chunk_start<p_start+jsonb_array_length(p_rows) and p_start<c.chunk_start+jsonb_array_length(c.rows)))) then
 raise exception 'Manifesto conflitante.' using errcode='22023'; end if;
 insert into public.wms_capture_stage_chunks(batch_id,warehouse_code,digest,total,chunk_start,rows)
 values(p_batch_id,'VDCG',p_digest,p_total,p_start,p_rows);
 return jsonb_array_length(p_rows);
end;
$$;
revoke all on function public.wms_capture_stage_chunk(text,text,integer,integer,jsonb) from public,anon;
grant execute on function public.wms_capture_stage_chunk(text,text,integer,integer,jsonb) to authenticated;
commit;
-- Antes de promover: testar RLS, integridade e concorrência em banco isolado.
-- Não criar finalizador até validar manifesto e plano completo de estoque/vínculos/alertas.
