
create table public.wms_stock_verifications (
 id uuid primary key default gen_random_uuid(), warehouse_code text not null,
 sku text not null check(sku ~ '^[0-9]{1,8}$'),
 source text not null check(source in ('CONSULTA_SKU','REPOSICAO','WHATSAPP')),
 reason text not null check(length(btrim(reason)) between 3 and 300),
 note text not null default '' check(length(note)<=2000), wants_verification boolean not null,
 observed_area text check(observed_area in ('LOJA','CAPTACAO')), observed_location text check(length(observed_location)<=300),
 observed_qty integer check(observed_qty between 0 and 9999999),
 requested_by text not null default '', created_at timestamptz not null default now(),
 status text not null default 'PENDENTE' check(status in ('PENDENTE','EM_CONTAGEM','AGUARDANDO_VALIDACAO','CONCLUIDA','SEM_VERIFICACAO')),
 store_physical numeric, capture_physical numeric, capture_available numeric,
 counted_store integer check(counted_store between 0 and 9999999), counted_capture integer check(counted_capture between 0 and 9999999),
 count_note text check(length(count_note)<=2000), count_store_physical numeric,count_capture_physical numeric,
 counted_by text,counted_at timestamptz,review_note text check(length(review_note)<=2000),reviewed_by text,reviewed_at timestamptz,
 check ((wants_verification and observed_area is not null and observed_qty is not null and length(btrim(coalesce(observed_location,'')))>0) or (not wants_verification and observed_area is null and observed_qty is null and observed_location is null))
);
create unique index wms_stock_verifications_one_open on public.wms_stock_verifications(warehouse_code,sku) where status in ('PENDENTE','EM_CONTAGEM','AGUARDANDO_VALIDACAO');
create index wms_stock_verifications_warehouse_status on public.wms_stock_verifications(warehouse_code,status,created_at desc);
alter table public.wms_stock_verifications enable row level security;
revoke all on public.wms_stock_verifications from public,anon,authenticated;
grant select on public.wms_stock_verifications to authenticated;
grant insert (warehouse_code,sku,source,reason,note,wants_verification,observed_area,observed_location,observed_qty) on public.wms_stock_verifications to authenticated;
grant update(status,counted_store,counted_capture,count_note,review_note) on public.wms_stock_verifications to authenticated;
create policy wms_verifications_select on public.wms_stock_verifications for select to authenticated using (
 warehouse_code=any(private.current_wms_allowed_warehouses()) and
 (requested_by=(select private.current_wms_profile_id()) or (select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR','OPERADOR')));
create policy wms_verifications_insert on public.wms_stock_verifications for insert to authenticated with check(
 warehouse_code=any(private.current_wms_allowed_warehouses()) and requested_by=(select private.current_wms_profile_id()) and
 (select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE'));
create policy wms_verifications_update on public.wms_stock_verifications for update to authenticated using(
 warehouse_code=any(private.current_wms_allowed_warehouses()) and (select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR','OPERADOR'))
 with check(warehouse_code=any(private.current_wms_allowed_warehouses()) and (select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR','OPERADOR'));
create or replace function private.wms_verify_stock_snapshot(p_warehouse text,p_sku text)
returns table(store_physical numeric,capture_physical numeric,capture_available numeric)
language sql stable security invoker set search_path='' as $$
 select sum(coalesce(total_fisico,0)) filter(where source_type='LOJA'),
        sum(coalesce(total_fisico,0)) filter(where source_type='CAPTACAO'),
        sum(coalesce(total_disponivel,0)) filter(where source_type='CAPTACAO')
 from public.wms_stock_positions
 where warehouse_code=p_warehouse and active is true and source_type in ('LOJA','CAPTACAO')
 and codigo_material=any(array(select lpad(p_sku,n,'0') from generate_series(length(p_sku),greatest(8,length(p_sku))) n));
$$;
revoke all on function private.wms_verify_stock_snapshot(text,text) from public,anon;
grant execute on function private.wms_verify_stock_snapshot(text,text) to authenticated;
create or replace function private.wms_verification_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare actor text:=private.current_wms_profile_id(); actor_role text:=private.current_wms_role(); snap record;
begin
 if actor is null or not coalesce(new.warehouse_code=any(private.current_wms_allowed_warehouses()),false) then
   raise exception 'Sem autorização nesta unidade.' using errcode='42501';
 end if;
 if tg_op='INSERT' then
   if actor_role not in ('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE') then raise exception 'Perfil não autorizado.' using errcode='42501'; end if;
   new.sku:=coalesce(nullif(ltrim(btrim(new.sku),'0'),''),'0');
   new.requested_by:=actor; new.created_at:=now();
   new.status:=case when new.wants_verification then 'PENDENTE' else 'SEM_VERIFICACAO' end;
   select * into snap from private.wms_verify_stock_snapshot(new.warehouse_code,new.sku);
   new.store_physical:=snap.store_physical; new.capture_physical:=snap.capture_physical; new.capture_available:=snap.capture_available;
   new.counted_store:=null;new.counted_capture:=null;new.count_note:=null;new.counted_by:=null;new.counted_at:=null;
   new.count_store_physical:=null;new.count_capture_physical:=null;new.review_note:=null;new.reviewed_by:=null;new.reviewed_at:=null;
   return new;
 end if;
 if actor_role not in ('ADMINISTRADOR','SUPERVISOR','OPERADOR') then raise exception 'Perfil não autorizado.' using errcode='42501'; end if;
 if old.status='PENDENTE' and new.status='EM_CONTAGEM' then
   if actor=old.requested_by then raise exception 'A conferência deve ser independente do solicitante.' using errcode='22023'; end if;
   new.counted_by:=actor;new.counted_at:=null;new.counted_store:=null;new.counted_capture:=null;new.count_note:=null;new.review_note:=null;
 elsif old.status='EM_CONTAGEM' and new.status='AGUARDANDO_VALIDACAO' then
   if actor<>old.counted_by or new.counted_store is null or new.counted_capture is null or length(btrim(coalesce(new.count_note,'')))<3 then
    raise exception 'Responsável deve informar contagens completas de Loja e Captação e observação.' using errcode='22023';
   end if;
   select * into snap from private.wms_verify_stock_snapshot(new.warehouse_code,new.sku);
   new.count_store_physical:=snap.store_physical;new.count_capture_physical:=snap.capture_physical;new.counted_at:=now();new.review_note:=null;
 elsif old.status='AGUARDANDO_VALIDACAO' and new.status='CONCLUIDA' then
   if actor_role not in ('ADMINISTRADOR','SUPERVISOR') or length(btrim(coalesce(new.review_note,'')))<3 then raise exception 'A validação exige liderança e parecer.' using errcode='42501'; end if;
   new.counted_store:=old.counted_store;new.counted_capture:=old.counted_capture;new.count_note:=old.count_note;
   new.reviewed_by:=actor;new.reviewed_at:=now();
 else raise exception 'Transição inválida. Atualize a fila.' using errcode='22023';
 end if;
 return new;
end $$;
create trigger wms_verification_guard before insert or update on public.wms_stock_verifications for each row execute function private.wms_verification_guard();
create table public.wms_product_images(
 sku text primary key check(sku ~ '^[0-9]{1,8}$'),
 image_url text not null check(length(image_url)<=1500 and image_url ~ '^https://cdn[.]gbmedia[.]com[.]br/' and image_url ~ ('/imagens/product/[A-Z]?'||sku||'/')),
 source_url text not null check(length(source_url)<=1000 and source_url ~ '^https://www[.](boticario|eudora|quemdisseberenice|ouiparis|belezanaweb|vult|truss)[.]com[.]br/'),
 updated_at timestamptz not null default now()
);
alter table public.wms_product_images enable row level security;
revoke all on public.wms_product_images from public,anon,authenticated;
grant select,insert,update on public.wms_product_images to authenticated;
create policy wms_product_images_read on public.wms_product_images for select to authenticated using ((select private.current_wms_profile_id()) is not null);
create policy wms_product_images_insert on public.wms_product_images for insert to authenticated with check ((select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR'));
create policy wms_product_images_update on public.wms_product_images for update to authenticated using ((select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR')) with check ((select private.current_wms_role()) in ('ADMINISTRADOR','SUPERVISOR'));
insert into public.wms_product_images(sku,image_url,source_url) values
 ('49765','https://cdn.gbmedia.com.br/images/w_1500%2Cf_webp%2Cfl_progressive%2Cq_auto%3Aeco%2Cw_800/v1/imagens/product/B49765/8748f992-e868-4235-82fc-dd25d4fea46c-bot-49765-uomini-colonia-frontal-01.jpg','https://www.boticario.com.br/uomini-desodorante-colonia-100ml-v2');
