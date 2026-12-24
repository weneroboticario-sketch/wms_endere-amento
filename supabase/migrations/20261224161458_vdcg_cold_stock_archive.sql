-- Cold archive for VDCG stock snapshots. Never scheduled by this migration.
create schema wms_archive;
revoke all on schema wms_archive from public, anon, authenticated, service_role;
create table wms_archive.stock_batches (
  id bigint generated always as identity primary key,
  source_type text not null check (source_type in ('CAPTACAO','LOJA')),
  warehouse_code text not null default 'VDCG' check (warehouse_code='VDCG'),
  archived_at timestamptz not null default now(),
  cutoff timestamptz not null,
  row_count integer not null check (row_count between 1 and 1000),
  payload jsonb not null,
  sha256 text not null,
  restored_at timestamptz,
  check (jsonb_typeof(payload)='array' and jsonb_array_length(payload)=row_count)
);
alter table wms_archive.stock_batches enable row level security;
revoke all on wms_archive.stock_batches from public,anon,authenticated,service_role;
create function wms_archive.move_stock(p_source text,p_limit integer default 100)
returns table(batch_id bigint, moved integer, checksum text)
language plpgsql security invoker set search_path = '' set timezone = 'UTC' as $$
declare v_payload jsonb; v_n integer; v_batch bigint; v_hash text; v_deleted integer;
v_cutoff timestamptz := now()-interval '30 days';
begin
 if p_source is null or p_source not in ('CAPTACAO','LOJA') or p_limit is null or p_limit not between 1 and 1000 then
   raise exception 'Invalid archive scope or batch limit';
 end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('stock-import:VDCG:'||p_source,0)) then
   raise exception 'Import in progress; retry outside operations';
 end if;
 if exists(select 1 from public.wms_stock_import_batches b where b.warehouse_code='VDCG' and b.source_type=p_source and b.status='PROCESSING') then
   raise exception 'Import in progress; retry outside operations';
 end if;
 -- Preserve all active rows, positive/negative/unknown quantities, recent history,
 -- and inactive locations without an equal or newer active matching position.
 with picked as materialized (
   select s.* from public.wms_stock_positions s
   where s.warehouse_code='VDCG' and s.source_type=p_source and s.active is false
   and s.updated_at < v_cutoff and s.total_fisico=0 and s.total_alocado=0 and s.total_disponivel=0
   and exists(select 1 from public.wms_stock_positions a
     where a.warehouse_code=s.warehouse_code and a.source_type=s.source_type 
     and a.codigo_material=s.codigo_material and a.active is true and a.archived is not true
     and coalesce(a.codigo_endereco,'')=coalesce(s.codigo_endereco,'')
     and a.updated_at>=s.updated_at)
   order by s.updated_at,s.id limit p_limit for update of s skip locked
 )
 select jsonb_agg(to_jsonb(picked) order by picked.id),count(*)::integer into v_payload,v_n from picked;
 if v_n=0 then return query select null::bigint,0,null::text; return; end if;
 v_hash := encode(sha256(convert_to(v_payload::text,'UTF8')),'hex');
 insert into wms_archive.stock_batches(source_type,cutoff,row_count,payload,sha256)
 values(p_source,v_cutoff,v_n,v_payload,v_hash) returning id into v_batch;
 if not exists(select 1 from wms_archive.stock_batches b where b.id=v_batch and b.row_count=v_n and b.payload=v_payload and b.sha256=encode(sha256(convert_to(b.payload::text,'UTF8')),'hex')) then
   raise exception 'Archive integrity check failed';
 end if;
 delete from public.wms_stock_positions s using jsonb_array_elements(v_payload) j
 where s.id=j->>'id' and s.warehouse_code='VDCG' and s.source_type=p_source and s.active is false
 and s.total_fisico=0 and s.total_alocado=0 and s.total_disponivel=0 and to_jsonb(s)=j;
 get diagnostics v_deleted=row_count;
 if v_deleted<>v_n then raise exception 'Archive count mismatch; transaction rolled back'; end if;
 return query select v_batch,v_n,v_hash;
end $$;
create function wms_archive.restore_stock(p_batch bigint)
returns integer language plpgsql security invoker set search_path = '' set timezone = 'UTC' as $$
declare b wms_archive.stock_batches%rowtype; v_n integer; v_rebuilt jsonb;
begin
 select * into strict b from wms_archive.stock_batches where id=p_batch for update;
 if b.restored_at is not null then raise exception 'Batch already restored'; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('stock-import:VDCG:'||b.source_type,0)) then
   raise exception 'Import in progress; retry later';
 end if;
 if exists(select 1 from public.wms_stock_import_batches i where i.warehouse_code='VDCG' and i.source_type=b.source_type and i.status='PROCESSING') then raise exception 'Import in progress'; end if;
 if b.sha256<>encode(sha256(convert_to(b.payload::text,'UTF8')),'hex') or jsonb_array_length(b.payload)<>b.row_count then raise exception 'Archive integrity check failed'; end if;
 if exists(select 1 from jsonb_array_elements(b.payload) j where (j->>'active') is distinct from 'false' or (j->>'warehouse_code') is distinct from 'VDCG' or (j->>'source_type') is distinct from b.source_type or (j->>'total_fisico')::numeric is distinct from 0 or (j->>'total_alocado')::numeric is distinct from 0 or (j->>'total_disponivel')::numeric is distinct from 0) then raise exception 'Unexpected archive data'; end if;
 -- Fail rather than overwrite any ID reused after archiving.
 insert into public.wms_stock_positions select * from jsonb_populate_recordset(null::public.wms_stock_positions,b.payload);
 get diagnostics v_n=row_count;
 select jsonb_agg(to_jsonb(s) order by s.id) into v_rebuilt from public.wms_stock_positions s join jsonb_array_elements(b.payload) j on s.id=j->>'id';
 if v_n<>b.row_count or v_rebuilt is distinct from b.payload then raise exception 'Restore mismatch; transaction rolled back'; end if;
 update wms_archive.stock_batches set restored_at=now() where id=p_batch;
 return v_n;
end $$;
revoke all on function wms_archive.move_stock(text,integer) from public,anon,authenticated,service_role;
revoke all on function wms_archive.restore_stock(bigint) from public,anon,authenticated,service_role;
comment on table wms_archive.stock_batches is 'Private immutable stock history payloads; restore never activates stock. Keep independent backup before large maintenance.';
