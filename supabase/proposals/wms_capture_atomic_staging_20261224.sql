-- CANDIDATE: must pass isolated DB and load tests before production migration.
-- Scope: VDCG CAPTACAO only. No data imports are executed by this DDL.
begin;
create table public.wms_capture_stage_chunks (
 batch_id text not null, owner_id uuid not null default auth.uid(),
 warehouse_code text not null default 'VDCG' check(warehouse_code='VDCG'),
 digest text not null check(digest ~ '^[0-9a-f]{64}$'),
 total integer not null check(total between 1 and 100000),
 chunk_start integer not null check(chunk_start>=0),
 rows_text text not null check(jsonb_typeof(rows_text::jsonb)='array' and jsonb_array_length(rows_text::jsonb) between 1 and 500),
 created_at timestamptz not null default now(),
 primary key(batch_id,chunk_start),
 check(chunk_start+jsonb_array_length(rows_text::jsonb)<=total)
);
alter table public.wms_capture_stage_chunks enable row level security;
revoke all on public.wms_capture_stage_chunks from public,anon,authenticated;
grant select,insert,delete on public.wms_capture_stage_chunks to authenticated;
create function private.wms_capture_access_v4() returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and coalesce(private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR','OPERADOR']),false)
 and coalesce('VDCG'=any(private.current_wms_allowed_warehouses()),false)
$$;
create policy capture_stage_read on public.wms_capture_stage_chunks for select to authenticated
 using(owner_id=(select auth.uid()) and (select private.wms_capture_access_v4()));
create policy capture_stage_insert on public.wms_capture_stage_chunks for insert to authenticated
 with check(owner_id=(select auth.uid()) and (select private.wms_capture_access_v4())
 and exists(select 1 from public.wms_stock_import_batches b join public.wms_users u on u.id=b.imported_by_id
 where b.id=batch_id and b.warehouse_code='VDCG' and b.source_type='CAPTACAO' and b.status='PROCESSING'
 and b.request_id='capture-v4:'||digest and u.auth_user_id=(select auth.uid())));
create policy capture_stage_delete on public.wms_capture_stage_chunks for delete to authenticated
 using(owner_id=(select auth.uid()) and (select private.wms_capture_access_v4())
 and exists(select 1 from public.wms_stock_import_batches b where b.id=batch_id and b.warehouse_code='VDCG' and b.source_type='CAPTACAO'
 and (b.status='COMPLETED' or (b.status='FAILED' and b.updated_at<now()-interval '7 days'))));
create table public.wms_capture_audit_v4 (
 id text primary key,batch_id text not null,warehouse_code text not null check(warehouse_code='VDCG'),
 sku text not null,sku_key text not null,location_code text not null,kind text not null check(kind in ('NEW','UPDATED','ZERO_ABSENT','OLD_LOCATION')),
 before_available numeric,after_available numeric,created_at timestamptz not null default now()
);
create index on public.wms_capture_audit_v4(warehouse_code,sku_key,created_at desc);
alter table public.wms_capture_audit_v4 enable row level security;
revoke all on public.wms_capture_audit_v4 from public,anon,authenticated;
grant select,insert on public.wms_capture_audit_v4 to authenticated;
create policy capture_audit_read on public.wms_capture_audit_v4 for select to authenticated using((select private.wms_capture_access_v4()));
create policy capture_audit_insert on public.wms_capture_audit_v4 for insert to authenticated with check((select private.wms_capture_access_v4())
 and exists(select 1 from public.wms_stock_import_batches b join public.wms_users u on u.id=b.imported_by_id where b.id=batch_id and b.warehouse_code='VDCG' and b.source_type='CAPTACAO'
 and b.status='PROCESSING' and b.request_id like 'capture-v4:%' and u.auth_user_id=(select auth.uid())));
-- Disabled until verified frontend deployment, so existing clients are not interrupted by DDL.
create table private.wms_capture_release_control_v4(singleton boolean primary key default true check(singleton),enforce_atomic boolean not null default false);
insert into private.wms_capture_release_control_v4 values(true,false);
revoke all on private.wms_capture_release_control_v4 from public,anon,authenticated;
grant select on private.wms_capture_release_control_v4 to authenticated;
create function private.wms_capture_guard_v4() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.warehouse_code='VDCG' and new.source_type='CAPTACAO' and new.status='PROCESSING'
 and coalesce((select enforce_atomic from private.wms_capture_release_control_v4 where singleton),false)
 and coalesce(new.request_id,'') not like 'capture-v4:%' then
 raise exception 'Atualize o WMS para a importação integral segura.';
 end if;
 return new;
end $$;
revoke all on function private.wms_capture_guard_v4() from public,anon,authenticated;
create trigger wms_capture_guard_v4 before insert or update of status,request_id on public.wms_stock_import_batches for each row execute function private.wms_capture_guard_v4();
create function private.wms_capture_sku_v4(v text) returns text language sql immutable security invoker set search_path='' as $$
 select case when trim(v) ~ '^[0-9]+$' then coalesce(nullif(ltrim(trim(v),'0'),''),'0') else trim(v) end
$$;
create function public.wms_capture_stage_chunk_v4(p_batch_id text,p_digest text,p_start integer,p_total integer,p_rows_text text)
returns integer language plpgsql security invoker set search_path='' as $$
declare old_chunk public.wms_capture_stage_chunks%rowtype; n integer; rows_data jsonb;
begin
 if not private.wms_capture_access_v4() then raise exception 'Estoque não autorizado.' using errcode='42501'; end if;
 rows_data:=p_rows_text::jsonb;
 n:=jsonb_array_length(rows_data);
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or p_start is null or p_total is null
 or p_start<0 or p_total not between 1 and 100000 or n is null or n not between 1 and 500
 or p_start+n>p_total or left(p_rows_text,1)<>'[' or right(p_rows_text,1)<>']' then raise exception 'Manifesto inválido.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('capture-stage:'||p_batch_id,0));
 if p_start=0 then delete from public.wms_capture_stage_chunks c where c.owner_id=auth.uid() and c.batch_id<>p_batch_id and c.created_at<now()-interval '7 days'; end if;
 if not exists(select 1 from public.wms_stock_import_batches b join public.wms_users u on u.id=b.imported_by_id
 where b.id=p_batch_id and b.warehouse_code='VDCG' and b.source_type='CAPTACAO' and b.status='PROCESSING'
 and b.request_id='capture-v4:'||p_digest and b.total_rows-b.ignored_rows=p_total and u.auth_user_id=auth.uid()) then
 raise exception 'Lote incompatível ou de outro colaborador.' using errcode='42501'; end if;
 select * into old_chunk from public.wms_capture_stage_chunks where batch_id=p_batch_id and chunk_start=p_start;
 if found then
  if old_chunk.digest<>p_digest or old_chunk.total<>p_total or old_chunk.rows_text<>p_rows_text then raise exception 'Chunk divergente.'; end if;
  return n;
 end if;
 if exists(select 1 from public.wms_capture_stage_chunks c where c.batch_id=p_batch_id and
 (c.digest<>p_digest or c.total<>p_total or (c.chunk_start<p_start+n and p_start<c.chunk_start+jsonb_array_length(c.rows_text::jsonb)))) then raise exception 'Chunks conflitantes.'; end if;
 insert into public.wms_capture_stage_chunks(batch_id,digest,total,chunk_start,rows_text) values(p_batch_id,p_digest,p_total,p_start,p_rows_text);
 update public.wms_stock_import_batches set updated_at=now(),notes='Staging: '||(select sum(jsonb_array_length(c.rows_text::jsonb)) from public.wms_capture_stage_chunks c where c.batch_id=p_batch_id)||' / '||p_total||' posições recebidas. Nenhum saldo oficial alterado.' where id=p_batch_id and status='PROCESSING';
 return n;
end $$;
create function private.wms_capture_manifest_v4(p_batch_id text,p_digest text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare manifest_text text; total_rows integer; chunks_total integer; result jsonb;
begin
 if not private.wms_capture_access_v4() then raise exception 'Estoque não autorizado.' using errcode='42501'; end if;
 select b.total_rows-b.ignored_rows into total_rows from public.wms_stock_import_batches b join public.wms_users u on u.id=b.imported_by_id
 where b.id=p_batch_id and b.warehouse_code='VDCG' and b.source_type='CAPTACAO' and b.status='PROCESSING'
 and b.request_id='capture-v4:'||p_digest and b.error_rows=0 and u.auth_user_id=auth.uid();
 if not found then raise exception 'Lote não autorizado ou inválido.' using errcode='42501'; end if;
 select '['||string_agg(substring(rows_text from 2 for char_length(rows_text)-2),',' order by chunk_start)||']',
 sum(jsonb_array_length(rows_text::jsonb))::integer into manifest_text,chunks_total
 from public.wms_capture_stage_chunks where batch_id=p_batch_id and digest=p_digest and total=total_rows;
 if manifest_text is null or chunks_total<>total_rows or encode(sha256(convert_to(manifest_text,'UTF8')),'hex')<>p_digest then
 raise exception 'Manifesto incompleto ou digest divergente.'; end if;
 if exists(select 1 from (select chunk_start,coalesce(sum(jsonb_array_length(rows_text::jsonb)) over(order by chunk_start rows between unbounded preceding and 1 preceding),0) expected
 from public.wms_capture_stage_chunks where batch_id=p_batch_id and digest=p_digest and total=total_rows) c where c.chunk_start<>c.expected) then raise exception 'Manifesto descontínuo.'; end if;
 result:=manifest_text::jsonb;
 if exists(select 1 from jsonb_array_elements(result) r
 where jsonb_typeof(r) is distinct from 'object' or nullif(trim(r->>'codigo_material'),'') is null or jsonb_typeof(r->'codigo_endereco') is distinct from 'string'
 or (r->>'codigo_endereco'='' and r->>'sem_localizacao' is distinct from 'true')
 or jsonb_typeof(r->'total_fisico') is distinct from 'number' or jsonb_typeof(r->'total_alocado') is distinct from 'number'
 or jsonb_typeof(r->'total_disponivel') is distinct from 'number')
 or exists(select 1 from jsonb_array_elements(result) r group by r->>'codigo_material',r->>'codigo_endereco' having count(*)>1) then raise exception 'Posição inválida ou duplicada.'; end if;
 return result;
end $$;
create function private.wms_capture_revision_v4() returns text language sql stable security invoker set search_path='' as $$
 select md5(coalesce((select string_agg(md5(to_jsonb(p)::text),'' order by p.id) from public.wms_stock_positions p where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active),'') ||
 coalesce((select string_agg(md5(to_jsonb(b)::text),'' order by b.id) from public.wms_bindings b where b.warehouse_code='VDCG'),''))
$$;
create function public.wms_capture_preview_v4(p_batch_id text,p_digest text) returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='45s' as $$
declare m jsonb; absent integer; ins integer; upd integer; neg integer; base_revision text;
begin
 m:=private.wms_capture_manifest_v4(p_batch_id,p_digest);
 base_revision:=private.wms_capture_revision_v4();
 with sku as(select distinct private.wms_capture_sku_v4(r->>'codigo_material') k from jsonb_array_elements(m) r)
 select count(*)::integer into absent from public.wms_stock_positions p where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active
 and (coalesce(p.total_fisico,0)<>0 or coalesce(p.total_alocado,0)<>0 or coalesce(p.total_disponivel,0)<>0)
 and not exists(select 1 from sku where k=private.wms_capture_sku_v4(p.codigo_material));
 select count(*) filter(where p.id is null)::integer,
 count(*) filter(where p.id is not null and (p.nome_material,p.total_fisico,p.total_alocado,p.total_disponivel,p.estacao,p.rack,p.linha,p.coluna)
 is distinct from (r.nome_material,r.total_fisico,r.total_alocado,r.total_disponivel,r.estacao,r.rack,r.linha,r.coluna))::integer,
 count(*) filter(where r.total_disponivel<0)::integer into ins,upd,neg
 from jsonb_to_recordset(m) as r(codigo_material text,codigo_endereco text,nome_material text,total_fisico numeric,total_alocado numeric,total_disponivel numeric,estacao text,rack text,linha text,coluna text)
 left join public.wms_stock_positions p on p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active and p.codigo_material=r.codigo_material and coalesce(p.codigo_endereco,'')=r.codigo_endereco;
 if private.wms_capture_revision_v4()<>base_revision then raise exception 'Base alterada durante a prévia; tente novamente.'; end if;
 return jsonb_build_object('revision',base_revision,'total',jsonb_array_length(m),'absent',absent,'inserted',ins,'updated',upd,'unchanged',jsonb_array_length(m)-ins-upd,'negative',neg);
end $$;
create function public.wms_capture_finalize_v4(p_batch_id text,p_digest text,p_revision text,p_confirmed boolean,p_binding_plan jsonb)
returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='55s' as $$
declare m jsonb; b public.wms_stock_import_batches%rowtype; ts timestamptz:=now(); ins integer; upd integer; unch integer; n integer; z integer; d integer; neg integer; alerts integer; binding_chunk jsonb; result jsonb;
begin
 if not private.wms_capture_access_v4() then raise exception 'Estoque não autorizado.' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('stock-import:VDCG:CAPTACAO',0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('capture-stage:'||p_batch_id,0));
 select * into b from public.wms_stock_import_batches where id=p_batch_id and warehouse_code='VDCG' and source_type='CAPTACAO' and request_id='capture-v4:'||p_digest for update;
 if not found or not exists(select 1 from public.wms_users u where u.id=b.imported_by_id and u.auth_user_id=auth.uid()) then raise exception 'Lote não autorizado.' using errcode='42501'; end if;
 if b.status='COMPLETED' then return to_jsonb(b); end if;
 if exists(select 1 from public.wms_stock_import_batches newer where newer.warehouse_code='VDCG' and newer.source_type='CAPTACAO' and newer.id<>b.id and newer.created_at>b.created_at and newer.status in ('PROCESSING','COMPLETED')) then raise exception 'Existe uma carga mais recente; lote antigo recusado.'; end if;
 if p_confirmed is distinct from true then raise exception 'Origem integral não confirmada.'; end if;
 m:=private.wms_capture_manifest_v4(p_batch_id,p_digest);
 -- No lock waits: if a concurrent writer is active, safely retry after a new preview.
 lock table public.wms_stock_positions,public.wms_bindings,public.wms_stock_alerts in share row exclusive mode nowait;
 if p_revision is null or private.wms_capture_revision_v4()<>p_revision then raise exception 'Base alterada; gere nova prévia.'; end if;
 create temporary table capture_in_v4 on commit drop as
 select * from jsonb_to_recordset(m) as r(codigo_material text,nome_material text,total_fisico numeric,total_alocado numeric,total_disponivel numeric,
 estacao text,rack text,linha text,coluna text,codigo_endereco text,sem_localizacao boolean,is_sellable boolean,record_hash text);
 create unique index on pg_temp.capture_in_v4(codigo_material,codigo_endereco);
 create temporary table capture_sku_v4 on commit drop as select distinct private.wms_capture_sku_v4(codigo_material) k from pg_temp.capture_in_v4;
 create unique index on pg_temp.capture_sku_v4(k);
 create temporary table capture_binding_before_v4 on commit drop as
 select distinct private.wms_capture_sku_v4(x) k,bnd.location_code loc from public.wms_bindings bnd
 cross join lateral regexp_split_to_table(bnd.sku,'[;,\n\r\t|]+') x where bnd.warehouse_code='VDCG' and trim(x)<>'';
 select count(*)::integer, count(*) filter(where r.total_disponivel<0)::integer,
 count(*) filter(where p.id is null)::integer,
 count(*) filter(where p.id is not null and (p.nome_material,p.total_fisico,p.total_alocado,p.total_disponivel,p.estacao,p.rack,p.linha,p.coluna)
 is distinct from (r.nome_material,r.total_fisico,r.total_alocado,r.total_disponivel,r.estacao,r.rack,r.linha,r.coluna))::integer
 into n,neg,ins,upd from pg_temp.capture_in_v4 r left join public.wms_stock_positions p
 on p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active and p.codigo_material=r.codigo_material and coalesce(p.codigo_endereco,'')=r.codigo_endereco;
 unch:=n-ins-upd;
 -- Audit only actual changes; never duplicate the full unchanged catalogue.
 insert into public.wms_capture_audit_v4(id,batch_id,warehouse_code,sku,sku_key,location_code,kind,before_available,after_available,created_at)
 select p_batch_id||':'||md5(jsonb_build_array(r.codigo_material,r.codigo_endereco,'incoming')::text),p_batch_id,'VDCG',r.codigo_material,
 private.wms_capture_sku_v4(r.codigo_material),r.codigo_endereco,case when p.id is null then 'NEW' else 'UPDATED' end,p.total_disponivel,r.total_disponivel,ts
 from pg_temp.capture_in_v4 r left join public.wms_stock_positions p
 on p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active and p.codigo_material=r.codigo_material and coalesce(p.codigo_endereco,'')=r.codigo_endereco
 where p.id is null or (p.nome_material,p.total_fisico,p.total_alocado,p.total_disponivel,p.estacao,p.rack,p.linha,p.coluna)
 is distinct from (r.nome_material,r.total_fisico,r.total_alocado,r.total_disponivel,r.estacao,r.rack,r.linha,r.coluna);
 insert into public.wms_capture_audit_v4(id,batch_id,warehouse_code,sku,sku_key,location_code,kind,before_available,after_available,created_at)
 select p_batch_id||':'||md5(jsonb_build_array(p.codigo_material,coalesce(p.codigo_endereco,''),'absent')::text),p_batch_id,'VDCG',p.codigo_material,
 private.wms_capture_sku_v4(p.codigo_material),coalesce(p.codigo_endereco,''),case when s.k is null then 'ZERO_ABSENT' else 'OLD_LOCATION' end,
 p.total_disponivel,case when s.k is null then 0 else null end,ts
 from public.wms_stock_positions p left join pg_temp.capture_sku_v4 s on s.k=private.wms_capture_sku_v4(p.codigo_material)
 where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active
 and not exists(select 1 from pg_temp.capture_in_v4 r where r.codigo_material=p.codigo_material and r.codigo_endereco=coalesce(p.codigo_endereco,''))
 and (s.k is not null or coalesce(p.total_fisico,0)<>0 or coalesce(p.total_alocado,0)<>0 or coalesce(p.total_disponivel,0)<>0);

 insert into public.wms_stock_positions as p(id,created_at,updated_at,warehouse_code,source_type,batch_id,codigo_material,nome_material,total_fisico,total_alocado,total_disponivel,
 estacao,rack,linha,coluna,codigo_endereco,active,is_sellable,record_hash,last_seen_batch_id)
 select 'stock-'||p_batch_id||'-'||row_number() over(order by codigo_material,codigo_endereco),ts,ts,'VDCG','CAPTACAO',p_batch_id,codigo_material,nome_material,
 total_fisico,total_alocado,total_disponivel,estacao,rack,linha,coluna,codigo_endereco,true,is_sellable,record_hash,p_batch_id from pg_temp.capture_in_v4 r
 where not exists(select 1 from public.wms_stock_positions old where old.warehouse_code='VDCG' and old.source_type='CAPTACAO' and old.active
 and old.codigo_material=r.codigo_material and coalesce(old.codigo_endereco,'')=r.codigo_endereco and
 (old.nome_material,old.total_fisico,old.total_alocado,old.total_disponivel,old.estacao,old.rack,old.linha,old.coluna)
 is not distinct from (r.nome_material,r.total_fisico,r.total_alocado,r.total_disponivel,r.estacao,r.rack,r.linha,r.coluna))
 on conflict(warehouse_code,source_type,codigo_material,(coalesce(codigo_endereco,''))) where active is true do update set
 updated_at=excluded.updated_at,batch_id=excluded.batch_id,nome_material=excluded.nome_material,total_fisico=excluded.total_fisico,total_alocado=excluded.total_alocado,
 total_disponivel=excluded.total_disponivel,estacao=excluded.estacao,rack=excluded.rack,linha=excluded.linha,coluna=excluded.coluna,is_sellable=excluded.is_sellable,
 record_hash=excluded.record_hash,last_seen_batch_id=excluded.last_seen_batch_id
 where (p.nome_material,p.total_fisico,p.total_alocado,p.total_disponivel,p.estacao,p.rack,p.linha,p.coluna)
 is distinct from (excluded.nome_material,excluded.total_fisico,excluded.total_alocado,excluded.total_disponivel,excluded.estacao,excluded.rack,excluded.linha,excluded.coluna);
 update public.wms_stock_positions p set last_seen_batch_id=p_batch_id from pg_temp.capture_in_v4 r
 where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active and p.codigo_material=r.codigo_material and coalesce(p.codigo_endereco,'')=r.codigo_endereco and p.last_seen_batch_id is distinct from p_batch_id;
 if exists(select 1 from pg_temp.capture_in_v4 r left join public.wms_stock_positions p
 on p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active and p.codigo_material=r.codigo_material and coalesce(p.codigo_endereco,'')=r.codigo_endereco
 where p.id is null or p.last_seen_batch_id is distinct from p_batch_id or
 (p.nome_material,p.total_fisico,p.total_alocado,p.total_disponivel,p.estacao,p.rack,p.linha,p.coluna)
 is distinct from (r.nome_material,r.total_fisico,r.total_alocado,r.total_disponivel,r.estacao,r.rack,r.linha,r.coluna)) then raise exception 'Validação pós-gravação incompleta.'; end if;
 update public.wms_stock_positions p set total_fisico=0,total_alocado=0,total_disponivel=0,batch_id=p_batch_id,updated_at=ts,record_hash=''
 where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active
 and not exists(select 1 from pg_temp.capture_sku_v4 s where s.k=private.wms_capture_sku_v4(p.codigo_material))
 and (coalesce(p.total_fisico,0)<>0 or coalesce(p.total_alocado,0)<>0 or coalesce(p.total_disponivel,0)<>0);
 get diagnostics z=row_count;
 update public.wms_stock_positions p set active=false,batch_id=p_batch_id,updated_at=ts
 where p.warehouse_code='VDCG' and p.source_type='CAPTACAO' and p.active
 and exists(select 1 from pg_temp.capture_sku_v4 s where s.k=private.wms_capture_sku_v4(p.codigo_material))
 and not exists(select 1 from pg_temp.capture_in_v4 r where r.codigo_material=p.codigo_material and r.codigo_endereco=coalesce(p.codigo_endereco,''));
 get diagnostics d=row_count;
 if jsonb_typeof(p_binding_plan->'upserts') is distinct from 'array' or jsonb_typeof(p_binding_plan->'deleteIds') is distinct from 'array' then raise exception 'Plano de endereços inválido.'; end if;
 if exists(select 1 from jsonb_array_elements(p_binding_plan->'upserts') r where r->>'warehouse_code' is distinct from 'VDCG') then raise exception 'Endereço fora do estoque.'; end if;
 for binding_chunk in select jsonb_agg(e.value order by e.ordinality) from jsonb_array_elements(p_binding_plan->'upserts') with ordinality e group by (e.ordinality-1)/200 loop
  perform public.wms_upsert_import_bindings('VDCG',binding_chunk);
 end loop;
 delete from public.wms_bindings where warehouse_code='VDCG' and id in(select jsonb_array_elements_text(p_binding_plan->'deleteIds'));
 create temporary table capture_binding_after_v4 on commit drop as
 select distinct private.wms_capture_sku_v4(x) k,bnd.location_code loc from public.wms_bindings bnd cross join lateral regexp_split_to_table(bnd.sku,'[;,\n\r\t|]+') x where bnd.warehouse_code='VDCG' and trim(x)<>'';
 create temporary table capture_binding_expected_v4 on commit drop as
 select k,loc from pg_temp.capture_binding_before_v4 a where not exists(select 1 from pg_temp.capture_sku_v4 s where s.k=a.k)
 union select private.wms_capture_sku_v4(codigo_material),codigo_endereco from pg_temp.capture_in_v4 where codigo_endereco<>'';
 if exists((select * from pg_temp.capture_binding_expected_v4 except select * from pg_temp.capture_binding_after_v4)
 union all (select * from pg_temp.capture_binding_after_v4 except select * from pg_temp.capture_binding_expected_v4)) then raise exception 'Endereços divergentes: transação revertida.'; end if;
 insert into public.wms_stock_alerts as a(id,created_at,updated_at,warehouse_code,source_type,alert_type,codigo_material,nome_material,saldo_loja,saldo_captacao,localizacao_captacao,batch_id,active)
 select 'stock-alert-VDCG-'||codigo_material,ts,ts,'VDCG','CAPTACAO','CAPTACAO_NEGATIVA',codigo_material,min(nome_material),0,sum(total_disponivel),
 coalesce(min(nullif(codigo_endereco,'')),''),p_batch_id,true from public.wms_stock_positions
 where warehouse_code='VDCG' and source_type='CAPTACAO' and active group by codigo_material having sum(total_disponivel)<0
 on conflict(id) do update set updated_at=excluded.updated_at,nome_material=excluded.nome_material,saldo_captacao=excluded.saldo_captacao,
 localizacao_captacao=excluded.localizacao_captacao,batch_id=excluded.batch_id,active=true,resolved_at=null;
 get diagnostics alerts=row_count;
 update public.wms_stock_alerts set active=false,resolved_at=ts,updated_at=ts where warehouse_code='VDCG' and alert_type='CAPTACAO_NEGATIVA' and active and batch_id is distinct from p_batch_id;
 update public.wms_stock_import_batches set status='COMPLETED',finished_at=ts,updated_at=ts,error_message='',imported_rows=n,inserted_rows=ins,updated_rows=upd,
 unchanged_rows=unch,deactivated_rows=d,negative_rows=neg,alert_rows=alerts,
 notes='[capture_atomic_v4] [saldo_snapshot_v1] '||z||' zerado(s) por ausência; vínculos validados.'
 where id=p_batch_id and status='PROCESSING' returning to_jsonb(wms_stock_import_batches) into result;
 if not found then raise exception 'Finalização não confirmada.'; end if;
 delete from public.wms_capture_stage_chunks where batch_id=p_batch_id and owner_id=auth.uid();
 return result||jsonb_build_object('zeroed',z,'committed',n);
end $$;
revoke all on function private.wms_capture_access_v4(),private.wms_capture_sku_v4(text),private.wms_capture_manifest_v4(text,text),private.wms_capture_revision_v4() from public,anon;
grant execute on function private.wms_capture_access_v4(),private.wms_capture_sku_v4(text),private.wms_capture_manifest_v4(text,text),private.wms_capture_revision_v4() to authenticated;
revoke all on function public.wms_capture_stage_chunk_v4(text,text,integer,integer,text) from public,anon;
revoke all on function public.wms_capture_preview_v4(text,text) from public,anon;
revoke all on function public.wms_capture_finalize_v4(text,text,text,boolean,jsonb) from public,anon;
grant execute on function public.wms_capture_stage_chunk_v4(text,text,integer,integer,text),public.wms_capture_preview_v4(text,text),public.wms_capture_finalize_v4(text,text,text,boolean,jsonb) to authenticated;
commit;
